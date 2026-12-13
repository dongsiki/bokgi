import { Chess } from './vendor/chess.mjs';
import { Board, PIECE_NAMES } from './board.mjs';
import {
  STORAGE_KEY, dailyStreak, dayKey, decodeBackup, emptyProgress, isDue, loadProgress,
  mergeProgress, recordAttempt, saveProgress, shiftCalendarDay,
} from './srs.mjs';
import {
  PHASES, MOTIFS, TIME_CLASSES, analyticsFor, lossLabel, mateEvaluation, networkLink,
  openingLabel, previewGames,
} from './data.mjs';
import {
  deleteProfile, getActiveProfileName, listProfiles, loadProfile, saveProfile, setActiveProfileName,
} from './store.mjs';
import { analyzeUserInBrowser, canRunBrowserWasm } from './analyzer.mjs';

const byId = (id) => document.getElementById(id);
const setText = (id, text) => { byId(id).textContent = text; };
const listened = (id, type, listener) => byId(id).addEventListener(type, listener);
const PAGES = ['training', 'analytics', 'settings'];
const PAGE_SIZE = 12;
const DATE_FORMAT = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium' });

const state = {
  page: 'training', mode: 'due', puzzles: [], stats: {}, defaultDataset: null, queue: [], current: null, error: null,
  ready: false, flipped: false, selected: null, libraryPage: 0, showHint: false,
  progress: emptyProgress(), view: null, reviewed: false, mistakes: 0, usedHint: false,
  status: '', tone: '', line: 'best', ply: 0, promotion: null, storageError: false,
  syncAbort: null, syncing: false,
};

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function action(label, callback) {
  const button = node('button', label);
  button.type = 'button';
  button.addEventListener('click', callback);
  return button;
}

function refreshPersistence() {
  try {
    state.progress = mergeProgress(state.progress, loadProgress(localStorage));
  } catch {
    state.storageError = true;
  }
}

function save(update) {
  refreshPersistence();
  state.progress = update(state.progress);
  try {
    saveProgress(localStorage, state.progress);
    state.storageError = false;
  } catch {
    state.storageError = true;
  }
}

const chessBoard = new Board(byId('board'), {
  choose: chooseSquare,
  dragMove: (from, to) => {
    state.selected = from;
    const moves = possibleMoves().filter((move) => move.to === to);
    if (moves.length) evaluateChoices(moves);
    else drawBoard();
  },
});

function initialMessage() {
  return '기물과 이동할 칸을 선택하세요.';
}

function filterQueue() {
  if (state.mode === 'due') {
    const now = Date.now();
    return state.puzzles.filter(({ id }) => isDue(state.progress.records[id], now))
      .sort((a, b) => (state.progress.records[a.id]?.dueAt || 0) - (state.progress.records[b.id]?.dueAt || 0));
  }
  if (state.mode !== 'focus') return [...state.puzzles];
  const [phase, motif, opening, severity] = ['phase', 'motif', 'opening', 'severity'].map((id) => byId(id).value);
  return state.puzzles.filter((puzzle) =>
    (!phase || phase === puzzle.phase) && (!motif || motif === puzzle.motif) &&
    (!opening || opening === puzzle.openingName) &&
    (!severity || (severity === 'mate' ? mateEvaluation(puzzle) : puzzle.cpLoss >= Number(severity))));
}

function setCurrent(puzzle) {
  state.current = puzzle ?? null;
  state.reviewed = false;
  state.mistakes = 0;
  state.usedHint = false;
  state.promotion = null;
  state.flipped = puzzle?.playerColor === 'b';
  resetBoard();
}

function resetBoard() {
  state.selected = null;
  state.showHint = false;
  state.view = null;
  state.status = initialMessage();
  state.tone = '';
  state.line = 'best';
  state.ply = 0;
  renderTraining();
}

function startMode(mode) {
  if (!state.ready) return;
  state.mode = mode;
  state.queue = filterQueue();
  state.libraryPage = 0;
  setCurrent(state.queue[0]);
}

function nextPuzzle() {
  if (!state.current) return;
  const index = state.queue.indexOf(state.current);
  const ordered = [...state.queue.slice(index + 1), ...state.queue.slice(0, index + 1)];
  if (state.mode === 'due') {
    const next = ordered.find((puzzle) => puzzle !== state.current && isDue(state.progress.records[puzzle.id]));
    if (next) setCurrent(next);
    else if (!isDue(state.progress.records[state.current.id])) startMode('due');
    else {
      state.status = '다른 복습 퍼즐이 없습니다. 이 퍼즐을 마치거나 전체 실수로 이동해 보세요.';
      state.tone = '';
      renderTraining();
    }
  } else if (ordered[0] !== state.current) {
    const next = ordered[0];
    state.libraryPage = Math.floor(state.queue.indexOf(next) / PAGE_SIZE);
    setCurrent(next);
  }
}

function possibleMoves() {
  return state.current && !state.view && state.selected
    ? new Chess(state.current.fen).moves({ square: state.selected, verbose: true }) : [];
}

