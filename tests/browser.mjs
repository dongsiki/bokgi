import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Chess } from '../docs/vendor/chess.mjs';
import { emptyProgress, STORAGE_KEY } from '../docs/srs.mjs';

const { chromium } = await import('../.work/node_modules/playwright-core/index.mjs')
  .catch(() => import('playwright-core'));
const root = fileURLToPath(new URL('../docs/', import.meta.url));
const evidence = fileURLToPath(new URL('../.work/evidence/', import.meta.url));
await fs.mkdir(evidence, { recursive: true });
const mime = { '.html': 'text/html', '.css': 'text/css', '.mjs': 'text/javascript', '.js': 'text/javascript', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.json': 'application/json' };
const prefix = '/chess-blunder-trainer/';
let served = 0;
const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, 'http://127.0.0.1');
    const relative = url.pathname.slice(prefix.length) || 'index.html';
    const file = path.resolve(root, relative);
    assert.ok(url.pathname.startsWith(prefix) && file.startsWith(root));
    const content = await fs.readFile(file);
    served += 1;
    response.writeHead(200, { 'Content-Type': mime[path.extname(file)] ?? 'application/octet-stream' }).end(content);
  } catch {
    response.writeHead(404).end();
  }
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;
const address = origin + prefix;
const windowsChrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const executablePath = process.env.CHROME_PATH || (process.platform === 'win32' ? windowsChrome : undefined);
const errors = [];
const results = [];
let browser;

function checked(message) {
  results.push(message);
  console.log('PASS ' + message);
}

