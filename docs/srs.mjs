const VERSION = 1;
export const STORAGE_KEY = 'chess-blunder-trainer.progress.v1';
const DAY_MS = 86_400_000;
const MAX_DAYS = 36_500;

export function freshRecord() {
  return {
    easeFactor: 2.5, intervalDays: 0, repetitions: 0, dueAt: 0,
    streak: 0, attempts: 0, solvedCount: 0, updatedAt: 0,
  };
}

export function emptyProgress() {
  return { version: VERSION, records: {}, solveDays: [] };
}

export function dayKey(at = Date.now()) {
  const date = new Date(at);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, index) => String(part).padStart(index === 0 ? 4 : 2, '0')).join('-');
}

export function shiftCalendarDay(at, days) {
  const date = new Date(at);
  date.setDate(date.getDate() + days);
  return date.getTime();
}

export function dailyStreak(solveDays, now = Date.now()) {
  const solved = new Set(solveDays);
  let date = solved.has(dayKey(now)) ? now : shiftCalendarDay(now, -1);
  let streak = 0;
  while (solved.has(dayKey(date))) {
    streak += 1;
    date = shiftCalendarDay(date, -1);
  }
  return streak;
}

export function isDue(record, now = Date.now()) {
  return !record || record.dueAt <= now;
}

export function schedule(previous = freshRecord(), quality, now = Date.now()) {
  if (!Number.isInteger(quality) || quality < 0 || quality > 5) {
    throw new RangeError('SM-2 quality must be an integer from 0 to 5.');
  }
  const success = quality >= 3;
  const discrepancy = 5 - quality;
  const easeFactor = Math.max(1.3, previous.easeFactor + 0.1 - discrepancy * (0.08 + discrepancy * 0.02));
  let intervalDays = 1;
  if (success && previous.repetitions === 1) intervalDays = 6;
  if (success && previous.repetitions >= 2) {
    intervalDays = Math.min(MAX_DAYS, Math.round(previous.intervalDays * previous.easeFactor));
  }
  return {
    ...previous, easeFactor, intervalDays, repetitions: success ? previous.repetitions + 1 : 0,
    dueAt: shiftCalendarDay(now, intervalDays), streak: success ? previous.streak + 1 : 0, updatedAt: now,
  };
}

export function recordAttempt(progress, id, { correct, quality = null }, now = Date.now()) {
  const last = progress.records[id] ?? freshRecord();
  const current = quality === null ? last : schedule(last, quality, now);
  const attempts = last.attempts + (correct === null ? 0 : 1);
  const solvedCount = last.solvedCount + (correct === true ? 1 : 0);
  const solveDays = correct === true
    ? [...new Set([...progress.solveDays, dayKey(now)])].sort()
    : progress.solveDays;
  return {
    version: VERSION,
    records: { ...progress.records, [id]: { ...current, attempts, solvedCount, updatedAt: now } },
    solveDays,
  };
}

function validateRecord(record) {
  if (!record || typeof record !== 'object' || !Number.isFinite(record.easeFactor) || record.easeFactor < 1.3) {
    throw new TypeError('Invalid review record.');
  }
  for (const key of ['intervalDays', 'repetitions', 'dueAt', 'streak', 'attempts', 'solvedCount', 'updatedAt']) {
    if (!Number.isSafeInteger(record[key]) || record[key] < 0) throw new TypeError('Invalid review record.');
  }
  if (record.intervalDays > MAX_DAYS || record.solvedCount > record.attempts || record.streak > record.repetitions ||
      record.dueAt > 100_000_000 * DAY_MS || record.updatedAt > 100_000_000 * DAY_MS) {
    throw new TypeError('Invalid review record.');
  }
  return Object.fromEntries(Object.keys(freshRecord()).map((key) => [key, record[key]]));
}

function validDay(day) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const date = new Date(day + 'T00:00:00Z');
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === day;
}

export function decodeBackup(raw) {
  const progress = JSON.parse(raw);
  if (progress?.version !== VERSION || !progress.records || typeof progress.records !== 'object' ||
      Array.isArray(progress.records) || !Array.isArray(progress.solveDays) || !progress.solveDays.every(validDay)) {
    throw new TypeError('Unsupported backup format.');
  }
  const records = Object.fromEntries(Object.entries(progress.records).map(([id, record]) => {
    if (!/^[a-f\d]{24}$/.test(id)) throw new TypeError('Invalid puzzle ID.');
    return [id, validateRecord(record)];
  }));
  return { version: VERSION, records, solveDays: [...new Set(progress.solveDays)].sort() };
}

export function mergeProgress(current, incoming) {
  const records = { ...current.records };
  for (const [id, record] of Object.entries(incoming.records)) {
    if (!records[id] || records[id].updatedAt < record.updatedAt) records[id] = record;
  }
  return { version: VERSION, records, solveDays: [...new Set([...current.solveDays, ...incoming.solveDays])].sort() };
}

export function loadProgress(storage) {
  const cached = storage.getItem(STORAGE_KEY);
  return cached === null ? emptyProgress() : decodeBackup(cached);
}

export function saveProgress(storage, progress) {
  storage.setItem(STORAGE_KEY, JSON.stringify(progress));
}