function chooseSquare(square) {
  if (!state.current || state.view) return;
  const options = possibleMoves().filter((move) => move.to === square);
  if (options.length) {
    evaluateChoices(options);
    return;
  }
  const piece = new Chess(state.current.fen).get(square);
  state.selected = state.selected !== square && piece?.color === state.current.playerColor ? square : null;
  drawBoard();
}

function evaluateChoices(choices) {
  if (choices.length === 1) {
    submit(choices[0]);
    return;
  }
  const dialog = byId('promotion-dialog');
  const previousFocus = document.activeElement;
  dialog.returnValue = 'cancel';
  state.promotion = { choices, previousFocus };
  byId('promotion-options').replaceChildren(...choices.map(({ promotion }) => {
    const button = node('button', PIECE_NAMES[promotion]);
    button.type = 'submit';
    button.value = promotion;
    return button;
  }));
  dialog.showModal();
}

function track(correct, quality) {
  if (!state.current) return;
  const id = state.current.id;
  save((progress) => recordAttempt(progress, id, {
    correct, quality: isDue(progress.records[id]) ? quality : null,
  }));
}

function submit(move) {
  if (!state.current || state.view) return;
  const puzzle = state.current;
  const board = new Chess(puzzle.fen);
  const uci = move.from + move.to + (move.promotion || '');
  const played = board.move(move);
  const validAnswer = uci === puzzle.bestMoveUci ||
    (puzzle.bestMoveSan.endsWith('#') && board.isCheckmate());
  state.selected = null;
  if (validAnswer) {
    const quality = state.reviewed ? null : state.mistakes ? 3 : state.usedHint ? 4 : 5;
    track(true, quality);
    state.reviewed = true;
    state.view = 'solved';
    state.ply = 0;
    state.status = '정답입니다. 실수 수와 엔진의 추천 수순을 비교해 보세요.';
    state.tone = 'good';
  } else {
    state.mistakes += 1;
    track(false, null);
    state.status = played.san + '보다 좋은 수가 있습니다. 다시 두어 보세요.';
    state.tone = 'bad';
  }
  renderTraining();
  if (validAnswer && state.storageError) announceStorageFailure();
}

function announceStorageFailure() {
  state.status += ' 브라우저 저장이 제한되어 현재 탭에만 기록됩니다.';
  renderTraining();
}

function hint() {
  if (!state.current || state.view) return;
  state.usedHint = true;
  state.showHint = true;
  const square = state.current.bestMoveUci.slice(0, 2);
  state.status = '힌트 · ' + square + '의 기물을 살펴보세요.';
  state.tone = '';
  renderTraining();
}

function reveal() {
  if (!state.current || state.view) return;
  if (!state.reviewed) track(null, 1);
  state.reviewed = true;
  state.view = 'revealed';
  state.selected = null;
  state.status = '해답을 열었습니다. 실수 뒤에 이어지는 수도 살펴보세요.';
  state.tone = '';
  renderTraining();
  if (state.storageError) announceStorageFailure();
}

function lineMoves() {
  const puzzle = state.current;
  return state.line === 'best' ? puzzle.pvLineUci : [puzzle.blunderMoveUci, ...(puzzle.refutationLineUci ?? [])];
}

function activeUsername() {
  return state.stats.username || byId('chess-username')?.value.trim() || '';
}

function renderPlayerBars() {
  const puzzle = state.current;
  if (!puzzle) return;
  const bottomColor = state.flipped ? 'b' : 'w';
  const topColor = state.flipped ? 'w' : 'b';
  const userAtBottom = bottomColor === puzzle.playerColor;
  const userName = activeUsername() || '내 기보';
  const opponentName = puzzle.opponent || '미상';
  byId('top-avatar').dataset.color = topColor;
  byId('bottom-avatar').dataset.color = bottomColor;
  setText('top-player-name', userAtBottom ? opponentName : userName);
  setText('bottom-player-name', userAtBottom ? userName : opponentName);
  setText('top-player-tag', (topColor === 'w' ? '백' : '흑') + (userAtBottom ? ' · 상대' : ' · 내 기보'));
  setText('top-game-meta', TIME_CLASSES[puzzle.timeClass] || PHASES[puzzle.phase] || '');
  setText('orientation', (state.flipped ? '흑' : '백') + ' 기준');
}

function renderEvalBar() {
  const puzzle = state.current;
  const bar = byId('eval-bar');
  if (!puzzle || !bar) return;
  const showAfter = Boolean(state.view && state.line === 'blunder' && state.ply >= 1);
  const mate = showAfter ? puzzle.evalAfterMate : puzzle.evalBeforeMate;
  const cp = showAfter ? puzzle.evalAfterCp : puzzle.evalBeforeCp;
  const sign = puzzle.playerColor === 'w' ? 1 : -1;
  const whiteMate = mate != null ? mate * sign : null;
  const whiteCp = Number.isFinite(cp) ? cp * sign : 0;
  let whitePct = 50;
  let score = '0.0';
  let whiteWinning = true;
  if (whiteMate != null) {
    whiteWinning = whiteMate > 0;
    whitePct = whiteWinning ? 96 : 4;
    score = 'M' + Math.abs(whiteMate);
  } else {
    whiteWinning = whiteCp >= 0;
    whitePct = Math.max(5, Math.min(95, 50 + 45 * Math.tanh(whiteCp / 550)));
    const pawns = Math.abs(whiteCp) / 100;
    score = pawns >= 10 ? String(Math.round(pawns)) : pawns.toFixed(1);
  }
  bar.dataset.flipped = String(state.flipped);
  byId('eval-white').style.height = whitePct.toFixed(1) + '%';
  const showAtBottom = state.flipped ? !whiteWinning : whiteWinning;
  setText('eval-bottom', showAtBottom ? score : '');
  setText('eval-top', showAtBottom ? '' : score);
}