try {
  browser = await chromium.launch({ executablePath, headless: true, args: ['--mute-audio'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, colorScheme: 'light' });
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (entry) => { if (entry.type() === 'error') errors.push(entry.text()); });
  const records = JSON.parse(await fs.readFile(path.join(root, 'data/puzzles.json'), 'utf8'));
  assert.ok(records.length >= 3, 'Run the browser smoke test with at least three playable puzzles');
  const external = [];
  const apiDiagnostics = [];
  let malformedPreview = false;
  const expectLivePreview = process.env.VERIFY_LIVE_PREVIEW === '1';
  const username = 'demo_player';
  const api = 'https://api.chess.com/pub/player/' + username.toLowerCase() + '/games';
  page.on('response', (response) => {
    if (response.url().startsWith(api)) apiDiagnostics.push(response.status() + ' ' + response.url());
  });
  page.on('requestfailed', (request) => {
    if (request.url().startsWith(api)) apiDiagnostics.push(request.failure()?.errorText + ' ' + request.url());
  });
  if (expectLivePreview) {
    const protocol = await context.newCDPSession(page);
    await protocol.send('Network.enable');
    protocol.on('Network.responseReceivedExtraInfo', ({ statusCode, headers }) => {
      if (statusCode >= 400) apiDiagnostics.push('HTTP ' + statusCode + ' (' + (headers.server || 'unknown server') + ')');
    });
  }
  await page.route('**/*', async (route) => {
    const url = route.request().url();
    if (url.startsWith(origin)) return route.continue();
    if (url.startsWith(api)) {
      if (expectLivePreview) return route.continue();
      if (malformedPreview) return route.fulfill({ body: 'Invalid upstream JSON', contentType: 'application/json' });
      if (url.endsWith('/archives')) return route.fulfill({ json: { archives: [api + '/2026/12'] } });
      return route.fulfill({ json: { games: [{
        rules: 'chess', white: { username }, black: { username: 'BrowserOpponent' },
        url: 'https://www.chess.com/game/live/1', end_time: 1796850000,
        time_class: 'rapid', pgn: '[Opening "Italian Game"]',
      }] } });
    }
    external.push(url);
    return route.abort('internetdisconnected');
  });

  const square = (name) => page.locator('button[data-square="' + name + '"]');
  const status = () => page.locator('#puzzle-message').textContent();
  const boardReady = () => page.locator('#training-grid').waitFor({ state: 'visible' });
  const sourceTitle = () => page.locator('#puzzle-number').textContent();
  const go = (name) => page.getByRole('navigation').getByRole('button', { name, exact: true }).click();
  const clickMove = async (uci) => {
    await square(uci.slice(0, 2)).click();
    await square(uci.slice(2, 4)).click();
    const promote = { q: '퀸', r: '룩', b: '비숍', n: '나이트' }[uci[4]];
    if (promote) await page.locator('#promotion-dialog').getByRole('button', { name: promote, exact: true }).click();
  };

  const response = await page.goto(address);
  assert.equal(response.status(), 200);
  await boardReady();
  assert.equal(await page.locator('#board-art .square-light').count(), 32);
  assert.equal(await page.getByRole('button', { name: /^[a-h][1-8] / }).count(), 64);
  assert.equal(await sourceTitle(), '1 / ' + records.length);
  assert.equal(await page.locator('button[data-square]').first().getAttribute('data-square'), records[0].playerColor === 'w' ? 'a8' : 'h1');
  await page.screenshot({ path: path.join(evidence, 'desktop-training.png'), fullPage: true });
  checked('subpath HTTP 200, 64 named board controls and automatic orientation');

  await square(records[0].bestMoveUci.slice(0, 2)).click();
  assert.equal(await square(records[0].bestMoveUci.slice(0, 2)).getAttribute('aria-pressed'), 'true');
  assert.ok(await page.locator('.legal-dot, .legal-capture').count());
  const first = records[0];
  await clickMove(first.blunderMoveUci);
  assert.match(await status(), /다시 두어/);
  await page.keyboard.press('h');
  assert.equal(await page.locator('.board-hint').count(), 1);
  await page.keyboard.press('f');
  assert.equal(await page.locator('button[data-square]').first().getAttribute('data-square'), first.playerColor === 'w' ? 'h1' : 'a8');
  await page.keyboard.press('r');
  assert.equal(await page.locator('.board-hint').count(), 0);
  const [from, to] = [first.bestMoveUci.slice(0, 2), first.bestMoveUci.slice(2, 4)];
  const fromBox = await square(from).boundingBox();
  const toBox = await square(to).boundingBox();
  await page.mouse.move(fromBox.x + fromBox.width / 2, fromBox.y + fromBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(toBox.x + toBox.width / 2, toBox.y + toBox.height / 2, { steps: 10 });
  await page.mouse.up();
  if (first.bestMoveUci[4]) {
    await page.locator('#promotion-dialog button[value="' + first.bestMoveUci[4] + '"]').click();
  }
  assert.match(await status(), /정답/);
  assert.equal(await page.locator('.arrow-best').count(), 1);
  assert.equal(await page.locator('.arrow-blunder').count(), 1);
  assert.equal(await page.locator('#session-solved').textContent(), '1');
  await page.screenshot({ path: path.join(evidence, 'desktop-solution.png'), fullPage: true });
  await page.locator('#study-steps button').nth(1).click();
  assert.equal(await page.locator('.board-last').count(), 2);
  assert.equal(await page.locator('.arrow-best').count(), 0);
  await page.getByRole('button', { name: '실수 뒤 수순' }).click();
  assert.equal(await page.locator('#study-steps button').nth(1).textContent(), first.blunderMoveSan);
  checked('wrong move, legal dots, H/F/R, drag to solve, both arrows and variation playback');

  await page.keyboard.press('n');
  const second = records[1];
  const original = await sourceTitle();
  const uci = second.bestMoveUci;
  await square(uci.slice(0, 2)).focus();
  await page.keyboard.press('Enter');
  const order = await page.locator('button[data-square]').evaluateAll((controls) => controls.map((button) => button.dataset.square));
  const firstIndex = order.indexOf(uci.slice(0, 2));
  const secondIndex = order.indexOf(uci.slice(2, 4));
  const column = secondIndex % 8 - firstIndex % 8;
  const row = Math.floor(secondIndex / 8) - Math.floor(firstIndex / 8);
  for (let index = 0; index < Math.abs(column); index += 1) await page.keyboard.press(column < 0 ? 'ArrowLeft' : 'ArrowRight');
  for (let index = 0; index < Math.abs(row); index += 1) await page.keyboard.press(row < 0 ? 'ArrowUp' : 'ArrowDown');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.square), uci.slice(2, 4));
  assert.notEqual(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), 'none');
  await page.keyboard.press('Enter');
  if (uci[4]) await page.locator('#promotion-dialog button[value="' + uci[4] + '"]').click();
  assert.match(await status(), /정답/);
  await page.keyboard.press('n');
  assert.notEqual(await sourceTitle(), original);
  await page.keyboard.press('s');
  assert.match(await status(), /해답/);
  await page.reload();
  await boardReady();
  assert.equal(await page.locator('#session-solved').textContent(), '2');
  assert.equal(await page.locator('#due-count').textContent(), String(records.length - 3));
  checked('keyboard-only move, focus, reveal, next, and stored review schedule after reload');

  await page.locator('[data-mode="focus"]').click();
  await page.locator('#phase').selectOption('endgame');
  await page.locator('#opening').selectOption(records[0].openingName);
  await page.locator('#severity').selectOption('mate');
  await page.locator('#motif').selectOption('missed_mate');
  assert.match(await page.locator('#empty-training').innerText(), /조건에 맞는/);
  await page.locator('[data-mode="all"]').click();
  await page.locator('#library-rows button').first().click();
  assert.match(await sourceTitle(), /^1 /);
  await go('분석');
  assert.equal(await page.locator('#phase-chart svg').count(), 3);
  assert.ok(await page.locator('#motif-chart svg').count() >= 3);
  assert.ok(await page.locator('#opening-chart svg').count() >= 3);
  assert.equal(await page.locator('#streak-chart li').count(), 14);
  assert.equal(await page.locator('#streak-chart li[data-solved="true"]').count(), 1);
  await page.screenshot({ path: path.join(evidence, 'desktop-analytics.png'), fullPage: true });
  checked('combined filters, no-match state, all-puzzle library and four analytics charts');

  await go('설정');
  assert.equal(await page.locator('#chess-username').inputValue(), '');
  await page.locator('#chess-username').fill('!');
  await page.locator('#preview-submit').click();
  assert.equal(await page.locator('#chess-username').getAttribute('aria-invalid'), 'true');
  await page.locator('#chess-username').fill(username);
  await page.locator('#preview-submit').click();
  await page.waitForFunction(() => !document.querySelector('#preview-submit').disabled, null, { timeout: 45_000 });
  if (expectLivePreview) {
    await fs.writeFile(path.join(evidence, 'live-preview-diagnostics.json'), JSON.stringify({
      status: await page.locator('#preview-status').textContent(),
      fallbackLink: await page.locator('#preview-archive').getAttribute('href'),
      apiDiagnostics, errors,
    }, null, 2) + '\n');
  }
  assert.ok(await page.locator('#preview-results li').count(), JSON.stringify({
    status: await page.locator('#preview-status').textContent(), apiDiagnostics, errors,
  }));
  assert.match(await page.locator('#preview-status').textContent(), /최근 \d+개 대국/);
  if (!expectLivePreview) {
    malformedPreview = true;
    await page.locator('#preview-submit').click();
    await page.locator('#preview-archive').waitFor();
    assert.equal(await page.locator('#preview-archive').getAttribute('href'), 'https://www.chess.com/games/archive/' + username);
    malformedPreview = false;
    await page.locator('#preview-submit').click();
    await page.locator('#preview-results li').first().waitFor();
    assert.equal(await page.locator('#preview-archive').isVisible(), false);
  }
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#export').click();
  const download = await downloadPromise;
  const exported = JSON.parse(await fs.readFile(await download.path(), 'utf8'));
  assert.equal(Object.values(exported.records).filter((record) => record.solvedCount > 0).length, 2);
  await page.locator('#backup-file').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('null') });
  await page.locator('#backup-status[data-error="true"]').waitFor();
  assert.equal(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)).version, STORAGE_KEY), 1);
  const extra = { ...emptyProgress(), solveDays: ['2025-03-12'] };
  await page.locator('#backup-file').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(extra)) });
  await page.locator('#backup-status[data-error="false"]').waitFor();
  const days = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)).solveDays, STORAGE_KEY);
  assert.ok(days.includes('2025-03-12'));
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  await page.screenshot({ path: path.join(evidence, 'dark-settings.png'), fullPage: true });
  await page.locator('#theme').click();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
  await page.screenshot({ path: path.join(evidence, 'light-settings.png'), fullPage: true });
  checked('username default, ' + (expectLivePreview ? 'live CORS PubAPI' : 'mocked PubAPI') + ', input recovery, JSON download/import, theme');

  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    for (const nav of ['훈련', '분석', '설정']) {
      await go(nav);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, nav + ' overflow');
    }
  }
  await go('훈련');
  await page.locator('#theme').click();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  await page.screenshot({ path: path.join(evidence, 'mobile-training-320.png'), fullPage: true });
  assert.deepEqual(external, []);
  assert.deepEqual(errors, []);
  checked('320 px and 390 px reflow, zero unexpected network requests, zero browser errors');
  await fs.writeFile(path.join(evidence, 'browser-results.json'),
    JSON.stringify({ address, requestsServed: served, chromium: browser.version(), results, errors, external, apiDiagnostics }, null, 2) + '\n');
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
}
