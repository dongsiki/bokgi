import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const projectRoot = fileURLToPath(new URL('./', import.meta.url));
const root = fileURLToPath(new URL('./docs/', import.meta.url));
const port = Number(process.argv.find((arg) => /^\d+$/.test(arg)) || 8770);
const shouldOpen = process.argv.includes('--open');
const USERNAME_RE = /^[\w-]{3,25}$/;
const LOCAL_ORIGIN_RE = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/;
const CHESS_HEADERS = {
  Accept: 'application/json',
  'User-Agent': 'chess-blunder-trainer/1.0 (local personal review)',
};
let syncInFlight = null;

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

function openBrowser(url) {
  if (!shouldOpen || process.platform !== 'win32') return;
  spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
}

function openingFromPgn(pgn, eco) {
  const explicit = pgn?.match(/^\[Opening "([^"]+)"\]/m)?.[1];
  if (explicit) return explicit;
  const raw = pgn?.match(/^\[ECOUrl "([^"]+)"\]/m)?.[1] ?? eco;
  try {
    const parsed = new URL(raw);
    const slug = parsed.pathname.split('/').filter(Boolean).at(-1);
    return slug?.split(/-\d+\./)[0].replaceAll('-', ' ') || 'Unknown';
  } catch {
    return 'Unknown';
  }
}

async function fetchChessPreview(username) {
  const player = username.toLowerCase();
  const base = `https://api.chess.com/pub/player/${player}/games`;
  const idxRes = await fetch(`${base}/archives`, {
    headers: CHESS_HEADERS,
    signal: AbortSignal.timeout(12_000),
  });
  if (idxRes.status === 404) return { status: 404, body: { error: '해당 사용자나 공개 기보를 찾을 수 없습니다. 사용자 이름을 확인해 주세요.' } };
  if (idxRes.status === 429) return { status: 429, body: { error: '요청이 너무 많습니다. 잠시 뒤 다시 시도해 주세요.' } };
  if (!idxRes.ok) return { status: 502, body: { error: `Chess.com 응답 오류 (HTTP ${idxRes.status})` } };
  const index = await idxRes.json();
  const months = (Array.isArray(index.archives) ? index.archives : [])
    .filter((a) => typeof a === 'string' && a.toLowerCase().startsWith(`${base}/`) && /^\d{4}\/(?:0[1-9]|1[0-2])$/.test(a.slice(base.length + 1)))
    .sort()
    .slice(-3)
    .reverse();

  const games = [];
  for (const monthUrl of months) {
    const mRes = await fetch(monthUrl, { headers: CHESS_HEADERS, signal: AbortSignal.timeout(12_000) });
    if (!mRes.ok) continue;
    const month = await mRes.json();
    for (const g of month.games ?? []) {
      if (g.rules !== 'chess' || !g.white?.username || !g.black?.username) continue;
      const opponent = g.white.username.toLowerCase() === player ? g.black.username : g.white.username;
      games.push({
        url: typeof g.url === 'string' && g.url.startsWith('https://') ? g.url : null,
        endTime: g.end_time,
        timeClass: g.time_class,
        opponent,
        opening: openingFromPgn(g.pgn, g.eco),
      });
    }
    if (games.length >= 8) break;
  }
  return { status: 200, body: { games: games.sort((a, b) => b.endTime - a.endTime).slice(0, 8) } };
}

function corsHeaders(request) {
  const origin = request.headers.origin;
  if (origin === 'null' || (origin && LOCAL_ORIGIN_RE.test(origin))) {
    return {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      Vary: 'Origin',
    };
  }
  return {};
}

function runCommand(command, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: projectRoot,
      env: { ...process.env, ...env },
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk.toString('utf8'); });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error((stderr || stdout || `Exit code ${code}`).trim()));
    });
  });
}

function resolveUvBinary() {
  const userProfile = process.env.USERPROFILE;
  if (userProfile) {
    const candidate = path.join(userProfile, '.local', 'bin', 'uv.exe');
    if (existsSync(candidate)) return candidate;
  }
  return 'uv';
}

async function runGameSync({ username, limit = 0, depth = 15 }) {
  const player = username.toLowerCase();
  const outDir = path.join(projectRoot, '.work', 'profiles', player);
  await fs.mkdir(outDir, { recursive: true });
  const uv = resolveUvBinary();
  const stockfish = path.join(projectRoot, '.work', 'engine', 'stockfish', 'stockfish-windows-x86-64-universal.exe');
  const uvCache = path.join(projectRoot, '.work', 'uv-cache');
  const safeDepth = Math.max(10, Math.min(18, Number(depth) || 15));
  const safeLimit = Math.max(0, Math.min(500, Number(limit) || 0));
  const fetchArgs = [
    'run', '--offline', '--with-requirements', path.join('pipeline', 'requirements.txt'),
    'python', path.join('pipeline', 'fetch_blunders.py'),
    '--username', player,
    ...(safeLimit > 0 ? ['--days', '3650', '--max-games', String(safeLimit)] : ['--all']),
    '--depth', String(safeDepth),
    '--time-classes', 'rapid,blitz,classical,daily,bullet',
    '--workers', '12',
    '--stockfish', stockfish,
    '--output-dir', outDir,
  ];
  const { stdout } = await runCommand(uv, fetchArgs, { UV_CACHE_DIR: uvCache });
  const [puzzles, stats] = await Promise.all([
    fs.readFile(path.join(outDir, 'puzzles.json'), 'utf8').then(JSON.parse),
    fs.readFile(path.join(outDir, 'stats.json'), 'utf8').then(JSON.parse),
  ]);
  const match = stdout.match(/(\d+)\s+new game\(s\)/);
  return {
    ok: true,
    engine: 'native',
    username: player,
    newGames: match ? Number(match[1]) : 0,
    totalGames: stats.gamesProcessed ?? 0,
    puzzleCount: puzzles.length,
    puzzles,
    stats,
  };
}

