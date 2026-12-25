// check.mjs: checks your code the way a reviewer would.
//
// Run it in this folder:
//
//     node check.mjs
//
// Each line says PASS or FAIL, and a FAIL line says what came back instead. It reads your files fresh
// every time, so just run it again after a change. The checks read your HTML and CSS as text and call your
// JavaScript functions with values of their own, so they run without a browser. You do not need to change
// this file.

import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { inspect, isDeepStrictEqual } from 'node:util';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';

const SECONDS = 5;                                // the most time one check may take
const HERE = path.dirname(fileURLToPath(import.meta.url));

// ---------------------------------------------------------------- what the checks use
const CHECKS = [];

function check(name, fn) {
  CHECKS.push({ name, fn });
}

class Failed extends Error {}

function fail(message) {
  throw new Failed(message);
}

function show(value) {
  const text = inspect(value, { depth: 5, breakLength: Infinity, maxArrayLength: 40, maxStringLength: 200 });
  return text.length > 400 ? `${text.slice(0, 400)} (and more)` : text;
}

// expect(actual, wanted): the same value, compared all the way down (arrays and objects too).
function expect(actual, wanted, what = '') {
  if (!isDeepStrictEqual(actual, wanted)) {
    fail(`${what ? `${what}: ` : ''}got ${show(actual)}, expected ${show(wanted)}`);
  }
}

// ok(test, message): fail with the message when the test is false.
function ok(test, message) {
  if (!test) fail(message);
}

// near(actual, wanted): numbers equal to within a small tolerance (for sums of decimals).
function near(actual, wanted, what = '', tolerance = 1e-6) {
  if (typeof actual !== 'number' || !(Math.abs(actual - wanted) <= tolerance)) {
    fail(`${what ? `${what}: ` : ''}got ${show(actual)}, expected ${wanted}`);
  }
}

// throws(fn, what): the call must throw an Error; gives back its message.
function throws(fn, what) {
  try {
    fn();
  } catch (err) {
    if (err instanceof Failed || isTodo(err)) throw err;
    return String(err && err.message);
  }
  return fail(`${what}: expected an error, but it gave an answer instead`);
}

// randomFrom(0.5, 0.1): a stand-in for Math.random that gives these numbers in turn, then again.
function randomFrom(...values) {
  let i = 0;
  const random = () => {
    random.calls += 1;
    const v = values[i % values.length];
    i += 1;
    return v;
  };
  random.calls = 0;
  return random;
}

// fakeStorage(): a stand-in for localStorage. Like the real one, it keeps every value as text.
function fakeStorage(start = {}) {
  const data = new Map(Object.entries(start).map(([k, v]) => [k, String(v)]));
  return {
    data,
    get length() { return data.size; },
    key: (i) => [...data.keys()][i] ?? null,
    getItem: (k) => (data.has(String(k)) ? data.get(String(k)) : null),
    setItem: (k, v) => { data.set(String(k), String(v)); },
    removeItem: (k) => { data.delete(String(k)); },
    clear: () => { data.clear(); },
  };
}

// load('./tasks.js'): your module, loaded fresh, or a message that says why it would not load.
async function load(file) {
  try {
    return await import(`${pathToFileURL(path.join(HERE, file)).href}?fresh=${Date.now()}`);
  } catch (err) {
    parentPort.postMessage({ type: 'fatal', text: `${file} could not be loaded, so no check ran.\n${describe(err)}` });
    setInterval(() => {}, 60000);              // wait here until the supervisor stops this thread
    return new Promise(() => {});
  }
}

function isTodo(err) {
  return err instanceof Error && /^TODO \d+/.test(err.message);
}

// Where an error happened in your files: "tasks.js line 42".
function whereIn(err) {
  for (const line of String(err && err.stack).split('\n')) {
    const m = line.match(/file:\/\/\/?(.+?):(\d+):\d+\)?$/);
    if (!m) continue;
    const name = path.basename(decodeURIComponent(m[1]).replace(/\?fresh=\d+$/, ''));
    if (name !== 'check.mjs') return `${name} line ${m[2]}`;
  }
  return '';
}

