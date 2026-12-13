export const PHASES = { opening: '오프닝', middlegame: '미들게임', endgame: '엔드게임' };
export const MOTIFS = {
  hanging_piece: '기물 손실', missed_mate: '메이트 기회 놓침', missed_tactic: '전술 기회 놓침',
  king_safety: '킹 안전', endgame_mistake: '엔드게임 실수', positional_blunder: '포지션 실수',
};
export const TIME_CLASSES = { rapid: '래피드', blitz: '블리츠', classical: '클래식', bullet: '불렛', daily: '데일리' };
const USERNAME = /^[\w-]{3,25}$/;

export function mateEvaluation(puzzle) {
  return puzzle.evalBeforeMate != null || puzzle.evalAfterMate != null;
}

export function lossLabel(puzzle) {
  return mateEvaluation(puzzle) ? '메이트 전환' : puzzle.cpLoss + ' cp';
}

export function openingLabel(name) {
  return name === 'Unknown' || !name ? '미분류' : name;
}

export function networkLink(value) {
  try {
    const target = new URL(value);
    return target.protocol === 'https:' && !target.username && !target.password ? target.href : null;
  } catch {
    return null;
  }
}

export function openingFromPgn(pgn, eco) {
  const explicit = pgn?.match(/^\[Opening "([^"]+)"\]/m)?.[1];
  if (explicit) return explicit;
  const url = networkLink(pgn?.match(/^\[ECOUrl "([^"]+)"\]/m)?.[1] ?? eco);
  if (!url) return 'Unknown';
  const slug = new URL(url).pathname.split('/').filter(Boolean).at(-1);
  return slug?.split(/-\d+\./)[0].replaceAll('-', ' ') || 'Unknown';
}

async function getPublicJson(url) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(12_000), credentials: 'omit', headers: { Accept: 'application/json' },
  });
  if (response.status === 404) throw new Error('해당 사용자나 공개 기보를 찾을 수 없습니다. 사용자 이름을 확인해 주세요.');
  if (response.status === 429) throw new Error('요청이 너무 많습니다. 잠시 뒤 다시 시도해 주세요.');
  if (!response.ok) throw new Error('Chess.com에서 기보를 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
  return response.json();
}

export async function previewGames(username) {
  if (!USERNAME.test(username)) throw new TypeError('영문, 숫자, 밑줄, 하이픈으로 된 사용자 이름을 입력해 주세요.');
  const player = username.toLowerCase();
  const proxy = typeof globalThis !== 'undefined' && globalThis.__LOCAL_CHESS_PROXY__;
  if (proxy) {
    const response = await fetch(proxy + '?username=' + encodeURIComponent(player), {
      signal: AbortSignal.timeout(15_000),
      headers: { Accept: 'application/json' },
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload?.error || 'Chess.com에서 기보를 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
    return Array.isArray(payload.games) ? payload.games : [];
  }
  const root = 'https://api.chess.com/pub/player/' + player + '/games';
  const index = await getPublicJson(root + '/archives');
  const months = (Array.isArray(index.archives) ? index.archives : []).filter((address) => {
    if (typeof address !== 'string' || !address.toLowerCase().startsWith(root + '/')) return false;
    return /^\d{4}\/(?:0[1-9]|1[0-2])$/.test(address.slice(root.length + 1));
  }).sort().slice(-3).reverse();
  const games = [];
  for (const address of months) {
    const month = await getPublicJson(address);
    for (const game of month.games ?? []) {
      if (game.rules !== 'chess' || !game.white?.username || !game.black?.username) continue;
      const opponent = game.white.username.toLowerCase() === player ? game.black.username : game.white.username;
      games.push({
        url: networkLink(game.url), endTime: game.end_time, timeClass: game.time_class,
        opponent, opening: openingFromPgn(game.pgn, game.eco),
      });
    }
    if (games.length >= 8) break;
  }
  return games.sort((a, b) => b.endTime - a.endTime).slice(0, 8);
}

export function analyticsFor(puzzles) {
  const samples = puzzles.filter((puzzle) => !mateEvaluation(puzzle));
  const avg = (records) => records.length
    ? Math.round(records.reduce((sum, puzzle) => sum + puzzle.cpLoss, 0) / records.length) : null;
  const phase = Object.entries(PHASES).map(([key, name]) =>
    ({ name, value: avg(samples.filter((puzzle) => puzzle.phase === key)) }));
  const motif = Object.entries(MOTIFS).map(([key, name]) => ({
    name, value: puzzles.filter((puzzle) => puzzle.motif === key).length,
  })).filter((row) => row.value).sort((a, b) => b.value - a.value);
  const openingGroups = new Map();
  for (const puzzle of samples) {
    const name = openingLabel(puzzle.openingName);
    if (!openingGroups.has(name)) openingGroups.set(name, []);
    openingGroups.get(name).push(puzzle);
  }
  const opening = [...openingGroups].filter(([name]) => name !== '미분류').map(([name, group]) => ({
    name: name + ' (' + group.length + '건)', value: avg(group),
  })).sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, 'ko')).slice(0, 5);
  return { phase, motif, opening };
}
