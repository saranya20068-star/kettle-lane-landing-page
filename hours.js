
export const HOURS = [
  { open: '08:00', close: '14:00' },   // Sunday
  { open: '07:30', close: '21:00' },   // Monday
  null,                                // Tuesday: closed
  { open: '07:30', close: '21:00' },   // Wednesday
  { open: '07:30', close: '21:00' },   // Thursday
  { open: '07:30', close: '23:00' },   // Friday
  { open: '08:00', close: '23:00' },   // Saturday
];

export const DAY_NAMES = [
  'Sunday', 'Monday', 'Tuesday', 'Wednesday',
  'Thursday', 'Friday', 'Saturday'
];

export const SOON = 30;

export function formatTime(time) {
  const [h, m] = time.split(':').map(Number);
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
}

// TODO 6
export function toMinutes(time) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);

  if (!match) {
    throw new Error('Invalid time format');
  }

  return Number(match[1]) * 60 + Number(match[2]);
}

export function isOpen(hours, date) {
  const today = hours[date.getDay()];

  if (!today) {
    return false;
  }

  const currentMinutes = date.getHours() * 60 + date.getMinutes();
  const openingMinutes = toMinutes(today.open);
  const closingMinutes = toMinutes(today.close);

  return currentMinutes >= openingMinutes &&
    currentMinutes < closingMinutes;
}

// TODO 7
export function statusText(hours, date) {
  const today = hours[date.getDay()];

  if (today && isOpen(hours, date)) {
    const closingMinutes = toMinutes(today.close);
    const currentMinutes = date.getHours() * 60 + date.getMinutes();
    const remaining = closingMinutes - currentMinutes;

    if (remaining <= SOON) {
      return `Closing soon, at ${formatTime(today.close)}`;
    }

    return `Open now, until ${formatTime(today.close)}`;
  }

  for (let offset = 0; offset <= 7; offset++) {
    const dayIndex = (date.getDay() + offset) % 7;
    const day = hours[dayIndex];

    if (!day) {
      continue;
    }

    if (offset === 0) {
      const currentMinutes = date.getHours() * 60 + date.getMinutes();

      if (currentMinutes < toMinutes(day.open)) {
        return `Closed now, opens at ${formatTime(day.open)}`;
      }

      continue;
    }

    if (offset === 1) {
      return `Closed now, opens tomorrow at ${formatTime(day.open)}`;
    }

    return `Closed now, opens ${DAY_NAMES[dayIndex]} at ${formatTime(day.open)}`;
  }

  return 'Closed for now';
}