function describe(err) {
  if (err instanceof Failed) return err.message;
  if (isTodo(err)) return `not written yet: ${err.message}`;
  if (!(err instanceof Error)) return `your code threw ${show(err)}, not an Error`;
  const where = whereIn(err);
  let text = `${err.name}: ${err.message}${where ? ` (${where})` : ''}`;
  if (err.name === 'ReferenceError' && /\b(document|window|localStorage|requestAnimationFrame)\b/.test(err.message)) {
    text += '\nThe checks run without a page: keep code that uses the page in main.js';
  } else if (err.name === 'SyntaxError' && !where) {
    const at = String(err.stack).split('\n')[0];
    if (at.includes('file:')) text += `\nat ${at.replace(/^file:\/\/\/?/, '')}`;
  }
  return text;
}

// ---------------------------------------------------------------- reading your HTML and CSS files
// The checks read your files as text, the way a reviewer reads the source. They never open a browser, so
// what a page looks like is for you to test by hand (the test plan in the guide).

// fileText('index.html'): the text of a file in this folder, or a FAIL that says it is missing.
function fileText(file) {
  const full = path.join(HERE, file);
  if (!existsSync(full)) fail(`${file} is missing: it should be in this folder, next to check.mjs`);
  return readFileSync(full, 'utf8');
}

// fileExists('images/one.webp'), and fileSize('images/one.webp') in bytes.
function fileExists(file) {
  return existsSync(path.join(HERE, file));
}

function fileSize(file) {
  return statSync(path.join(HERE, file)).size;
}

const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source',
  'track', 'wbr']);
const RAW_TAGS = new Set(['script', 'style', 'textarea', 'title']);
const TAG_RE = /<!--[\s\S]*?(?:-->|$)|<![^>]*>|<[/]([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*([/]?)>/g;
const ATTR_RE = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', copy: '(c)', middot: '-' };

function decode(textIn) {
  return textIn.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, name) => {
    if (name[0] === '#') {
      const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
      return Number.isFinite(code) ? String.fromCodePoint(code) : all;
    }
    return ENTITIES[name.toLowerCase()] ?? all;
  });
}

// page('index.html'): the page as a tree. Each element is { tag, attrs, children, parent, line, file }, and
// the text between tags is kept as { text } children. find(), first() and text() below work on it.
// parseHtml(text, name) does the same for HTML that is not in a file, such as what a component draws.
function page(file) {
  return parseHtml(fileText(file), file);
}

function parseHtml(source, file) {
  const starts = [0];
  for (let i = source.indexOf('\n'); i !== -1; i = source.indexOf('\n', i + 1)) starts.push(i + 1);
  const lineOf = (index) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= index) lo = mid; else hi = mid - 1;
    }
    return lo + 1;
  };
  const root = { tag: '#document', attrs: {}, children: [], parent: null, line: 1, file };
  let node = root;
  let last = 0;
  const re = new RegExp(TAG_RE.source, 'g');
  for (let m = re.exec(source); m; m = re.exec(source)) {
    if (m.index > last) node.children.push({ text: decode(source.slice(last, m.index)) });
    last = re.lastIndex;
    if (m[1]) {
      const name = m[1].toLowerCase();
      for (let n = node; n && n !== root; n = n.parent) {
        if (n.tag === name) {
          node = n.parent;
          break;
        }
      }
    } else if (m[2]) {
      const name = m[2].toLowerCase();
      const attrs = {};
      for (const a of m[3].matchAll(ATTR_RE)) attrs[a[1].toLowerCase()] = decode(a[2] ?? a[3] ?? a[4] ?? '');
      const el = { tag: name, attrs, children: [], parent: node, line: lineOf(m.index), file };
      node.children.push(el);
      if (RAW_TAGS.has(name)) {
        const close = source.toLowerCase().indexOf(`</${name}`, last);
        const end = close === -1 ? source.length : close;
        el.children.push({ text: name === 'title' || name === 'textarea' ? decode(source.slice(last, end)) : source.slice(last, end) });
        last = close === -1 ? source.length : source.indexOf('>', close) + 1;
        re.lastIndex = last;
      } else if (!VOID_TAGS.has(name) && !m[4]) {
        node = el;
      }
    }
  }
  if (last < source.length) node.children.push({ text: decode(source.slice(last)) });
  return root;
}

