import assert from 'node:assert/strict';
import test from 'node:test';
import {
  STORAGE_KEY, dailyStreak, dayKey, decodeBackup, emptyProgress, freshRecord, isDue, loadProgress,
  mergeProgress, recordAttempt, saveProgress, schedule, shiftCalendarDay,
} from '../docs/srs.mjs';

const ID = '2'.repeat(24);
const NOW = new Date(2026, 6, 25, 10).getTime();

test('SM-2 first three successes schedule one, six and sixteen calendar days', () => {
  const first = schedule(freshRecord(), 5, NOW);
  assert.equal(first.intervalDays, 1);
  assert.equal(first.dueAt, shiftCalendarDay(NOW, 1));
  const second = schedule(first, 5, first.dueAt);
  assert.equal(second.intervalDays, 6);
  const third = schedule(second, 5, second.dueAt);
  assert.equal(third.intervalDays, 16);
  assert.equal(third.repetitions, 3);
  assert.equal(third.streak, 3);
});

test('failure resets repetition and enforces the ease floor', () => {
  const strong = { ...freshRecord(), easeFactor: 1.5, repetitions: 4, intervalDays: 20, streak: 4 };
  const failure = schedule(strong, 1, NOW);
  assert.equal(failure.easeFactor, 1.3);
  assert.equal(failure.intervalDays, 1);
  assert.equal(failure.repetitions, 0);
  assert.equal(failure.streak, 0);
  assert.throws(() => schedule(strong, 6, NOW), RangeError);
});

test('new and overdue records are due at the exact boundary', () => {
  assert.equal(isDue(undefined, NOW), true);
  const review = schedule(freshRecord(), 3, NOW);
  assert.equal(isDue(review, review.dueAt - 1), false);
  assert.equal(isDue(review, review.dueAt), true);
});

test('attempts, solved count, reveal, and solve days stay consistent', () => {
  let data = recordAttempt(emptyProgress(), ID, { correct: false }, NOW);
  assert.equal(data.records[ID].attempts, 1);
  assert.equal(data.records[ID].dueAt, 0);
  data = recordAttempt(data, ID, { correct: true, quality: 3 }, NOW);
  assert.deepEqual(data.solveDays, [dayKey(NOW)]);
  assert.equal(data.records[ID].attempts, 2);
  assert.equal(data.records[ID].solvedCount, 1);
  data = recordAttempt(data, ID, { correct: null, quality: 1 }, shiftCalendarDay(NOW, 1));
  assert.equal(data.records[ID].attempts, 2);
  assert.equal(data.records[ID].streak, 0);
  assert.deepEqual(data.solveDays, [dayKey(NOW)]);
});

test('daily streak counts a continuous run through today or yesterday', () => {
  const days = [-3, -2, -1].map((offset) => dayKey(shiftCalendarDay(NOW, offset)));
  assert.equal(dailyStreak(days, NOW), 3);
  days.push(dayKey(NOW));
  assert.equal(dailyStreak(days, NOW), 4);
  assert.equal(dailyStreak(days, shiftCalendarDay(NOW, 2)), 0);
});

test('localStorage serialization round trips progress and preserves schedule', () => {
  const memory = new Map();
  const storage = { getItem: (key) => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value) };
  assert.deepEqual(loadProgress(storage), emptyProgress());
  const data = recordAttempt(emptyProgress(), ID, { correct: true, quality: 5 }, NOW);
  saveProgress(storage, data);
  assert.equal(memory.has(STORAGE_KEY), true);
  assert.deepEqual(loadProgress(storage), data);
});

test('backup import validates dates, counters and safe puzzle IDs and retains newer records', () => {
  const current = recordAttempt(emptyProgress(), ID, { correct: true, quality: 5 }, NOW);
  const earlier = recordAttempt(emptyProgress(), ID, { correct: null, quality: 1 }, NOW - 1);
  assert.deepEqual(mergeProgress(current, decodeBackup(JSON.stringify(earlier))), current);
  assert.throws(() => decodeBackup('{"version":1,"records":{"__proto__":{}},"solveDays":[]}'), TypeError);
  assert.throws(() => decodeBackup('{"version":1,"records":{},"solveDays":["2026-02-31"]}'), TypeError);
  assert.throws(() => decodeBackup(JSON.stringify({ ...current, records: { [ID]: { ...current.records[ID], solvedCount: 20 } } })), TypeError);
});