function drawBoard() {
  if (!state.current) return;
  const puzzle = state.current;
  const board = new Chess(puzzle.fen);
  let lastMove = null;
  if (state.view && state.ply) {
    for (const uci of lineMoves().slice(0, state.ply)) {
      const played = board.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      lastMove = [played.from, played.to];
    }
  }
  const arrows = state.view && !state.ply ? [
    { uci: puzzle.blunderMoveUci, role: 'blunder' }, { uci: puzzle.bestMoveUci, role: 'best' },
  ] : [];
  chessBoard.draw({
    chess: board, flipped: state.flipped, selected: state.selected,
    legal: new Set(possibleMoves().map((move) => move.to)), lastMove, arrows,
    hint: state.showHint && !state.view ? puzzle.bestMoveUci.slice(0, 2) : null,
    interactive: !state.view,
  });
  renderPlayerBars();
  renderEvalBar();
}

function flip() {
  if (!state.current) return;
  state.flipped = !state.flipped;
  drawBoard();
}

function renderStudy() {
  byId('study-card').hidden = !state.view;
  if (!state.view) return;
  const puzzle = state.current;
  setText('blunder-san', puzzle.blunderMoveSan);
  setText('best-san', puzzle.bestMoveSan);
  setText('puzzle-loss', lossLabel(puzzle));
  const href = networkLink(puzzle.gameUrl);
  byId('game-link').hidden = !href;
  if (href) byId('game-link').href = href;
  else byId('game-link').removeAttribute('href');
  const paths = byId('study-paths');
  const steps = byId('study-steps');
  const update = (focusKind, focusIndex) => {
    renderStudy();
    drawBoard();
    const controls = (focusKind === 'path' ? paths : steps).querySelectorAll('button');
    controls[focusIndex]?.focus();
  };
  paths.replaceChildren(...[['best', '최선의 수순'], ['blunder', '실수 뒤 수순']].map(([key, label], index) => {
    const button = action(label, () => {
      state.line = key;
      state.ply = 0;
      update('path', index);
    });
    button.setAttribute('aria-pressed', String(state.line === key));
    return button;
  }));
  const board = new Chess(puzzle.fen);
  const positions = ['처음', ...lineMoves().map((uci) => board.move({
    from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4],
  }).san)];
  steps.replaceChildren(...positions.map((label, index) => {
    const button = action(label, () => {
      state.ply = index;
      update('step', index);
    });
    button.setAttribute('aria-pressed', String(state.ply === index));
    return button;
  }));
}

function renderLibrary() {
  const library = byId('library');
  library.hidden = state.mode === 'due' || !state.queue.length;
  if (library.hidden) return;
  const rows = state.queue.slice(state.libraryPage * PAGE_SIZE, (state.libraryPage + 1) * PAGE_SIZE);
  const list = byId('library-rows');
  list.replaceChildren(...rows.map((puzzle, index) => {
    const li = node('li');
    const label = openingLabel(puzzle.openingName);
    const button = action(undefined, () => {
      setCurrent(puzzle);
      byId('puzzle-title').scrollIntoView({ block: 'nearest' });
      byId('puzzle-title').tabIndex = -1;
      byId('puzzle-title').focus({ preventScroll: true });
    });
    button.append(node('span', label), node('span', PHASES[puzzle.phase] + ' · ' + lossLabel(puzzle)));
    button.setAttribute('aria-label', (state.libraryPage * PAGE_SIZE + index + 1) + '번 ' + label + ', ' + lossLabel(puzzle));
    if (puzzle === state.current) button.setAttribute('aria-current', 'true');
    li.append(button);
    return li;
  }));
  const pages = Math.ceil(state.queue.length / PAGE_SIZE);
  byId('pagination').hidden = pages <= 1;
  byId('library-prev').disabled = state.libraryPage === 0;
  byId('library-next').disabled = state.libraryPage + 1 >= pages;
  setText('library-page', state.libraryPage + 1 + ' / ' + pages);
}

