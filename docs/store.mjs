const DB_NAME = 'bokdot-profiles-v1';
const STORE_NAME = 'profiles';
const ACTIVE_KEY = 'bokdot.activeProfile';

const memoryFallback = new Map();
let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'username' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function normalizeUser(username) {
  return String(username || '').trim().toLowerCase();
}

export function getActiveProfileName() {
  try {
    return normalizeUser(localStorage.getItem(ACTIVE_KEY));
  } catch {
    return '';
  }
}

export function setActiveProfileName(username) {
  const key = normalizeUser(username);
  try {
    if (key) localStorage.setItem(ACTIVE_KEY, key);
    else localStorage.removeItem(ACTIVE_KEY);
  } catch {
    /* ignore storage restriction */
  }
}

export async function saveProfile({ username, puzzles, stats, engine = 'wasm' }) {
  const key = normalizeUser(username);
  if (!key || !Array.isArray(puzzles) || !stats) return null;
  const record = {
    username: key,
    puzzles,
    stats,
    engine,
    gamesProcessed: stats.gamesProcessed ?? 0,
    puzzleCount: puzzles.length,
    updatedAt: Date.now(),
  };
  memoryFallback.set(key, record);
  const db = await openDb();
  if (!db) return record;
  await new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
  return record;
}

export async function loadProfile(username) {
  const key = normalizeUser(username);
  if (!key) return null;
  const db = await openDb();
  if (!db) return memoryFallback.get(key) ?? null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result ?? memoryFallback.get(key) ?? null);
      req.onerror = () => resolve(memoryFallback.get(key) ?? null);
    } catch {
      resolve(memoryFallback.get(key) ?? null);
    }
  });
}

export async function listProfiles() {
  const db = await openDb();
  let rows = [];
  if (db) {
    rows = await new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).getAll();
        req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
        req.onerror = () => resolve([]);
      } catch {
        resolve([]);
      }
    });
  }
  const merged = new Map();
  for (const row of memoryFallback.values()) merged.set(row.username, row);
  for (const row of rows) merged.set(row.username, row);
  return [...merged.values()]
    .map(({ username, gamesProcessed, puzzleCount, updatedAt, engine }) => ({
      username,
      gamesProcessed: gamesProcessed ?? 0,
      puzzleCount: puzzleCount ?? 0,
      updatedAt: updatedAt ?? 0,
      engine: engine || 'wasm',
    }))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function deleteProfile(username) {
  const key = normalizeUser(username);
  if (!key) return;
  memoryFallback.delete(key);
  const db = await openDb();
  if (!db) return;
  await new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