function parseSelector(selector) {
  const steps = [];
  let comb = ' ';
  for (const token of selector.trim().replace(/\s*>\s*/g, ' > ').split(/\s+/)) {
    if (token === '>') {
      comb = '>';
      continue;
    }
    const m = /^([a-zA-Z][\w-]*|\*)?((?:#[\w-]+|\.[\w-]+|\[[^\]]+\])*)$/.exec(token);
    if (!m) throw new Error(`check.mjs cannot read the selector "${selector}"`);
    const simple = { tag: m[1] && m[1] !== '*' ? m[1].toLowerCase() : null, id: null, classes: [], attrs: [] };
    for (const part of m[2].match(/#[\w-]+|\.[\w-]+|\[[^\]]+\]/g) || []) {
      if (part[0] === '#') simple.id = part.slice(1);
      else if (part[0] === '.') simple.classes.push(part.slice(1));
      else {
        const a = /^\[\s*([\w:-]+)\s*(?:([~^$*|]?=)\s*["']?([^"'\]]*)["']?\s*)?\]$/.exec(part);
        simple.attrs.push({ name: a[1].toLowerCase(), op: a[2] || null, value: a[3] ?? null });
      }
    }
    steps.push({ simple, comb });
    comb = ' ';
  }
  return steps;
}

function matchesSimple(el, s) {
  if (!el.tag || el.tag === '#document') return false;
  if (s.tag && el.tag !== s.tag) return false;
  if (s.id && el.attrs.id !== s.id) return false;
  const classes = (el.attrs.class || '').split(/\s+/);
  if (s.classes.some((c) => !classes.includes(c))) return false;
  return s.attrs.every(({ name, op, value }) => {
    if (!(name in el.attrs)) return false;
    const v = el.attrs[name];
    if (op === '=') return v === value;
    if (op === '^=') return v.startsWith(value);
    if (op === '$=') return v.endsWith(value);
    if (op === '*=') return v.includes(value);
    if (op === '~=') return v.split(/\s+/).includes(value);
    return true;
  });
}

function matchesAt(el, steps, i) {
  if (!matchesSimple(el, steps[i].simple)) return false;
  if (i === 0) return true;
  if (steps[i].comb === '>') return Boolean(el.parent) && matchesAt(el.parent, steps, i - 1);
  for (let p = el.parent; p; p = p.parent) if (matchesAt(p, steps, i - 1)) return true;
  return false;
}

function allElements(root) {
  const out = [];
  const walk = (n) => {
    for (const c of n.children || []) {
      if (c.tag) {
        out.push(c);
        walk(c);
      }
    }
  };
  walk(root);
  return out;
}

// find(root, 'section > h2'): every element inside root that matches, in page order. A selector is tags,
// #ids, .classes and [attributes] (also [attr="value"], ^= $= *= ~=), joined by spaces or >.
function find(root, selector) {
  const steps = parseSelector(selector);
  return allElements(root).filter((el) => matchesAt(el, steps, steps.length - 1));
}

// first(root, 'h1'): the first match, or null.
function first(root, selector) {
  return find(root, selector)[0] ?? null;
}

function rawText(n) {
  if (n.text !== undefined) return n.text;
  if (n.tag === 'script' || n.tag === 'style' || n.tag === 'template') return '';
  if (n.tag === 'br') return ' ';
  if (n.tag === 'img') return ` ${n.attrs.alt ?? ''} `;
  return n.children.map(rawText).join('');
}

// text(el): the words inside an element (with the alt text of images), runs of spaces made one.
function text(el) {
  return el ? rawText(el).replace(/\s+/g, ' ').trim() : '';
}

// at(el): "index.html line 12", for messages.
function at(el) {
  return `${el.file} line ${el.line}`;
}

// tagOf(el): a short picture of an element for messages, such as <img src="photo.webp">.
function tagOf(el) {
  const keys = ['id', 'class', 'href', 'src', 'name', 'type', 'for'].filter((k) => k in el.attrs);
  return `<${el.tag}${keys.map((k) => ` ${k}="${el.attrs[k]}"`).join('')}>`;
}

// css('style.css'): the rules of a style sheet, in order: { selectors, decls, media, line, file }. A rule
// inside @media keeps its condition in media (null outside); @keyframes and @font-face are left out.
// decls maps each property (lower case) to its last value, as written.
function css(file) {
  const source = fileText(file).replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '));
  const rules = [];
  let i = 0;
  const lineAt = (pos) => source.slice(0, pos).split('\n').length;
  const skipBlock = () => {
    let depth = 1;
    while (i < source.length && depth > 0) {
      if (source[i] === '{') depth += 1;
      else if (source[i] === '}') depth -= 1;
      i += 1;
    }
  };
  const readBlock = (media) => {
    while (i < source.length) {
      const open = source.indexOf('{', i);
      const close = source.indexOf('}', i);
      const semi = source.indexOf(';', i);
      if (close !== -1 && (open === -1 || close < open)) {
        i = close + 1;
        return;
      }
      if (open === -1) {
        i = source.length;
        return;
      }
      if (semi !== -1 && semi < open && source.slice(i, semi).trim().startsWith('@')) {
        i = semi + 1;
        continue;
      }
      const prelude = source.slice(i, open).trim();
      const line = lineAt(open);
      i = open + 1;
      if (/^@media/i.test(prelude)) {
        const inner = prelude.replace(/^@media\s*/i, '');
        readBlock(media ? `${media} and ${inner}` : inner);
        continue;
      }
      if (/^@(supports|layer|container)/i.test(prelude)) {
        readBlock(media);
        continue;
      }
      if (prelude.startsWith('@')) {
        skipBlock();
        continue;
      }
      const end = source.indexOf('}', i);
      const body = source.slice(i, end === -1 ? source.length : end);
      i = end === -1 ? source.length : end + 1;
      const decls = {};
      for (const part of body.split(';')) {
        const c = part.indexOf(':');
        if (c > 0) decls[part.slice(0, c).trim().toLowerCase()] = part.slice(c + 1).trim().replace(/\s+/g, ' ');
      }
      const selectors = prelude.split(',').map((s) => s.trim().replace(/\s+/g, ' ')).filter(Boolean);
      rules.push({ selectors, decls, media, line, file });
    }
  };
  readBlock(null);
  return rules;
}

// rulesFor(rules, '.card'): the rules whose selector list has exactly this selector.
function rulesFor(rules, selector) {
  const wanted = selector.trim().replace(/\s+/g, ' ');
  return rules.filter((r) => r.selectors.includes(wanted));
}

// prop(rules, '.card', 'display'): the last value given to a property for a selector, outside media
// queries; prop(rules, '.card', 'display', 'min-width') looks only inside media queries whose condition
// includes that text. null when it is never set.
function prop(rules, selector, property, mediaText = null) {
  let value = null;
  for (const r of rulesFor(rules, selector)) {
    const inMedia = mediaText === null ? r.media === null : r.media !== null && r.media.includes(mediaText);
    if (inMedia && property in r.decls) value = r.decls[property];
  }
  return value;
}

// ---------------------------------------------------------------- the supervisor (the first thread)
// The checks run in a second thread, so a loop that never ends can be stopped after SECONDS and the
// checks after it still run.
function runFrom(from) {
  return new Promise((resolve) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { from }, stdout: true, stderr: true });
    let total = 0;
    let passed = 0;
    let current = null;
    let logs = [];
    let timer = null;
    let settled = false;
    const finish = (stoppedAt) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      worker.terminate();
      resolve({ total, passed, stoppedAt });
    };
    const report = (good, name, detail) => {
      console.log(`  ${good ? 'PASS' : 'FAIL'}  ${name}`);
      if (detail) for (const line of detail.split('\n')) console.log(`        ${line}`);
      for (const line of logs.slice(0, 5)) console.log(`        console.log in your code: ${line}`);
      if (logs.length > 5) console.log(`        (and ${logs.length - 5} more console.log lines)`);
      logs = [];
    };
    worker.stdout.on('data', (d) => process.stdout.write(d));
    worker.stderr.on('data', (d) => process.stdout.write(d));
    worker.on('message', (m) => {
      if (m.type === 'total') total = m.n;
      if (m.type === 'done') finish(null);         // every check ran: stop the thread, even if a tool it used is open
      if (m.type === 'log') logs.push(m.text);
      if (m.type === 'fatal') {
        console.log(m.text);
        finish(null);
      }
      if (m.type === 'start') {
        current = m;
        clearTimeout(timer);
        timer = setTimeout(() => {
          report(false, m.name, `still running after ${SECONDS} seconds: look for a loop that never ends`);
          finish(m.i);
        }, SECONDS * 1000);
      }
      if (m.type === 'result') {
        clearTimeout(timer);
        current = null;
        if (m.ok) passed += 1;
        report(m.ok, m.name, m.detail);
      }
    });
    worker.on('error', (err) => {
      if (settled) return;
      if (current) {
        report(false, current.name, describe(err));
        finish(current.i);
      } else {
        console.log(describe(err));
        finish(null);
      }
    });
    worker.on('exit', () => {
      if (current && !settled) {
        report(false, current.name, 'it waited for something that never happened (a Promise that never settles?)');
        finish(current.i);
      } else {
        finish(null);
      }
    });
  });
}