function renderTraining() {
  const { current, progress, puzzles, queue } = state;
  const due = puzzles.filter(({ id }) => isDue(progress.records[id])).length;
  setText('due-count', due);
  setText('mode-count', state.ready && state.mode === 'focus' ? '조건에 맞는 퍼즐 ' + queue.length + '개' : '');
  for (const button of document.querySelectorAll('[data-mode]')) {
    button.setAttribute('aria-pressed', String(button.dataset.mode === state.mode));
  }
  byId('filters').hidden = state.mode !== 'focus';
  const empty = byId('empty-training');
  const activeInside = byId('training-grid').contains(document.activeElement) ||
    byId('panel-body').contains(document.activeElement);
  empty.hidden = Boolean(current);
  byId('training-grid').hidden = !current;
  byId('panel-body').hidden = !current;
  renderLibrary();
  if (!current) {
    if (state.error) empty.textContent = '퍼즐 데이터를 불러오지 못했습니다. 로컬 서버 주소를 확인하고 새로고침해 주세요.';
    else if (!state.ready) empty.textContent = '퍼즐을 불러오는 중입니다.';
    else if (!puzzles.length) empty.textContent = '추출된 퍼즐이 없습니다. 설정에서 자동 분석을 실행해 보세요.';
    else if (state.mode === 'due') empty.textContent = '오늘 복습할 퍼즐이 없습니다. 전체 실수에서 계속 연습할 수 있습니다.';
    else empty.textContent = '이 조건에 맞는 퍼즐이 없습니다. 위 필터를 변경해 보세요.';
    if (activeInside) {
      empty.tabIndex = -1;
      empty.focus();
    }
    return;
  }
  setText('puzzle-number', (queue.indexOf(current) + 1) + ' / ' + queue.length);
  const turn = current.playerColor === 'w' ? '백' : '흑';
  const fullMove = new Chess(current.fen).moveNumber();
  byId('turn-pill').dataset.color = current.playerColor;
  setText('turn-pill', turn + ' 차례 · ' + fullMove + '수');
  const coach = state.view === 'solved'
    ? { key: 'good', badge: '★ 정답', title: '최선의 수를 찾았습니다' }
    : state.view === 'revealed'
      ? { key: 'revealed', badge: '해답', title: '최선의 수를 확인하세요' }
      : state.tone === 'bad'
        ? { key: 'bad', badge: '?? 실수', title: '더 좋은 수가 있습니다' }
        : state.showHint
          ? { key: 'hint', badge: '💡 힌트', title: '이 기물을 살펴보세요' }
          : { key: 'ready', badge: '복기', title: '최선의 수를 찾으세요' };
  byId('coach-bubble').dataset.state = coach.key;
  byId('status-badge').dataset.state = coach.key;
  setText('status-badge', coach.badge);
  setText('puzzle-title', coach.title);
  setText('puzzle-opening', [current.openingEco, openingLabel(current.openingName)].filter(Boolean).join(' · '));
  setText('puzzle-phase', PHASES[current.phase] + (TIME_CLASSES[current.timeClass] ? ' · ' + TIME_CLASSES[current.timeClass] : ''));
  setText('puzzle-opponent', current.opponent || '미상');
  byId('puzzle-message').dataset.tone = state.tone;
  if (byId('puzzle-message').textContent !== state.status) setText('puzzle-message', state.status);
  byId('hint').disabled = Boolean(state.view);
  byId('reveal').disabled = Boolean(state.view);
  byId('next').disabled = state.mode !== 'due' && queue.length <= 1;
  setText('session-solved', puzzles.filter(({ id }) => progress.records[id]?.solvedCount > 0).length);
  byId('session-streak').replaceChildren(document.createTextNode(dailyStreak(progress.solveDays)), node('span', '일'));
  renderStudy();
  drawBoard();
}

function drawChart(id, rows, suffix = '') {
  const target = byId(id);
  const valid = rows.filter((row) => row.value !== null);
  if (!valid.length) {
    target.replaceChildren(node('p', '표시할 데이터가 없습니다.'));
    return;
  }
  const max = Math.max(1, ...valid.map(({ value }) => value));
  const list = node('ul', undefined, 'chart-list');
  for (const { name, value } of rows) {
    const item = node('li', undefined, 'chart-row');
    const track = node('div', undefined, 'chart-track');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const bar = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    svg.setAttribute('aria-hidden', 'true');
    bar.setAttribute('width', ((value ?? 0) / max * 100) + '%');
    bar.setAttribute('height', '100%');
    svg.append(bar);
    track.append(svg);
    item.append(node('span', name), node('strong', value === null ? '기록 없음' : value + suffix), track);
    list.append(item);
  }
  target.replaceChildren(list);
}

function renderAnalytics() {
  const { progress, puzzles } = state;
  const counts = [
    [puzzles.length, '실수 퍼즐'],
    [puzzles.filter(({ id }) => progress.records[id]?.solvedCount > 0).length, '해결한 퍼즐'],
    [dailyStreak(progress.solveDays), '연속 풀이 (일)'],
  ];
  setText('analytics-subtitle', state.error ? '퍼즐 데이터를 불러오지 못했습니다.' :
    '단계와 유형별로 실수를 살펴보세요.');
  byId('analytics-metrics').replaceChildren(...counts.map(([value, label]) => {
    const item = node('div', undefined, 'card metric');
    item.append(node('span', label), node('strong', String(value)));
    return item;
  }));
  const { phase, motif, opening } = analyticsFor(puzzles);
  drawChart('phase-chart', phase, ' cp');
  drawChart('motif-chart', motif, '개');
  drawChart('opening-chart', opening, ' cp');
  const solved = new Set(progress.solveDays);
  const days = node('ul', undefined, 'streak-days');
  for (let offset = -13; offset <= 0; offset += 1) {
    const date = dayKey(shiftCalendarDay(Date.now(), offset));
    const complete = solved.has(date);
    const item = node('li', undefined);
    item.dataset.solved = String(complete);
    item.title = date + (complete ? ' 풀이 성공' : ' 풀이 기록 없음');
    item.setAttribute('aria-label', item.title);
    item.append(node('span', date.slice(-2)), node('span', complete ? '✓' : '·'));
    days.append(item);
  }
  byId('streak-chart').replaceChildren(days);
}

