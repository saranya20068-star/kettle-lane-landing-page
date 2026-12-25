# Kettle Lane

A responsive landing page for a fictional café, featuring a mobile-friendly menu, hero section, features, cup plans, and an opening-hours status sign.

**Built for:** Workora Web Development – Task 2 (Responsive Landing Page)

**Live website:** https://saranya20068-star.github.io/kettle-lane-landing-page/

![Kettle Lane in a browser](screenshot.png)

## What it does

- Responsive layout from 360px to 1440px.
- Mobile navigation with an accessible Menu button.
- Hero section using CSS Grid and `clamp()`.
- Feature cards using an auto-fit grid.
- Plan cards using Flexbox.
- Keyboard focus styles and a skip link.
- Reduced-motion support.
- JavaScript opening-hours status.

## Running it locally

You need Node.js 20 or newer. No npm installation is required.

1. Run `node serve.mjs`.
2. Open `http://localhost:8080` in your browser.
3. Add `?now=2026-12-07T20:45` to test another time.
4. Run `node check.mjs` to check the project.

## How I checked it

- Ran `node check.mjs` – all 24 checks passed.
![All 24 checks passed](screenshot-checks.png)
- Tested the layout at 360px, 768px, 1024px, and 1440px.
- Tested the Menu button and Escape key.
- Checked the opening-hours status.

## What this project taught me

I learned how to create responsive layouts using CSS Grid, Flexbox, and media queries. Implementing the mobile menu and opening-hours status helped me understand interactive web development. I also learned how to test a website at different screen sizes.
