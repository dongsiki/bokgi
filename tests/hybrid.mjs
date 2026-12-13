import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { verifyPuzzle } from './check-dataset.mjs';

const { chromium } = await import('../.work/node_modules/playwright-core/index.mjs')
  .catch(() => import('playwright-core'));

const root = fileURLToPath(new URL('../docs/', import.meta.url));
const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const scratchDir = 'C:/Users/admin/AppData/Roaming/orca/agy-sessions/575336d3f0f3f3fd310efad50505629b/brain/e1f0d0c1-acd3-4517-8038-744954428abc/scratch';
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
};

// Static server (NO COOP/COEP headers, NO /api/sync -> 100% identical to GitHub Pages!)
const staticServer = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1');
    const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html';
    const file = path.resolve(root, rel);
    if (!file.startsWith(root)) return res.writeHead(403).end();
    const content = await fs.readFile(file);
    res.writeHead(200, { 'Content-Type': mime[path.extname(file).toLowerCase()] ?? 'application/octet-stream' }).end(content);
  } catch {
    res.writeHead(404).end();
  }
});

await new Promise((resolve) => staticServer.listen(0, '127.0.0.1', resolve));
const staticOrigin = 'http://127.0.0.1:' + staticServer.address().port;
const executablePath = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';

// Real short game with obvious tactical blunders for Stockfish 19 WASM to catch deterministically
const sampleGames = [
  {
    url: 'https://www.chess.com/game/live/999000001',
    uuid: '11111111-2222-3333-4444-555555555551',
    end_time: 1797100000,
    rules: 'chess',
    time_class: 'rapid',
    time_control: '600',
    pgn: '[Event "Live Chess"]\n[White "TestHero"]\n[Black "BotOpp"]\n[ECO "C50"]\n[Opening "Italian Game"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. Nc3 Nf6 5. O-O O-O 6. d3 d6 7. Bg5 h6 8. Bh4 g5 9. Nxg5 hxg5 10. Bxg5 Bg4 11. Qxg4 Nxg4 12. Bxd8 Raxd8 1-0',
  },
  {
    url: 'https://www.chess.com/game/live/999000002',
    uuid: '11111111-2222-3333-4444-555555555552',
    end_time: 1797100500,
    rules: 'chess',
    time_class: 'blitz',
    time_control: '180',
    pgn: '[Event "Live Chess"]\n[White "BotOpp2"]\n[Black "TestHero"]\n[ECO "B10"]\n[Opening "Caro Kann Defense"]\n\n1. e4 c6 2. d4 d5 3. Nc3 dxe4 4. Nxe4 Bf5 5. Ng3 Bg6 6. Nf3 Nf6 7. Bd3 e6 8. O-O Nbd7 9. Re1 Qc7 10. c3 Bd6 11. Bg5 Qa5 12. Ne5 Nxe5 13. dxe5 Bxe5 14. Rxe5 Qxe5 0-1',
  },
];