function setPage(key) {
  if (!PAGES.includes(key)) return;
  state.page = key;
  for (const page of PAGES) byId(page).hidden = page !== key;
  for (const button of document.querySelectorAll('nav [data-page]')) {
    if (button.dataset.page === key) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  if (key === 'analytics') renderAnalytics();
  if (key === 'training') renderTraining();
}

function showInline(id, message, error = false) {
  byId(id).dataset.error = String(error);
  setText(id, message);
}

async function preview(event) {
  event.preventDefault();
  const input = byId('chess-username');
  const username = input.value.trim();
  const archive = byId('preview-archive');
  archive.hidden = true;
  archive.removeAttribute('href');
  input.removeAttribute('aria-invalid');
  byId('preview-submit').disabled = true;
  byId('preview-results').replaceChildren();
  showInline('preview-status', '공개 기보를 불러오는 중입니다.');
  try {
    const games = await previewGames(username);
    try { localStorage.setItem('chess-blunder-trainer.username', username); } catch { /* preview still works */ }
    showInline('preview-status', games.length ? '최근 ' + games.length + '개 대국' : '최근 공개 대국이 없습니다.');
    byId('preview-results').replaceChildren(...games.map((game) => {
      const item = node('li');
      const opponent = node(game.url ? 'a' : 'strong', game.opponent + ' 상대 대국');
      if (game.url) {
        opponent.href = game.url;
        opponent.target = '_blank';
        opponent.rel = 'noopener noreferrer';
      }
      const metadata = [
        Number.isFinite(game.endTime) ? DATE_FORMAT.format(new Date(game.endTime * 1000)) : null,
        TIME_CLASSES[game.timeClass], openingLabel(game.opening),
      ].filter(Boolean).join(' · ');
      item.append(opponent, node('span', metadata));
      return item;
    }));
  } catch (error) {
    const invalid = !/^[\w-]{3,25}$/.test(username);
    if (invalid) {
      input.setAttribute('aria-invalid', 'true');
      input.focus();
    }
    const networkError = ['AbortError', 'TimeoutError', 'TypeError', 'SyntaxError'].includes(error.name) && !invalid;
    showInline('preview-status', networkError
      ? '브라우저에서 공개 API에 연결하지 못했습니다. Chess.com에서 기보를 열거나 잠시 뒤 다시 시도해 주세요.'
      : error.message, true);
    if (!invalid) {
      archive.href = 'https://www.chess.com/games/archive/' + encodeURIComponent(username);
      archive.hidden = false;
    }
  } finally {
    byId('preview-submit').disabled = false;
  }
}

function getBackup() {
  refreshPersistence();
  const href = URL.createObjectURL(new Blob([JSON.stringify(state.progress, null, 2)], { type: 'application/json' }));
  const download = node('a');
  download.href = href;
  download.download = 'chess-blunder-progress-' + dayKey() + '.json';
  document.body.append(download);
  download.click();
  download.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
  showInline('backup-status', 'JSON 백업 다운로드를 시작했습니다.');
}

async function restoreBackup(event) {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  try {
    if (file.size > 5_000_000) throw new Error('large file');
    const incoming = decodeBackup((await file.text()).replace(/^\uFEFF/, ''));
    save((progress) => mergeProgress(progress, incoming));
    if (state.mode === 'due') startMode('due');
    else renderTraining();
    showInline('backup-status', state.storageError
      ? '기록을 열었습니다. 브라우저 저장이 제한되어 현재 탭에서만 유지됩니다.'
      : '백업을 가져왔습니다.');
  } catch {
    showInline('backup-status', '백업을 읽지 못했습니다. 이 앱에서 내보낸 5MB 이하의 JSON 파일을 선택해 주세요.', true);
  }
}

function setTheme(preference) {
  const theme = preference === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = theme;
  const toggle = byId('theme');
  toggle.setAttribute('aria-pressed', String(theme === 'dark'));
  toggle.title = theme === 'dark' ? '라이트 모드로 전환' : '다크 모드로 전환';
  const label = toggle.querySelector('.theme-label');
  if (label) label.textContent = theme === 'dark' ? '라이트 모드' : '다크 모드';
  const icon = byId('theme-icon');
  if (icon) icon.setAttribute('href', theme === 'dark' ? '#icon-sun' : '#icon-theme');
}

function initControls() {
  refreshPersistence();
  try {
    setTheme(localStorage.getItem('chess-blunder-trainer.theme') || 'dark');
    const stored = localStorage.getItem('chess-blunder-trainer.username');
    if (stored) byId('chess-username').value = stored;
  } catch { /* keep page defaults */ }
  for (const button of document.querySelectorAll('[data-page]')) button.addEventListener('click', () => setPage(button.dataset.page));
  for (const button of document.querySelectorAll('[data-mode]')) button.addEventListener('click', () => startMode(button.dataset.mode));
  for (const id of ['phase', 'motif', 'opening', 'severity']) listened(id, 'change', () => startMode('focus'));
  for (const [id, handler] of Object.entries({ hint, retry: resetBoard, reveal, next: nextPuzzle, flip })) listened(id, 'click', handler);
  listened('open-account', 'click', openAccountDialog);
  listened('dataset-source', 'click', openAccountDialog);
  listened('account-close', 'click', () => byId('account-dialog')?.close());
  listened('account-analyze-form', 'submit', submitAccountAnalyze);
  listened('analyze-stop', 'click', () => state.syncAbort?.abort());
  listened('sync-games', 'click', syncGames);
  listened('theme', 'click', () => {
    setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
    try { localStorage.setItem('chess-blunder-trainer.theme', document.documentElement.dataset.theme); } catch { /* theme applies to this tab */ }
  });
  listened('promotion-dialog', 'close', () => {
    const request = state.promotion;
    state.promotion = null;
    const choice = request?.choices.find((move) => move.promotion === byId('promotion-dialog').returnValue);
    if (choice) submit(choice);
    request?.previousFocus?.focus();
  });
  listened('library-prev', 'click', () => { state.libraryPage -= 1; renderLibrary(); });
  listened('library-next', 'click', () => { state.libraryPage += 1; renderLibrary(); });
  listened('preview-form', 'submit', preview);
  listened('export', 'click', getBackup);
  listened('import', 'click', () => byId('backup-file').click());
  listened('backup-file', 'change', restoreBackup);
  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY) return;
    refreshPersistence();
    if (state.page === 'analytics') renderAnalytics();
    else renderTraining();
  });
  document.addEventListener('keydown', (event) => {
    if (state.page !== 'training' || !state.current || event.ctrlKey || event.altKey || event.metaKey || event.repeat ||
        byId('promotion-dialog').open || byId('account-dialog')?.open ||
        event.target.closest?.('input, select, textarea, [contenteditable]')) return;
    const hotkey = { h: hint, r: resetBoard, s: reveal, n: nextPuzzle, f: flip }[event.key.toLowerCase()];
    if (hotkey) {
      event.preventDefault();
      hotkey();
    }
  });
}

