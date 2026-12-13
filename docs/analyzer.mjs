import { Chess } from './vendor/chess.mjs';
import { openingFromPgn, networkLink } from './data.mjs';

const MATE_CP = 10_000;
const MATERIAL = { p: 1, n: 3, b: 3, r: 5, q: 9 };
const DEFAULT_CLASSES = new Set(['rapid', 'blitz', 'classical', 'daily', 'bullet']);
const UCI_MOVE = /^[a-h][1-8][a-h][1-8][qrbn]?$/;

function canonicalUrl(value) {
  const safe = networkLink(value);
  if (!safe) return null;
  try {
    const parsed = new URL(safe);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    return 'https://' + host + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

function chesscomTimeClass(row) {
  const kind = row.time_class;
  const match = String(row.time_control || '').match(/^(\d+)(?:\+(\d+))?$/);
  if (kind === 'rapid' && match) {
    const base = Number(match[1] || 0);
    const inc = Number(match[2] || 0);
    if (base + 60 * inc >= 3600) return 'classical';
  }
  return kind;
}

function sha256HexSync(text) {
  const bytes = new TextEncoder().encode(text);
  const k = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const bitLen = bytes.length * 8;
  const totalLen = (((bytes.length + 9 + 63) >> 6) << 6);
  const padded = new Uint8Array(totalLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(totalLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(totalLen - 4, bitLen >>> 0, false);
  const w = new Uint32Array(64);
  const rotr = (v, n) => (v >>> n) | (v << (32 - n));
  for (let offset = 0; offset < totalLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + k[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0; h[1] = (h[1] + b) >>> 0; h[2] = (h[2] + c) >>> 0; h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0; h[5] = (h[5] + f) >>> 0; h[6] = (h[6] + g) >>> 0; h[7] = (h[7] + hh) >>> 0;
  }
  return Array.from(h, (x) => x.toString(16).padStart(8, '0')).join('');
}

function phaseFor(board) {
  let nonpawn = 0;
  for (const row of board.board()) {
    for (const piece of row) {
      if (piece && piece.type !== 'p' && piece.type !== 'k') nonpawn += MATERIAL[piece.type] || 0;
    }
  }
  if (nonpawn <= 22) return 'endgame';
  if (board.moveNumber() <= 12) return 'opening';
  return 'middlegame';
}

function materialGain(fen, uciLine, color) {
  let total = 0;
  const replay = new Chess(fen);
  for (const uci of uciLine.slice(0, 4)) {
    if (!UCI_MOVE.test(uci)) break;
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    const promotion = uci[4];
    const target = replay.get(to);
    const moving = replay.get(from);
    const turn = replay.turn();
    let moved;
    try {
      moved = replay.move({ from, to, promotion });
    } catch {
      break;
    }
    if (!moved) break;
    let value = moved.flags.includes('e') ? 1 : (target ? (MATERIAL[target.type] || 0) : 0);
    if (promotion && moving?.type === 'p') value += (MATERIAL[promotion] || 0) - 1;
    total += turn === color ? value : -value;
  }
  return total;
}

function motifFor(beforeFen, afterFen, bestLine, refutationLine, before, after, phase, playerColor) {
  if (before.mate != null && before.cp > 0 && !(after.mate != null && after.cp > 0)) return 'missed_mate';
  if (after.mate != null && after.cp < 0 && phase !== 'endgame') return 'king_safety';
  if (phase === 'endgame') return 'endgame_mistake';
  const oppColor = playerColor === 'w' ? 'b' : 'w';
  const reply = refutationLine[0];
  if (reply && UCI_MOVE.test(reply)) {
    const check = new Chess(afterFen);
    const cap = check.get(reply.slice(2, 4));
    if (cap && materialGain(afterFen, refutationLine, oppColor) >= 3) return 'hanging_piece';
  }
  if (materialGain(beforeFen, bestLine, playerColor) >= 2 || materialGain(afterFen, refutationLine, oppColor) >= 2) {
    return 'missed_tactic';
  }
  return 'positional_blunder';
}

function scoreToCp(score) {
  if (score.mate != null) {
    if (score.mate > 0) return MATE_CP - score.mate;
    if (score.mate < 0) return -MATE_CP - score.mate;
    return score.cp ?? 0;
  }
  return score.cp;
}

function invertScore(score) {
  return {
    cp: -score.cp,
    mate: score.mate != null ? -score.mate : null,
    pv: score.pv,
  };
}

function sanitizePv(fen, rawMoves, maxPlies) {
  const replay = new Chess(fen);
  const legal = [];
  for (const uci of rawMoves) {
    if (legal.length >= maxPlies || !UCI_MOVE.test(uci)) break;
    try {
      const m = replay.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      if (!m) break;
      legal.push(uci);
    } catch {
      break;
    }
  }
  return legal;
}

export function summarizeDataset(puzzles, username, processedGames) {
  const phases = new Map();
  const openings = new Map();
  const motifs = new Map();
  for (const puzzle of puzzles) {
    motifs.set(puzzle.motif, (motifs.get(puzzle.motif) || 0) + 1);
    if (puzzle.evalBeforeMate != null || puzzle.evalAfterMate != null) continue;
    if (!phases.has(puzzle.phase)) phases.set(puzzle.phase, []);
    phases.get(puzzle.phase).push(puzzle.cpLoss);
    if (!openings.has(puzzle.openingName)) openings.set(puzzle.openingName, []);
    openings.get(puzzle.openingName).push(puzzle.cpLoss);
  }
  const mean = (arr) => Math.floor(arr.reduce((a, b) => a + b, 0) / arr.length + 0.5);
  const phaseAverages = Object.fromEntries(
    [...phases.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, mean(v)])
  );
  const motifCounts = Object.fromEntries([...motifs.entries()].sort(([a], [b]) => a.localeCompare(b)));
  const worstOpenings = [...openings.entries()]
    .map(([name, values]) => ({ name, averageCpLoss: mean(values), count: values.length }))
    .sort((a, b) => b.averageCpLoss - a.averageCpLoss || a.name.localeCompare(b.name));
  return {
    schemaVersion: 1,
    source: 'chesscom',
    username: username.toLowerCase(),
    puzzleCount: puzzles.length,
    gamesProcessed: processedGames.length,
    processedGames,
    phaseAverages,
    motifCounts,
    worstOpenings,
  };
}

class StockfishWasmWorker {
  constructor(workerUrl) {
    this.worker = new Worker(workerUrl);
    this.handlers = new Set();
    this.worker.onmessage = (event) => {
      const line = String(event.data || '');
      for (const fn of this.handlers) fn(line);
    };
    this.ready = this.init();
  }

  waitFor(predicate, timeoutMs = 20_000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.handlers.delete(listener);
        reject(new Error('Stockfish WASM 응답 시간이 초과되었습니다.'));
      }, timeoutMs);
      const listener = (line) => {
        if (predicate(line)) {
          clearTimeout(timer);
          this.handlers.delete(listener);
          resolve(line);
        }
      };
      this.handlers.add(listener);
    });
  }

  async init() {
    const uciOk = this.waitFor((line) => line.trim() === 'uciok');
    this.worker.postMessage('uci');
    await uciOk;
    this.worker.postMessage('setoption name Hash value 32');
    const readyOk = this.waitFor((line) => line.trim() === 'readyok');
    this.worker.postMessage('isready');
    await readyOk;
  }

  async newGame() {
    await this.ready;
    this.worker.postMessage('ucinewgame');
    const readyOk = this.waitFor((line) => line.trim() === 'readyok');
    this.worker.postMessage('isready');
    await readyOk;
  }

  async evaluate(fen, depth, signal) {
    await this.ready;
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    return new Promise((resolve, reject) => {
      let bestCp = 0;
      let bestMate = null;
      let bestPv = [];
      let bestDepth = -1;
      const cleanup = () => {
        this.handlers.delete(onLine);
        signal?.removeEventListener('abort', onAbort);
      };
      const onAbort = () => {
        cleanup();
        try { this.worker.postMessage('stop'); } catch {}
        reject(new DOMException('Aborted', 'AbortError'));
      };
      const onLine = (line) => {
        if (line.startsWith('info ') && line.includes(' score ') && !line.includes('lowerbound') && !line.includes('upperbound')) {
          const dMatch = line.match(/\bdepth (\d+)/);
          const d = dMatch ? Number(dMatch[1]) : 0;
          const cpMatch = line.match(/\bscore cp (-?\d+)/);
          const mateMatch = line.match(/\bscore mate (-?\d+)/);
          const pvMatch = line.match(/\bpv (.+)$/);
          if (d >= bestDepth && (cpMatch || mateMatch)) {
            bestDepth = d;
            if (mateMatch) {
              bestMate = Number(mateMatch[1]);
              bestCp = scoreToCp({ mate: bestMate, cp: 0 });
            } else {
              bestMate = null;
              bestCp = Number(cpMatch[1]);
            }
            if (pvMatch) bestPv = pvMatch[1].trim().split(/\s+/);
          }
        } else if (line.startsWith('bestmove ')) {
          cleanup();
          const bm = line.split(/\s+/)[1];
          if (!bestPv.length && bm && UCI_MOVE.test(bm)) bestPv = [bm];
          resolve({ cp: bestCp, mate: bestMate, pv: bestPv });
        }
      };
      this.handlers.add(onLine);
      signal?.addEventListener('abort', onAbort, { once: true });
      this.worker.postMessage('position fen ' + fen);
      this.worker.postMessage('go depth ' + depth);
    });
  }

  terminate() {
    this.handlers.clear();
    try { this.worker.terminate(); } catch {}
  }
}

