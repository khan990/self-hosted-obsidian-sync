// Numbers, sizes and times as the dashboard writes them, and the ranges it asks the server for.

export type RangeKey = 'today' | '7d' | '30d';

export const RANGES: { key: RangeKey; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: '7d', label: '7 days' },
  { key: '30d', label: '30 days' },
];

/** "today", "7 days", "30 days": for use inside a sentence. */
export function rangeWords(key: RangeKey): string {
  return key === 'today' ? 'today' : key === '7d' ? '7 days' : '30 days';
}

/** "Changes today", "Changes, 7 days". */
export function rangeTitle(what: string, key: RangeKey): string {
  return key === 'today' ? `${what} today` : `${what}, ${rangeWords(key)}`;
}

/**
 * The range in milliseconds. "Today" starts at midnight in the browser's time zone;
 * the longer ranges are that many calendar days ending with today.
 */
export function rangeOf(key: RangeKey, now = new Date()): { from: number; to: number } {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = key === 'today' ? 1 : key === '7d' ? 7 : 30;
  // Set the date, not a number of milliseconds, so a daylight-saving change does not shift midnight.
  start.setDate(start.getDate() - (days - 1));
  return { from: start.getTime(), to: now.getTime() };
}

export function count(n: number): string {
  return n.toLocaleString('en-US');
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${count(n)} ${n === 1 ? one : many}`;
}

export function bytes(n: number): string {
  if (n < 1000) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = n / 1000;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit++;
  }
  return `${value >= 100 ? Math.round(value) : Number(value.toFixed(1))} ${units[unit]}`;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** How long something has lasted: "41m", "3h 12m", "12d 4h". */
export function duration(ms: number): string {
  if (ms < MINUTE) return '<1m';
  if (ms < HOUR) return `${Math.floor(ms / MINUTE)}m`;
  if (ms < DAY) return `${Math.floor(ms / HOUR)}h ${String(Math.floor((ms % HOUR) / MINUTE)).padStart(2, '0')}m`;
  return `${Math.floor(ms / DAY)}d ${Math.floor((ms % DAY) / HOUR)}h`;
}

/** How long, in words: "2 hours", "9 days". */
export function span(ms: number): string {
  if (ms < MINUTE) return 'a moment';
  if (ms < HOUR) return plural(Math.floor(ms / MINUTE), 'minute');
  if (ms < DAY) return plural(Math.floor(ms / HOUR), 'hour');
  return plural(Math.floor(ms / DAY), 'day');
}

/** "2 hours ago", "just now", or "never" for a time that was not recorded. */
export function ago(at: number | null, now = Date.now()): string {
  if (at === null) return 'never';
  const ms = Math.max(0, now - at);
  return ms < MINUTE ? 'just now' : `${span(ms)} ago`;
}

/** "Saturday, 5 December". */
export function longDate(at: Date | number): string {
  const date = new Date(at);
  const weekday = date.toLocaleDateString('en-GB', { weekday: 'long' });
  return `${weekday}, ${date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}`;
}

/** "5 Dec 2026". */
export function shortDate(at: number): string {
  return new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** "5 Dec 2026, 14:03": for a tooltip on a relative time. */
export function exactTime(at: number | null): string | undefined {
  if (at === null) return undefined;
  return new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** What the server calls a platform, as a person would write it. */
export function platformName(platform: string | null): string {
  if (!platform) return '';
  const known: Record<string, string> = {
    macos: 'macOS',
    darwin: 'macOS',
    ios: 'iOS',
    ipados: 'iPadOS',
    android: 'Android',
    windows: 'Windows',
    win32: 'Windows',
    linux: 'Linux',
    cli: 'CLI',
    web: 'Web',
  };
  return known[platform.toLowerCase()] ?? platform;
}