function populateSelect(id, entries) {
  const select = byId(id);
  const first = select.firstElementChild;
  select.replaceChildren(...(first ? [first] : []));
  for (const [value, label] of entries) {
    const option = node('option', label);
    option.value = value;
    select.append(option);
  }
}

function applyDataset(puzzles, stats) {
  if (!Array.isArray(puzzles) || stats?.schemaVersion !== 1) throw new Error('Dataset format is invalid');
  state.puzzles = puzzles;
  state.stats = stats;
  state.error = null;
  state.ready = true;
  populateSelect('phase', Object.entries(PHASES));
  populateSelect('motif', Object.entries(MOTIFS));
  const openings = [...new Set(puzzles.map((puzzle) => puzzle.openingName))].sort();
  populateSelect('opening', openings.map((name) => [name, openingLabel(name)]));
  byId('dataset-source').hidden = false;
  setText('dataset-source', stats.source === 'demo' ? '실전 데모 · ' + puzzles.length + '개' :
    stats.username
      ? stats.username + (stats.gamesProcessed ? ' · ' + stats.gamesProcessed + '판' : '') + ' · ' + puzzles.length + '개'
      : 'PGN · ' + puzzles.length + '개');
  startMode(state.mode || 'due');
  if (state.page === 'analytics') renderAnalytics();
}

function setSyncStatus(message, tone = '') {
  const box = byId('sync-status');
  if (!box) return;
  box.hidden = !message;
  box.dataset.tone = tone;
  box.textContent = message;
}

function getNativeSyncUrl() {
  if (typeof globalThis !== 'undefined' && globalThis.__LOCAL_SYNC_URL__) return globalThis.__LOCAL_SYNC_URL__;
  if (typeof location !== 'undefined' && location.protocol === 'file:') return 'http://127.0.0.1:8770/api/sync';
  return null;
}

function describeEngineMode() {
  if (typeof globalThis !== 'undefined' && globalThis.__LOCAL_SYNC_URL__) {
    return '⚡ 로컬 네이티브 Stockfish 19 (12병렬 고속 모드)';
  }
  if (canRunBrowserWasm()) {
    return '🌐 브라우저 내장 Stockfish 19 WASM (서버 없이 자동 분석)';
  }
  return '⚡ 로컬 서버(127.0.0.1:8770) 자동 연동 모드';
}

function defaultUsername() {
  return (state.defaultDataset?.stats?.username || '').toLowerCase();
}