if (isMainThread) {
  console.log('Checking your code\n');
  let from = 0;
  let total = 0;
  let passed = 0;
  for (;;) {
    const r = await runFrom(from);
    total = Math.max(total, r.total);
    passed += r.passed;
    if (r.stoppedAt === null) break;
    from = r.stoppedAt + 1;
  }
  if (total > 0) console.log(`\n${passed} of ${total} checks passed.`);
  process.exit(total > 0 && passed === total ? 0 : 1);
}

// ---------------------------------------------------------------- the checks (the second thread)
for (const level of ['log', 'info', 'warn', 'error', 'debug']) {
  console[level] = (...args) => parentPort.postMessage({
    type: 'log', text: args.map((a) => (typeof a === 'string' ? a : show(a))).join(' ').slice(0, 300),
  });
}

// Kettle Lane: the page (index.html), its layout (style.css) and the opening-hours sign (hours.js).
const html = () => page('index.html');
const sheet = () => css('style.css');

// The rules (outside or inside media queries) that list this selector.
const inWide = (rules, selector) => rulesFor(rules, selector).filter((r) => r.media && r.media.includes('min-width'));
const plain = (rules, selector) => rulesFor(rules, selector).filter((r) => r.media === null);
const setTo = (list, property) => list.map((r) => r.decls[property]).filter(Boolean).pop() ?? null;