async function readJsonBody(request) {
  let raw = '';
  for await (const chunk of request) {
    raw += chunk.toString('utf8');
    if (raw.length > 16_384) throw new Error('Request body too large');
  }
  return raw ? JSON.parse(raw) : {};
}

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, 'http://127.0.0.1');
    const cors = corsHeaders(request);
    if (request.method === 'OPTIONS' && url.pathname.startsWith('/api/')) {
      response.writeHead(204, cors).end();
      return;
    }
    if (url.pathname === '/api/health') {
      response.writeHead(200, { ...cors, 'Content-Type': 'application/json; charset=utf-8' }).end('{"ok":true}');
      return;
    }
    if (url.pathname === '/api/sync') {
      if (request.method !== 'POST') {
        response.writeHead(405, { ...cors, 'Content-Type': 'application/json; charset=utf-8' })
          .end(JSON.stringify({ error: 'Method Not Allowed' }));
        return;
      }
      let username = '';
      let limit = 0;
      let depth = 15;
      try {
        const body = await readJsonBody(request);
        if (typeof body?.username === 'string' && body.username.trim()) {
          username = body.username.trim();
        }
        if (body?.limit !== undefined) limit = Number(body.limit) || 0;
        if (body?.depth !== undefined) depth = Number(body.depth) || 15;
      } catch {
        response.writeHead(400, { ...cors, 'Content-Type': 'application/json; charset=utf-8' })
          .end(JSON.stringify({ error: '잘못된 요청 형식입니다.' }));
        return;
      }
      if (!USERNAME_RE.test(username)) {
        response.writeHead(400, { ...cors, 'Content-Type': 'application/json; charset=utf-8' })
          .end(JSON.stringify({ error: '영문, 숫자, 밑줄, 하이픈으로 된 사용자 이름을 입력해 주세요.' }));
        return;
      }
      try {
        if (!syncInFlight) {
          syncInFlight = runGameSync({ username, limit, depth }).finally(() => { syncInFlight = null; });
        }
        const result = await syncInFlight;
        response.writeHead(200, {
          ...cors,
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        }).end(JSON.stringify(result));
      } catch (error) {
        response.writeHead(500, {
          ...cors,
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        }).end(JSON.stringify({ error: error.message || '동기화에 실패했습니다.' }));
      }
      return;
    }
    if (url.pathname === '/api/chess-preview') {
      const username = (url.searchParams.get('username') || '').trim();
      if (!USERNAME_RE.test(username)) {
        response.writeHead(400, { ...cors, 'Content-Type': 'application/json; charset=utf-8' })
          .end(JSON.stringify({ error: '영문, 숫자, 밑줄, 하이픈으로 된 사용자 이름을 입력해 주세요.' }));
        return;
      }
      const res = await fetchChessPreview(username);
      response.writeHead(res.status, {
        ...cors,
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      }).end(JSON.stringify(res.body));
      return;
    }

    const relative = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html';
    const file = path.resolve(root, relative);
    if (!file.startsWith(root)) {
      response.writeHead(403).end('Forbidden');
      return;
    }
    let content = await fs.readFile(file);
    const ext = path.extname(file).toLowerCase();
    if (ext === '.html') {
      content = Buffer.from(
        content.toString('utf8').replace('</head>', '<script>window.__LOCAL_CHESS_PROXY__="/api/chess-preview";window.__LOCAL_SYNC_URL__="/api/sync";</script></head>'),
        'utf8'
      );
    }
    response.writeHead(200, {
      'Content-Type': mime[ext] ?? 'application/octet-stream',
      'Cache-Control': 'no-store',
    }).end(content);
  } catch (err) {
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not Found');
  }
});

server.on('error', async (err) => {
  if (err.code === 'EADDRINUSE') {
    const url = `http://127.0.0.1:${port}/`;
    try {
      const check = await fetch(`${url}api/health`, { signal: AbortSignal.timeout(1500) });
      if (check.ok) {
        console.log(`Already running at ${url} — opening browser.`);
        openBrowser(url);
        process.exit(0);
      }
    } catch {}
    // Fallback to an ephemeral port if another unrelated process uses 8770
    server.listen(0, '127.0.0.1');
    return;
  }
  console.error(err);
  process.exit(1);
});

server.listen(port, '127.0.0.1', () => {
  const actualPort = server.address().port;
  const url = `http://127.0.0.1:${actualPort}/`;
  console.log(`Chess Blunder Trainer running at ${url}`);
  console.log('Close this window or press Ctrl+C to stop.');
  openBrowser(url);
});