async function renderSavedProfiles() {
  const list = byId('saved-profiles');
  if (!list) return;
  const saved = await listProfiles();
  const active = (state.stats.username || '').toLowerCase();
  const defUser = defaultUsername();
  const rows = [];
  if (state.defaultDataset) {
    rows.push({
      username: defUser || '__demo__',
      label: defUser || '실전 데모',
      gamesProcessed: state.defaultDataset.stats?.gamesProcessed ?? 0,
      puzzleCount: state.defaultDataset.puzzles.length,
      isDefault: true,
    });
  }
  for (const item of saved) {
    if (item.username === defUser) {
      rows[0] = { ...item, label: item.username, isDefault: true };
    } else {
      rows.push({ ...item, label: item.username, isDefault: false });
    }
  }
  list.replaceChildren(...rows.map((profile) => {
    const li = node('li');
    const isCurrent = profile.username === '__demo__' ? !active : profile.username === active;
    const pick = action(undefined, async () => {
      if (profile.username === '__demo__') {
        setActiveProfileName('');
        applyDataset(state.defaultDataset.puzzles, state.defaultDataset.stats);
        setSyncStatus('실전 데모로 전환됨', 'good');
      } else {
        const stored = await loadProfile(profile.username);
        if (stored) {
          setActiveProfileName(profile.username);
          applyDataset(stored.puzzles, stored.stats);
        } else if (profile.isDefault && state.defaultDataset) {
          setActiveProfileName('');
          applyDataset(state.defaultDataset.puzzles, state.defaultDataset.stats);
        }
        try { localStorage.setItem('chess-blunder-trainer.username', profile.username); } catch {}
        byId('chess-username').value = profile.username;
        setSyncStatus(`${profile.username} 계정으로 전환됨`, 'good');
      }
      byId('account-dialog')?.close();
    });
    pick.className = 'profile-pick';
    if (isCurrent) pick.setAttribute('aria-current', 'true');
    pick.append(
      node('strong', profile.label),
      node('span', `${profile.gamesProcessed}판 · ${profile.puzzleCount}개`)
    );
    li.append(pick);
    if (!profile.isDefault) {
      const del = action('삭제', async () => {
        await deleteProfile(profile.username);
        if ((state.stats.username || '').toLowerCase() === profile.username && state.defaultDataset) {
          setActiveProfileName('');
          applyDataset(state.defaultDataset.puzzles, state.defaultDataset.stats);
        }
        await renderSavedProfiles();
      });
      del.className = 'profile-del';
      li.append(del);
    }
    return li;
  }));
}

async function openAccountDialog() {
  const dialog = byId('account-dialog');
  if (!dialog) return;
  setText('engine-mode-badge', describeEngineMode());
  const input = byId('analyze-username');
  if (input && !state.syncing) input.value = activeUsername();
  const depthSelect = byId('analyze-depth');
  if (depthSelect && !state.syncing) {
    depthSelect.value = (typeof globalThis !== 'undefined' && globalThis.__LOCAL_SYNC_URL__) ? '15' : '12';
  }
  const err = byId('analyze-error');
  if (err && !state.syncing) { err.hidden = true; err.textContent = ''; }
  await renderSavedProfiles();
  if (!dialog.open) dialog.showModal();
}

function setModalProgress({ visible, percent, text, error = '' }) {
  const wrap = byId('analyze-progress-wrap');
  const bar = byId('analyze-progress-bar');
  const label = byId('analyze-progress-text');
  const errBox = byId('analyze-error');
  if (wrap) wrap.hidden = !visible;
  if (bar && typeof percent === 'number') bar.style.width = Math.max(0, Math.min(100, percent)) + '%';
  if (label && text !== undefined) label.textContent = text;
  if (errBox) {
    errBox.hidden = !error;
    errBox.dataset.error = String(Boolean(error));
    errBox.textContent = error;
  }
}

