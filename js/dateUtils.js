/**
 * Local calendar date utilities (critical for UTC+3 Turkey).
 * Always computes YYYY-MM-DD from local year/month/day components.
 * NEVER uses Date.prototype.toISOString().slice(0, 10).
 */

const TR_MONTHS = [
  'Ocak',
  'Şubat',
  'Mart',
  'Nisan',
  'Mayıs',
  'Haziran',
  'Temmuz',
  'Ağustos',
  'Eylül',
  'Ekim',
  'Kasım',
  'Aralık',
];

const TR_SHORT_MONTHS = [
  'Oca',
  'Şub',
  'Mar',
  'Nis',
  'May',
  'Haz',
  'Tem',
  'Ağu',
  'Eyl',
  'Eki',
  'Kas',
  'Ara',
];

const TR_WEEKDAYS = [
  'Pazar',
  'Pazartesi',
  'Salı',
  'Çarşamba',
  'Perşembe',
  'Cuma',
  'Cumartesi',
];

const TR_SHORT_WEEKDAYS = [
  'Paz',
  'Pzt',
  'Sal',
  'Çar',
  'Per',
  'Cum',
  'Cmt',
];

function pad2(value) {
  return String(value).padStart(2, '0');
}

/**
 * Format a Date object into local YYYY-MM-DD.
 */
export function formatLocalDateKey(date) {
  const year = date.getFullYear();
  const month = pad2(date.getMonth() + 1);
  const day = pad2(date.getDate());
  return `${year}-${month}-${day}`;
}

/**
 * Get today's local YYYY-MM-DD calendar date.
 */
export function getTodayLocal() {
  return formatLocalDateKey(new Date());
}

/**
 * Parse a YYYY-MM-DD string into a local midnight Date object.
 */
export function parseLocalDateKey(dateKey) {
  if (!dateKey || typeof dateKey !== 'string') {
    return new Date();
  }
  const parts = dateKey.split('-').map((n) => Number.parseInt(n, 10));
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) {
    return new Date();
  }
  return new Date(parts[0], parts[1] - 1, parts[2], 0, 0, 0, 0);
}

/**
 * Add (or subtract) calendar days from a local YYYY-MM-DD string.
 */
export function addDays(dateKey, deltaDays) {
  const dt = parseLocalDateKey(dateKey);
  dt.setDate(dt.getDate() + deltaDays);
  return formatLocalDateKey(dt);
}

/**
 * Return calendar day difference: targetDateKey - baseDateKey.
 * Uses local noon timestamps to stay immune to DST transitions.
 */
export function diffCalendarDays(baseDateKey, targetDateKey) {
  if (!baseDateKey || !targetDateKey) return 0;
  const a = parseLocalDateKey(baseDateKey);
  const b = parseLocalDateKey(targetDateKey);
  const noonA = new Date(a.getFullYear(), a.getMonth(), a.getDate(), 12, 0, 0).getTime();
  const noonB = new Date(b.getFullYear(), b.getMonth(), b.getDate(), 12, 0, 0).getTime();
  return Math.round((noonB - noonA) / 86400000);
}

/**
 * Return an array of YYYY-MM-DD keys ending on endDateKey (inclusive).
 */
export function getRecentDateKeys(count, endDateKey = getTodayLocal()) {
  const result = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    result.push(addDays(endDateKey, -i));
  }
  return result;
}

/**
 * Return the 7 local YYYY-MM-DD keys for the current calendar week (Monday to Sunday).
 */
export function getCurrentWeekKeys(todayKey = getTodayLocal()) {
  const dt = parseLocalDateKey(todayKey);
  const offsetFromMonday = (dt.getDay() + 6) % 7; // Mon=0 ... Sun=6
  const mondayKey = addDays(todayKey, -offsetFromMonday);
  const keys = [];
  for (let i = 0; i < 7; i += 1) {
    keys.push(addDays(mondayKey, i));
  }
  return keys;
}

/**
 * Format YYYY-MM-DD as "23 Aralık Çarşamba".
 */
export function formatTurkishDate(dateKey) {
  const dt = parseLocalDateKey(dateKey);
  return `${dt.getDate()} ${TR_MONTHS[dt.getMonth()]} ${TR_WEEKDAYS[dt.getDay()]}`;
}

/**
 * Format YYYY-MM-DD as "23 Ara".
 */
export function formatShortTurkishDate(dateKey) {
  const dt = parseLocalDateKey(dateKey);
  return `${dt.getDate()} ${TR_SHORT_MONTHS[dt.getMonth()]}`;
}

/**
 * Format YYYY-MM-DD as "Bugün 29 Ara", "Dün 28 Ara", or "Paz 27 Ara".
 */
export function formatHistoryDayLabel(dateKey, todayKey = getTodayLocal()) {
  const shortDate = formatShortTurkishDate(dateKey);
  const diff = diffCalendarDays(todayKey, dateKey);
  if (diff === 0) return `Bugün ${shortDate}`;
  if (diff === -1) return `Dün ${shortDate}`;
  const dt = parseLocalDateKey(dateKey);
  return `${TR_SHORT_WEEKDAYS[dt.getDay()]} ${shortDate}`;
}

/**
 * Format local integer with Turkish thousands separator (e.g., 6.000).
 */
export function formatNumberTR(value) {
  return Math.round(Number(value) || 0).toLocaleString('tr-TR');
}