// A moment in local time: at(2026, 12, 7, 20, 45) is Monday 7 December 2026, 8:45 pm.
const when = (year, month, day, hour, minute) => new Date(year, month - 1, day, hour, minute);
const MON = 7;   // 7 December 2026 is a Monday, so 8 is a Tuesday, 12 a Saturday and 13 a Sunday.

// ---------------------------------------------------------------- the page (given)
check('the page starts with a skip link to main, and has one h1', () => {
  const doc = html();
  const body = first(doc, 'body');
  const firstTag = body.children.find((c) => c.tag);
  ok(firstTag && firstTag.tag === 'a' && firstTag.attrs.href === '#main' && first(doc, 'main#main'),
    'the first element in the body should be the skip link, <a class="skip" href="#main">, and main needs id="main"');
  ok(find(doc, 'h1').length === 1, `found ${find(doc, 'h1').length} h1 elements: keep one`);
});

check('the Menu button says what it controls: aria-expanded, and aria-controls naming the list', () => {
  const doc = html();
  const button = first(doc, 'button.menu-button');
  ok(button, 'no <button class="menu-button"> in the header');
  ok(button.attrs['aria-expanded'] === 'false', `${at(button)}: the button should start with aria-expanded="false"`);
  const id = button.attrs['aria-controls'] || '';
  ok(id && first(doc, `[id="${id}"]`), `${at(button)}: aria-controls="${id}" names nothing on the page`);
});

check('every image has alt (empty for the decorative icons), width and height', () => {
  for (const img of find(html(), 'img')) {
    ok('alt' in img.attrs, `${at(img)}: ${tagOf(img)} has no alt`);
    ok(/^\d+$/.test(img.attrs.width || '') && /^\d+$/.test(img.attrs.height || ''),
      `${at(img)}: ${tagOf(img)} needs width and height`);
  }
});