async function runHybridAnalysis({ username, limit = 0, depth = 12, fromDialog = false }) {
  const player = username.trim().toLowerCase();
  if (!/^[\w-]{3,25}$/.test(player)) {
    const msg = '영문, 숫자, 밑줄, 하이픈으로 된 Chess.com 아이디(3~25자)를 입력해 주세요.';
    if (fromDialog) setModalProgress({ visible: false, error: msg });
    else setSyncStatus(msg, 'bad');
    return;
  }
  if (state.syncing) return;

  const syncBtn = byId('sync-games');
  const submitBtn = byId('analyze-submit');
  const stopBtn = byId('analyze-stop');
  state.syncing = true;
  state.syncAbort = new AbortController();
  if (syncBtn) { syncBtn.disabled = true; syncBtn.classList.add('is-syncing'); }
  if (submitBtn) submitBtn.disabled = true;
  if (stopBtn) stopBtn.hidden = true;
  setSyncStatus(`${player} 분석 중…`);
  if (fromDialog) setModalProgress({ visible: true, percent: 8, text: `${player} 기보 조회 중…`, error: '' });

  const finishSuccess = async ({ puzzles, stats, newGames, engine, aborted = false }) => {
    await saveProfile({ username: player, puzzles, stats, engine });
    setActiveProfileName(player);
    try { localStorage.setItem('chess-blunder-trainer.username', player); } catch {}
    byId('chess-username').value = player;
    applyDataset(puzzles, stats);
    const summary = aborted
      ? `중지됨 · ${stats.gamesProcessed}판 · ${puzzles.length}개 저장`
      : newGames > 0
        ? `+${newGames}판 분석 완료 · 총 ${puzzles.length}개`
        : `최신 상태 · ${stats.gamesProcessed}판 · ${puzzles.length}개`;
    setSyncStatus(summary, 'good');
    if (fromDialog) {
      setModalProgress({ visible: true, percent: 100, text: summary, error: '' });
      await renderSavedProfiles();
    }
  };

  try {
    const nativeUrl = getNativeSyncUrl();
    if (nativeUrl) {
      try {
        if (fromDialog) setModalProgress({ visible: true, percent: 25, text: `로컬 12병렬 Stockfish로 ${player} 분석 중…` });
        const response = await fetch(nativeUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ username: player, limit, depth }),
          signal: AbortSignal.timeout(300_000),
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok || !payload.ok) throw new Error(payload?.error || '로컬 동기화에 실패했습니다.');
        await finishSuccess({
          puzzles: payload.puzzles,
          stats: payload.stats,
          newGames: payload.newGames,
          engine: 'native',
        });
        return;
      } catch (nativeErr) {
        const offline = ['TypeError', 'AbortError', 'TimeoutError'].includes(nativeErr?.name);
        if (!offline || !canRunBrowserWasm()) {
          if (!canRunBrowserWasm()) {
            throw new Error(offline
              ? '로컬 서버가 꺼져 있습니다. 체스_복기_실행.bat으로 열거나 웹(GitHub Pages) 주소에서 실행해 주세요.'
              : (nativeErr?.message || '동기화에 실패했습니다.'));
          }
          throw nativeErr;
        }
      }
    }

    if (!canRunBrowserWasm()) {
      throw new Error('브라우저 보안상 file://에서는 웹 Stockfish를 실행할 수 없습니다. 체스_복기_실행.bat으로 열거나 웹 주소에서 실행해 주세요.');
    }

    if (stopBtn) stopBtn.hidden = false;
    const cached = await loadProfile(player);
    const seed = cached || (player === defaultUsername() ? state.defaultDataset : null);
    let streamedFirst = false;

    const result = await analyzeUserInBrowser({
      username: player,
      limit,
      depth,
      existingPuzzles: seed?.puzzles || [],
      existingProcessed: seed?.stats?.processedGames || [],
      signal: state.syncAbort.signal,
      onProgress: ({ done, total, message }) => {
        const pct = total > 0 ? Math.max(10, Math.round((done / total) * 100)) : 12;
        setSyncStatus(message);
        if (fromDialog) setModalProgress({ visible: true, percent: pct, text: message });
      },
      onGameDone: async ({ puzzles, stats }) => {
        await saveProfile({ username: player, puzzles, stats, engine: 'wasm' });
        if (!streamedFirst && puzzles.length > 0) {
          streamedFirst = true;
          setActiveProfileName(player);
          applyDataset(puzzles, stats);
        }
      },
    });
    await finishSuccess({ ...result, engine: 'wasm' });
  } catch (error) {
    const msg = error?.message || '분석에 실패했습니다.';
    setSyncStatus(msg, 'bad');
    if (fromDialog) setModalProgress({ visible: false, error: msg });
  } finally {
    state.syncing = false;
    state.syncAbort = null;
    if (syncBtn) { syncBtn.disabled = false; syncBtn.classList.remove('is-syncing'); }
    if (submitBtn) submitBtn.disabled = false;
    if (stopBtn) stopBtn.hidden = true;
  }
}

async function submitAccountAnalyze(event) {
  event.preventDefault();
  const username = byId('analyze-username').value.trim();
  const limit = Number(byId('analyze-limit').value) || 0;
  const depth = Number(byId('analyze-depth').value) || 12;
  await runHybridAnalysis({ username, limit, depth, fromDialog: true });
}

async function syncGames() {
  const user = activeUsername();
  if (!user) {
    await openAccountDialog();
    byId('analyze-username')?.focus();
    return;
  }
  const isNative = Boolean(getNativeSyncUrl());
  await runHybridAnalysis({
    username: user,
    limit: isNative ? 0 : 20,
    depth: isNative ? 15 : 12,
    fromDialog: false,
  });
}

async function loadDataset() {
  let puzzles;
  let stats;
  const inline = typeof globalThis !== 'undefined' ? globalThis.__INLINE_DATASET__ : null;
  if (typeof location !== 'undefined' && location.protocol === 'file:' && inline) {
    ({ puzzles, stats } = inline);
  } else {
    try {
      const responses = await Promise.all([fetch('./data/puzzles.json'), fetch('./data/stats.json')]);
      if (responses.some((response) => !response.ok)) throw new Error('Dataset unavailable');
      [puzzles, stats] = await Promise.all(responses.map((response) => response.json()));
    } catch (error) {
      if (!inline) throw error;
      ({ puzzles, stats } = inline);
    }
  }
  state.defaultDataset = { puzzles, stats };
  const savedName = getActiveProfileName();
  if (savedName) {
    const stored = await loadProfile(savedName);
    if (stored?.puzzles && stored?.stats?.schemaVersion === 1) {
      byId('chess-username').value = stored.username;
      applyDataset(stored.puzzles, stored.stats);
      return;
    }
  }
  applyDataset(puzzles, stats);
}

initControls();
loadDataset().catch((error) => {
  state.error = error;
  state.current = null;
  state.ready = false;
  renderTraining();
  if (state.page === 'analytics') renderAnalytics();
});