async function fetchJsonRetry(url, signal) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const response = await fetch(url, {
      credentials: 'omit',
      headers: { Accept: 'application/json' },
      signal,
    });
    if (response.status === 404) throw new Error('해당 Chess.com 사용자나 공개 기보를 찾을 수 없습니다.');
    if (response.status === 429 || response.status >= 500) {
      if (attempt === 2) throw new Error('Chess.com 요청 한도에 걸렸습니다. 잠시 후 다시 시도해 주세요.');
      await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
      continue;
    }
    if (!response.ok) throw new Error('Chess.com API 응답 오류 (HTTP ' + response.status + ')');
    return response.json();
  }
  throw new Error('Chess.com에서 기보를 불러오지 못했습니다.');
}

async function fetchPendingGames(username, { limit, classes, seenAliases, signal, onStatus }) {
  const player = username.toLowerCase();
  const root = 'https://api.chess.com/pub/player/' + encodeURIComponent(player) + '/games';
  onStatus?.('Chess.com 아카이브 목록 조회 중…');
  const index = await fetchJsonRetry(root + '/archives', signal);
  const archives = (Array.isArray(index.archives) ? index.archives : [])
    .filter((u) => typeof u === 'string' && u.toLowerCase().startsWith(root + '/'))
    .sort()
    .reverse();
  if (!archives.length) return [];

  const pending = [];
  const localSeen = new Set(seenAliases);
  for (let i = 0; i < archives.length; i += 1) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    onStatus?.(`기보 수집 중 (${i + 1}/${archives.length}개월)…`);
    const month = await fetchJsonRetry(archives[i], signal);
    const rows = (Array.isArray(month.games) ? month.games : [])
      .slice()
      .sort((a, b) => (b.end_time || 0) - (a.end_time || 0));
    for (const row of rows) {
      const timeClass = chesscomTimeClass(row);
      if (row.rules !== 'chess' || !classes.has(timeClass) || !row.pgn) continue;
      const url = canonicalUrl(row.url);
      const aliases = [];
      if (url) aliases.push('url:' + url);
      if (row.uuid) aliases.push('uuid:' + String(row.uuid).toLowerCase());
      if (!aliases.length) continue;
      if (aliases.some((alias) => localSeen.has(alias))) continue;
      aliases.forEach((alias) => localSeen.add(alias));
      pending.push({
        pgn: row.pgn,
        gameUrl: url,
        playedAt: Number.isFinite(row.end_time) ? new Date(row.end_time * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z') : null,
        timeClass,
        aliases,
        eco: row.eco,
      });
      if (limit > 0 && pending.length >= limit) return pending;
    }
  }
  return pending;
}