check('the hours table in index.html says the same as HOURS in hours.js', async () => {
  const { HOURS, DAY_NAMES, formatTime } = await load('./hours.js');
  for (const row of find(html(), '#hours-rows tr')) {
    const day = Number(row.attrs['data-day']);
    const h = HOURS[day];
    const wanted = h ? `${formatTime(h.open)} to ${formatTime(h.close)}` : 'Closed';
    expect(text(first(row, 'td')), wanted, `the ${DAY_NAMES[day]} row`);
  }
});

// ---------------------------------------------------------------- the header (TODO 1)
check('the header is a flex row: logo and button apart, centred on one line', () => {
  const rules = sheet();
  const header = plain(rules, '.site-header');
  ok(setTo(header, 'display') === 'flex', '.site-header is not display: flex yet (TODO 1)');
  ok(setTo(header, 'justify-content') === 'space-between', '.site-header needs justify-content: space-between (TODO 1)');
  ok(setTo(header, 'align-items') === 'center', '.site-header needs align-items: center (TODO 1)');
});

check('on a phone the links hide behind the button, and show when aria-expanded is "true"', () => {
  const rules = sheet();
  ok(setTo(plain(rules, '.site-nav'), 'display') === 'none', '.site-nav should be display: none outside media queries (TODO 1)');
  const shown = rules.filter((r) => r.selectors.some((s) => s.includes('aria-expanded="true"') && s.endsWith('.site-nav'))
    && r.decls.display && r.decls.display !== 'none');
  ok(shown.length > 0, 'no rule shows .site-nav when the button has aria-expanded="true" (TODO 1)');
});

check('from 48rem the links sit in the bar and the Menu button is gone', () => {
  const rules = sheet();
  ok(setTo(inWide(rules, '.menu-button'), 'display') === 'none',
    'no @media (min-width: ...) rule with .menu-button { display: none; } yet (TODO 1)');
  const nav = setTo(inWide(rules, '.site-nav'), 'display');
  ok(nav === 'flex', 'no @media (min-width: ...) rule that shows .site-nav as display: flex yet (TODO 1)');
});

// ---------------------------------------------------------------- the hero (TODO 2)
check('the hero is a grid: one column on a phone, two side by side on a wide screen', () => {
  const rules = sheet();
  ok(setTo(plain(rules, '.hero'), 'display') === 'grid', '.hero is not display: grid yet (TODO 2)');
  const cols = setTo(inWide(rules, '.hero'), 'grid-template-columns') || '';
  const count = cols.includes('repeat(2') ? 2 : cols.split(' ').filter(Boolean).length;
  ok(count === 2, `no @media (min-width: ...) rule gives .hero two columns yet${cols ? ` (it has ${cols})` : ''} (TODO 2)`);
});

check('the h1 grows with the screen between two sizes: font-size with clamp()', () => {
  const size = setTo(plain(sheet(), 'h1'), 'font-size') || '';
  ok(/^clamp\(.+,.+,.+\)$/.test(size), `h1 has font-size: ${size || 'nothing'}: use clamp(smallest, preferred, largest) (TODO 2)`);
});

