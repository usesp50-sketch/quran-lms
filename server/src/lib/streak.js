// Daily class streak: a day counts when at least one class ended on that day.
export const dayKey = (value) => {
  if (!value) return "";
  if (value instanceof Date) {
    const pad = (n) => String(n).padStart(2, "0");
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
  }
  return String(value).slice(0, 10);
};

export const todayKey = () => dayKey(new Date());

export function shiftDay(key, delta) {
  const [y, m, d] = key.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

export function buildStreak(dayKeys, limit = 7) {
  const done = new Set(dayKeys.map(dayKey).filter(Boolean));
  const today = todayKey();

  // If today's class is still pending, keep yesterday's streak alive (Snapchat style).
  let current = 0;
  let cursor = done.has(today) ? today : shiftDay(today, -1);
  while (done.has(cursor)) {
    current += 1;
    cursor = shiftDay(cursor, -1);
  }

  let best = 0;
  let run = 0;
  const sorted = [...done].sort();
  for (let i = 0; i < sorted.length; i += 1) {
    run = i > 0 && shiftDay(sorted[i - 1], 1) === sorted[i] ? run + 1 : 1;
    if (run > best) best = run;
  }

  const days = [];
  for (let i = limit - 1; i >= 0; i -= 1) {
    const key = shiftDay(today, -i);
    const [y, m, d] = key.split("-").map(Number);
    const weekday = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", {
      weekday: "short",
      timeZone: "UTC",
    });
    days.push({ date: key, weekday, done: done.has(key), today: key === today });
  }

  return { current, best, days, todayPending: !done.has(today) };
}