async function analyzeSingleGame(worker, item, username, { depth, cpLossThreshold = 180, beforeCapCp = 700, pvPlies = 5, signal }) {
  const parser = new Chess();
  try {
    parser.loadPgn(item.pgn);
  } catch {
    return [];
  }
  const headers = parser.header();
  if (headers.SetUp === '1' || headers.Variant && headers.Variant.toLowerCase() !== 'standard') return [];
  const white = headers.White || '?';
  const black = headers.Black || '?';
  const player = username.toLowerCase();
  const playerColor = white.toLowerCase() === player ? 'w' : black.toLowerCase() === player ? 'b' : null;
  if (!playerColor) return [];
  const opponent = playerColor === 'w' ? black : white;
  const openingEco = headers.ECO || '';
  const openingName = openingFromPgn(item.pgn, item.eco);
  const history = parser.history({ verbose: true });
  if (!history.length) return [];

  await worker.newGame();
  const board = new Chess();
  const records = [];

  for (let ply = 0; ply < history.length; ply += 1) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const step = history[ply];
    const beforeFen = board.fen();
    const uci = step.from + step.to + (step.promotion || '');
    const turn = board.turn();
    board.move({ from: step.from, to: step.to, promotion: step.promotion });
    if (turn !== playerColor) continue;

    const beforeEval = await worker.evaluate(beforeFen, depth, signal);
    const bestPv = sanitizePv(beforeFen, beforeEval.pv, pvPlies);
    if (!bestPv.length || bestPv[0] === uci) continue;

    const beforeCp = scoreToCp(beforeEval);
    const wasPlayable = beforeEval.mate != null ? beforeCp > 0 : Math.abs(beforeCp) <= beforeCapCp;
    if (!wasPlayable) continue;

    const afterFen = board.fen();
    let afterEval;
    if (board.isCheckmate()) {
      afterEval = { cp: MATE_CP, mate: 0, pv: [] };
    } else if (board.isDraw()) {
      afterEval = { cp: 0, mate: null, pv: [] };
    } else {
      const oppEval = await worker.evaluate(afterFen, depth, signal);
      afterEval = invertScore(oppEval);
    }

    const afterCp = scoreToCp(afterEval);
    const mateSwing =
      (beforeEval.mate != null && beforeCp > 0 && !(afterEval.mate != null && afterCp > 0)) ||
      (afterEval.mate != null && afterCp < 0 && beforeEval.mate == null);
    const loss = beforeCp - afterCp;
    if (loss <= 0 || (!mateSwing && loss < cpLossThreshold)) continue;

    const beforeBoard = new Chess(beforeFen);
    const bestMoveObj = beforeBoard.move({
      from: bestPv[0].slice(0, 2),
      to: bestPv[0].slice(2, 4),
      promotion: bestPv[0][4],
    });
    if (!bestMoveObj) continue;
    const beforeBoardForPhase = new Chess(beforeFen);
    const phase = phaseFor(beforeBoardForPhase);
    const refutation = sanitizePv(afterFen, afterEval.pv, pvPlies);
    const idKey = `${item.aliases[0]}:${ply}:${playerColor}`;
    records.push({
      id: sha256HexSync(idKey).slice(0, 24),
      gameUrl: item.gameUrl,
      playedAt: item.playedAt,
      timeClass: item.timeClass,
      playerColor,
      opponent,
      openingEco,
      openingName,
      fen: beforeFen,
      blunderMoveUci: uci,
      blunderMoveSan: step.san,
      bestMoveUci: bestPv[0],
      bestMoveSan: bestMoveObj.san,
      pvLineUci: bestPv,
      refutationLineUci: refutation,
      evalBeforeCp: beforeCp,
      evalAfterCp: afterCp,
      cpLoss: loss,
      evalBeforeMate: beforeEval.mate,
      evalAfterMate: afterEval.mate,
      phase,
      motif: motifFor(beforeFen, afterFen, bestPv, refutation, { cp: beforeCp, mate: beforeEval.mate }, { cp: afterCp, mate: afterEval.mate }, phase, playerColor),
    });
  }
  return records;
}