let browser;
let nativeProc;
try {
  // ===== TEST 1: Pure Browser Stockfish 19 WASM (GitHub Pages mode) =====
  browser = await chromium.launch({ executablePath, headless: true, args: ['--mute-audio'] });
  const page = await browser.newPage({ viewport: { width: 1424, height: 865 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  await page.route('https://api.chess.com/pub/player/testhero/games/**', async (route) => {
    const url = route.request().url();
    if (url.endsWith('/archives')) {
      return route.fulfill({ json: { archives: ['https://api.chess.com/pub/player/testhero/games/2026/12'] } });
    }
    return route.fulfill({ json: { games: sampleGames } });
  });

  await page.goto(staticOrigin + '/');
  await page.locator('#training-grid').waitFor({ state: 'visible' });
  assert.equal(await page.locator('.brand-text').textContent(), 'Bokgi.com');
  assert.match(await page.title(), /복기닷컴|복닷/);

  await page.locator('#open-account').click();
  await page.locator('#account-dialog').waitFor({ state: 'visible' });
  const badge = await page.locator('#engine-mode-badge').textContent();
  assert.match(badge, /Stockfish 19 WASM/, 'Expected WASM badge on static host, got: ' + badge);

  await page.locator('#analyze-username').fill('TestHero');
  await page.locator('#analyze-limit').selectOption('10');
  await page.locator('#analyze-depth').selectOption('12');
  await page.locator('#analyze-submit').click();

  await page.waitForFunction(() => {
    const btn = document.querySelector('#analyze-submit');
    const txt = document.querySelector('#analyze-progress-text')?.textContent || '';
    return !btn.disabled && /분석 완료/.test(txt);
  }, null, { timeout: 60_000 });

  await page.screenshot({ path: path.join(scratchDir, 'verify_bokdot_modal_wasm.png') });
  const progressText = await page.locator('#analyze-progress-text').textContent();
  const sourceAfterWasm = await page.locator('#dataset-source').textContent();
  assert.match(sourceAfterWasm, /testhero · 2판 · \d+개/);

  // Pull stored puzzles from IndexedDB and validate EVERY puzzle with verifyPuzzle!
  const stored = await page.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open('bokdot-profiles-v1', 1);
    req.onsuccess = () => {
      const tx = req.result.transaction('profiles', 'readonly');
      const g = tx.objectStore('profiles').get('testhero');
      g.onsuccess = () => resolve(g.result);
      g.onerror = () => reject(g.error);
    };
    req.onerror = () => reject(req.error);
  }));
  assert.ok(stored && stored.puzzles.length >= 1, 'Expected >=1 blunder puzzle from WASM');
  for (const puzzle of stored.puzzles) verifyPuzzle(puzzle);
  console.log('PASS WASM Stockfish 19 in-browser analysis:', progressText, 'validated', stored.puzzles.length, 'puzzle(s)');

  // Reload and confirm IndexedDB profile persists across reload
  await page.reload();
  await page.locator('#training-grid').waitFor({ state: 'visible' });
  assert.match(await page.locator('#dataset-source').textContent(), /testhero · 2판/);
  await page.screenshot({ path: path.join(scratchDir, 'verify_bokdot_desktop_reloaded.png') });

  // Switch back to bundled demo via saved profile list
  await page.locator('#open-account').click();
  await page.locator('#saved-profiles button.profile-pick', { hasText: '실전 데모' }).click();
  await page.locator('#account-dialog').waitFor({ state: 'hidden' });
  assert.match(await page.locator('#dataset-source').textContent(), /실전 데모 · 12개/);
  assert.deepEqual(errors, []);
  console.log('PASS IndexedDB multi-profile persistence & instant switching (0 errors)');

  // ===== TEST 2: Local Native 12-Parallel Hybrid Multi-Account Sync =====
  const nativePort = 8779;
  nativeProc = spawn(process.execPath, [path.join(projectRoot, 'serve_trainer.mjs'), String(nativePort)], {
    cwd: projectRoot,
    stdio: 'ignore',
  });
  for (let i = 0; i < 30; i += 1) {
    try {
      const h = await fetch(`http://127.0.0.1:${nativePort}/api/health`);
      if (h.ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }

  const beforeDefault = await fs.readFile(path.join(root, 'data', 'puzzles.json'), 'utf8');
  const syncRes = await fetch(`http://127.0.0.1:${nativePort}/api/sync`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'hikaru', limit: 2, depth: 12 }),
    signal: AbortSignal.timeout(90_000),
  });
  const payload = await syncRes.json();
  assert.equal(syncRes.status, 200, JSON.stringify(payload));
  assert.equal(payload.ok, true);
  assert.equal(payload.engine, 'native');
  assert.equal(payload.username, 'hikaru');
  assert.equal(payload.totalGames, 2);
  for (const puzzle of payload.puzzles) verifyPuzzle(puzzle);
  const afterDefault = await fs.readFile(path.join(root, 'data', 'puzzles.json'), 'utf8');
  assert.equal(beforeDefault, afterDefault, 'Other-account native sync must not modify bundled demo docs/data');
  await fs.rm(path.join(projectRoot, '.work', 'profiles', 'hikaru'), { recursive: true, force: true });
  console.log('PASS Local Native 12-core multi-account sync (hikaru 2 games ->', payload.puzzleCount, 'puzzles, default data untouched)');
} finally {
  await browser?.close();
  try { nativeProc?.kill(); } catch {}
  await new Promise((resolve) => staticServer.close(resolve));
}