// ---------------------------------------------------------------- the features (TODO 3)
check('the features fit any width: a grid with repeat(auto-fit, minmax(...))', () => {
  const rules = sheet();
  ok(setTo(plain(rules, '.features'), 'display') === 'grid', '.features is not display: grid yet (TODO 3)');
  const cols = setTo(plain(rules, '.features'), 'grid-template-columns') || '';
  ok(/repeat\(\s*auto-(fit|fill)\s*,\s*minmax\(/.test(cols), `.features has grid-template-columns: ${cols || 'nothing'} (TODO 3)`);
  ok(setTo(plain(rules, '.features'), 'gap') || setTo(plain(rules, '.features'), 'grid-gap'), '.features needs a gap (TODO 3)');
});

// ---------------------------------------------------------------- the plans (TODO 4)
check('the plans stack on a phone and sit three in a row from a wider screen', () => {
  const rules = sheet();
  const display = setTo(plain(rules, '.plans'), 'display');
  ok(display === 'grid' || display === 'flex', '.plans is not display: grid yet (TODO 4)');
  const cols = setTo(inWide(rules, '.plans'), 'grid-template-columns') || '';
  const dir = setTo(inWide(rules, '.plans'), 'flex-direction') || '';
  ok(/repeat\(\s*3\s*,|^(\S+\s+){2}\S+$/.test(cols) || dir === 'row',
    'no @media (min-width: ...) rule puts the three plans in a row yet (TODO 4)');
});

check('each plan card is a flex column', () => {
  const rules = sheet();
  ok(setTo(plain(rules, '.plan'), 'display') === 'flex', '.plan is not display: flex yet (TODO 4)');
  ok(setTo(plain(rules, '.plan'), 'flex-direction') === 'column', '.plan needs flex-direction: column (TODO 4)');
});

check('the plan buttons line up at the bottom: margin-top: auto', () => {
  ok(setTo(plain(sheet(), '.plan .button'), 'margin-top') === 'auto', '.plan .button needs margin-top: auto (TODO 4)');
});

// ---------------------------------------------------------------- keyboards and motion (TODO 5)
check('links and buttons show keyboard focus: :focus-visible with an outline', () => {
  const rules = sheet();
  for (const tag of ['a', 'button']) {
    const shown = rules.filter((r) => r.selectors.some((s) => s === `${tag}:focus-visible`) && r.decls.outline
      && !/^(none|0)$/.test(r.decls.outline));
    ok(shown.length > 0, `no ${tag}:focus-visible rule with an outline yet (TODO 5)`);
  }
});

check('people who ask for less motion get it: @media (prefers-reduced-motion: reduce)', () => {
  const calm = sheet().filter((r) => r.media && r.media.includes('prefers-reduced-motion: reduce'));
  ok(calm.length > 0, 'no @media (prefers-reduced-motion: reduce) rules yet (TODO 5)');
  const off = (selector, property, still) => calm.some((r) => r.selectors.includes(selector)
    && still.test(r.decls[property] || ''));
  const important = calm.some((r) => r.selectors.includes('*') && /^(none|0s?) !important$/.test(r.decls.transition || ''));
  if (!off('.button', 'transition', /^(none|0s?)$/) && !important) {
    fail(calm.some((r) => r.selectors.includes('*') && r.decls.transition)
      ? '* { transition: none; } loses to the .button rule, which is more specific: write .button { transition: none; }'
      : 'inside the reduced-motion block, turn off the button transition: .button { transition: none; }');
  }
  ok(off('.button:hover', 'transform', /^none$/),
    'inside the reduced-motion block, stop the hover move: .button:hover { transform: none; }');
  ok(off('html', 'scroll-behavior', /^auto$/),
    'inside the reduced-motion block, turn off smooth scrolling: html { scroll-behavior: auto; }');
});

check('nothing is wider than a phone: no fixed widths over 360px and no 100vw', () => {
  for (const r of sheet()) {
    for (const p of ['width', 'min-width']) {
      const value = r.decls[p] || '';
      const m = /^([\d.]+)px$/.exec(value);
      if (!r.media && m && Number(m[1]) > 360) fail(`style.css line ${r.line}: ${p}: ${value}: use max-width, % or rem`);
      if (value.includes('100vw')) fail(`style.css line ${r.line}: ${p}: 100vw is wider than the page when there is a scroll bar: use 100%`);
    }
  }
});

// ---------------------------------------------------------------- the sign (TODOs 6 and 7)
check('toMinutes turns 24-hour times into minutes after midnight', async () => {
  const { toMinutes } = await load('./hours.js');
  expect(toMinutes('07:30'), 450, "toMinutes('07:30')");
  expect(toMinutes('21:00'), 1260, "toMinutes('21:00')");
  expect(toMinutes('00:00'), 0, "toMinutes('00:00')");
  for (const bad of ['7:30', '24:00', '9 pm', '12:60', '']) throws(() => toMinutes(bad), `toMinutes('${bad}')`);
});

check('isOpen: open from the opening minute, closed from the closing minute', async () => {
  const { HOURS, isOpen } = await load('./hours.js');
  expect(isOpen(HOURS, when(2026, 12, MON, 10, 0)), true, 'Monday 10:00');
  expect(isOpen(HOURS, when(2026, 12, MON, 7, 29)), false, 'Monday 7:29');
  expect(isOpen(HOURS, when(2026, 12, MON, 7, 30)), true, 'Monday 7:30, the opening minute');
  expect(isOpen(HOURS, when(2026, 12, MON, 21, 0)), false, 'Monday 21:00, the closing minute');
  expect(isOpen(HOURS, when(2026, 12, 13, 13, 59)), true, 'Sunday 13:59');
});

check('isOpen: a day that is null is closed all day', async () => {
  const { HOURS, isOpen } = await load('./hours.js');
  expect(isOpen(HOURS, when(2026, 12, 8, 12, 0)), false, 'Tuesday 12:00');
  expect(isOpen(HOURS, when(2026, 12, 8, 0, 0)), false, 'Tuesday 0:00');
});

check('statusText while open: until the closing time, or "Closing soon" in the last 30 minutes', async () => {
  const { HOURS, statusText } = await load('./hours.js');
  expect(statusText(HOURS, when(2026, 12, MON, 10, 0)), 'Open now, until 9:00 pm', 'Monday 10:00');
  expect(statusText(HOURS, when(2026, 12, MON, 20, 29)), 'Open now, until 9:00 pm', 'Monday 20:29');
  expect(statusText(HOURS, when(2026, 12, MON, 20, 30)), 'Closing soon, at 9:00 pm', 'Monday 20:30');
  expect(statusText(HOURS, when(2026, 12, 12, 22, 50)), 'Closing soon, at 11:00 pm', 'Saturday 22:50');
});

check('statusText while closed: opens later today, or tomorrow', async () => {
  const { HOURS, statusText } = await load('./hours.js');
  expect(statusText(HOURS, when(2026, 12, MON, 6, 0)), 'Closed now, opens at 7:30 am', 'Monday 6:00');
  expect(statusText(HOURS, when(2026, 12, 13, 15, 0)), 'Closed now, opens tomorrow at 7:30 am', 'Sunday 15:00');
  expect(statusText(HOURS, when(2026, 12, 12, 23, 30)), 'Closed now, opens tomorrow at 8:00 am', 'Saturday 23:30');
});

check('statusText skips a closed day: Monday night opens on Wednesday', async () => {
  const { HOURS, statusText } = await load('./hours.js');
  expect(statusText(HOURS, when(2026, 12, MON, 21, 30)), 'Closed now, opens Wednesday at 7:30 am', 'Monday 21:30');
  expect(statusText(HOURS, when(2026, 12, 8, 9, 0)), 'Closed now, opens tomorrow at 7:30 am', 'Tuesday 9:00');
});

check('statusText with other hours: a cafe open one morning a week, and one never open', async () => {
  const { statusText } = await load('./hours.js');
  const mondays = [null, { open: '09:00', close: '12:00' }, null, null, null, null, null];
  expect(statusText(mondays, when(2026, 12, MON, 13, 0)), 'Closed now, opens Monday at 9:00 am', 'Monday 13:00, next week');
  expect(statusText([null, null, null, null, null, null, null], when(2026, 12, MON, 13, 0)), 'Closed for now', 'never open');
});

check('statusText leaves the date it was given unchanged', async () => {
  const { HOURS, statusText } = await load('./hours.js');
  const date = when(2026, 12, MON, 22, 0);
  const before = date.getTime();
  statusText(HOURS, date);
  expect(date.getTime(), before, 'the date after statusText');
});

parentPort.postMessage({ type: 'total', n: CHECKS.length });
for (let i = workerData.from; i < CHECKS.length; i += 1) {
  const { name, fn } = CHECKS[i];
  parentPort.postMessage({ type: 'start', i, name });
  let detail = null;
  try {
    await fn();
  } catch (err) {
    detail = describe(err);
  }
  parentPort.postMessage({ type: 'result', i, name, ok: detail === null, detail });
}
parentPort.postMessage({ type: 'done' });