export function canRunBrowserWasm() {
  return typeof Worker !== 'undefined' && typeof location !== 'undefined' && location.protocol !== 'file:';
}

export async function analyzeUserInBrowser({
  username,
  limit = 20,
  depth = 12,
  classes = DEFAULT_CLASSES,
  existingPuzzles = [],
  existingProcessed = [],
  workerUrl = './vendor/stockfish/stockfish-19-lite-single.js',
  signal,
  onProgress,
  onGameDone,
}) {
  if (!canRunBrowserWasm()) {
    throw new Error('브라우저 보안 정책상 file://에서는 웹 Stockfish를 실행할 수 없습니다. 로컬 서버(체스_복기_실행.bat) 또는 웹 주소에서 실행해 주세요.');
  }
  const processed = existingProcessed.map((row) => [...row]);
  const seenAliases = new Set(processed.flat());
  const puzzleMap = new Map(existingPuzzles.map((p) => [p.id, p]));

  const pending = await fetchPendingGames(username, {
    limit,
    classes,
    seenAliases,
    signal,
    onStatus: (message) => onProgress?.({ done: 0, total: 0, puzzleCount: puzzleMap.size, message }),
  });

  if (!pending.length) {
    const ordered = [...puzzleMap.values()].sort((a, b) => (b.playedAt || '').localeCompare(a.playedAt || '') || b.id.localeCompare(a.id));
    const stats = summarizeDataset(ordered, username, processed);
    return { newGames: 0, puzzles: ordered, stats };
  }

  const concurrency = Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 4) - 1), pending.length);
  onProgress?.({ done: 0, total: pending.length, puzzleCount: puzzleMap.size, message: `Stockfish 19 WASM(${concurrency}병렬) 준비 중…` });

  const workers = Array.from({ length: concurrency }, () => new StockfishWasmWorker(workerUrl));
  let cursor = 0;
  let done = 0;
  let analyzed = 0;

  const snapshot = () => {
    const ordered = [...puzzleMap.values()].sort((a, b) => (b.playedAt || '').localeCompare(a.playedAt || '') || b.id.localeCompare(a.id));
    return { puzzles: ordered, stats: summarizeDataset(ordered, username, processed) };
  };

  try {
    await Promise.all(workers.map(async (worker) => {
      while (cursor < pending.length) {
        if (signal?.aborted) break;
        const item = pending[cursor];
        cursor += 1;
        const records = await analyzeSingleGame(worker, item, username, { depth, signal });
        if (signal?.aborted) break;
        for (const record of records) puzzleMap.set(record.id, record);
        processed.push([...item.aliases]);
        analyzed += 1;
        done += 1;
        const current = snapshot();
        onProgress?.({
          done,
          total: pending.length,
          puzzleCount: current.puzzles.length,
          message: `분석 중 (${done}/${pending.length}판) · 퍼즐 ${current.puzzles.length}개`,
        });
        await onGameDone?.({ ...current, done, total: pending.length, newGames: analyzed });
      }
    }));
  } catch (error) {
    if (error?.name !== 'AbortError') throw error;
  } finally {
    for (const worker of workers) worker.terminate();
  }

  const final = snapshot();
  return { newGames: analyzed, ...final, aborted: Boolean(signal?.aborted) };
}
