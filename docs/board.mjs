export const PIECE_NAMES = { p: '폰', n: '나이트', b: '비숍', r: '룩', q: '퀸', k: '킹' };
const FILES = 'abcdefgh';
const SIZE = 100;
const BOARD_SIZE = SIZE * 8;
// Chess.com Neo-inspired modern flat-sculpted vector pieces (100x100 square coords)
const neoShapes = {
  p: [
    '<path class="piece-body" d="M50 22a11.5 11.5 0 1 1 0 23 11.5 11.5 0 0 1 0-23z"/>',
    '<path class="piece-shade" d="M52 22.4a11.2 11.2 0 0 1 0 22.2c4.4-1.5 6.8-5.7 6.8-11.1s-2.4-9.6-6.8-11.1z"/>',
    '<path class="piece-outline" d="M50 22a11.5 11.5 0 1 1 0 23 11.5 11.5 0 0 1 0-23z"/>',
    '<path class="piece-body" d="M36 45.5c0-2.5 2.4-4 6.5-4h15c4.1 0 6.5 1.5 6.5 4 0 2.3-2 3.7-5 4 1.6 10.2 5.4 17.5 12 22.5H29c6.6-5 10.4-12.3 12-22.5-3-.3-5-1.7-5-4z"/>',
    '<path class="piece-shade" d="M52 42.5h5.5c3.5 0 5.4 1.2 5.4 3 0 1.7-1.6 2.8-4.7 3.1 1.6 10.2 5.3 17.6 11.6 22.4H56.5c-2.6-6.5-4.1-14.8-4.5-28.5z"/>',
    '<path class="piece-outline" d="M36 45.5c0-2.5 2.4-4 6.5-4h15c4.1 0 6.5 1.5 6.5 4 0 2.3-2 3.7-5 4 1.6 10.2 5.4 17.5 12 22.5H29c6.6-5 10.4-12.3 12-22.5-3-.3-5-1.7-5-4z"/>',
    '<rect class="piece-body" x="23" y="72" width="54" height="14" rx="5.5"/>',
    '<path class="piece-shade" d="M54 73h17.5c2.6 0 4.5 1.9 4.5 4.5v3c0 2.6-1.9 4.5-4.5 4.5H54z"/>',
    '<rect class="piece-outline" x="23" y="72" width="54" height="14" rx="5.5"/>',
    '<path class="piece-hi" d="M43 29.5a7.5 7.5 0 0 1 4.2-4.4"/>',
  ].join(''),

  r: [
    '<path class="piece-body" d="M25 18h11v8h9v-8h10v8h9v-8h11v17l-7.5 6.5v29.5h-35V41.5L25 35z"/>',
    '<path class="piece-shade" d="M64 19h10v15.4l-7.5 6.5V70H54.5V41.5L60 35V27h4z"/>',
    '<path class="piece-outline" d="M25 18h11v8h9v-8h10v8h9v-8h11v17l-7.5 6.5v29.5h-35V41.5L25 35z"/>',
    '<path class="piece-detail" d="M28 35.5h44M33.5 42h33"/>',
    '<path class="piece-body" d="M23 71h54l4 6.5V86H19v-8.5z"/>',
    '<path class="piece-shade" d="M55 72h21.5l3.5 5.7V85H55z"/>',
    '<path class="piece-outline" d="M23 71h54l4 6.5V86H19v-8.5z"/>',
    '<path class="piece-detail" d="M21 78.5h58"/>',
  ].join(''),

  n: [
    '<path class="piece-body" d="M25 72c1.5-11 7.2-19 16.5-25.5 2-1.4 3.4-3.3 4.2-5.4l-9.2 4.6c-4.2 2-8.7 1.2-11.5-1.8-2.3-2.5-2.6-6.2-.7-9.2l9.8-13.7c3-4.2 7.5-7 12.6-7.7l4.2-5.3 4.5 6.4c4.5.7 8.8 2.6 12.2 5.8 7.5 7 10.6 18.2 9.4 33.8l-1.5 18z"/>',
    '<path class="piece-shade" d="M53.5 15.2c5.4 1.1 10.3 3.7 13.7 7.2 6.8 6.9 9.5 17.5 8.5 31.8l-1.4 16.8H56.5c2.2-12.5 3.6-25.4 1.6-36.5-1.2-6.8-3.5-12.2-7-16.5z"/>',
    '<path class="piece-outline" d="M25 72c1.5-11 7.2-19 16.5-25.5 2-1.4 3.4-3.3 4.2-5.4l-9.2 4.6c-4.2 2-8.7 1.2-11.5-1.8-2.3-2.5-2.6-6.2-.7-9.2l9.8-13.7c3-4.2 7.5-7 12.6-7.7l4.2-5.3 4.5 6.4c4.5.7 8.8 2.6 12.2 5.8 7.5 7 10.6 18.2 9.4 33.8l-1.5 18z"/>',
    '<path class="piece-detail" d="M45.5 41c4.5-2.6 7.4-6.2 8.2-10.2M26.5 38.5l4-1"/>',
    '<circle class="piece-cut" cx="41.5" cy="26.2" r="2.7"/>',
    '<circle class="piece-cut" cx="27.2" cy="36.2" r="1.5"/>',
    '<path class="piece-hi" d="M56 20.5c7.2 5 11.4 14.2 11.2 27"/>',
    '<rect class="piece-body" x="19" y="72" width="62" height="14" rx="5.5"/>',
    '<path class="piece-shade" d="M54 73h21.5c2.6 0 4.5 1.9 4.5 4.5v3c0 2.6-1.9 4.5-4.5 4.5H54z"/>',
    '<rect class="piece-outline" x="19" y="72" width="62" height="14" rx="5.5"/>',
  ].join(''),

  b: [
    '<circle class="piece-body" cx="50" cy="14.5" r="5.2"/>',
    '<path class="piece-body" d="M50 20.5c-11.5 8.8-18.5 18-18.5 28.2 0 7.6 4.4 13.3 10.2 15.8L35 72h30l-6.7-7.5c5.8-2.5 10.2-8.2 10.2-15.8 0-10.2-7-19.4-18.5-28.2z"/>',
    '<path class="piece-shade" d="M51 21.8c10.3 8.5 16.5 17.2 16.5 26.9 0 7.3-4.1 12.6-10 15.1l5.7 7.2H52.5c2.2-14.5 2.4-30.5-1.5-49.2z"/>',
    '<path class="piece-outline" d="M50 20.5c-11.5 8.8-18.5 18-18.5 28.2 0 7.6 4.4 13.3 10.2 15.8L35 72h30l-6.7-7.5c5.8-2.5 10.2-8.2 10.2-15.8 0-10.2-7-19.4-18.5-28.2z"/>',
    '<path class="piece-cut" d="M58.4 30.8 46.2 43a1.9 1.9 0 0 0 2.7 2.7l12.2-12.2z"/>',
    '<path class="piece-detail" d="M39.5 64.5h21"/>',
    '<path class="piece-body" d="M21 76.5c0-3 3.2-5 8-5h42c4.8 0 8 2 8 5v4.5c0 3-2.5 5-6 5H27c-3.5 0-6-2-6-5z"/>',
    '<path class="piece-shade" d="M54 72.5h17c4 0 7 1.7 7 4.2v4c0 2.5-2 4.3-5.2 4.3H54z"/>',
    '<path class="piece-outline" d="M21 76.5c0-3 3.2-5 8-5h42c4.8 0 8 2 8 5v4.5c0 3-2.5 5-6 5H27c-3.5 0-6-2-6-5z"/>',
    '<path class="piece-hi" d="M38.5 43c.8-6.2 4.2-12 9.5-17"/>',
  ].join(''),

  q: [
    '<path class="piece-body" d="M25.5 72 16 32.5 30.5 49 34 23.5 43.5 46.5 50 20.5 56.5 46.5 66 23.5 69.5 49 84 32.5 74.5 72z"/>',
    '<path class="piece-shade" d="M50 22.8 56.2 47.4 65.8 25.4 69.2 50 82.6 34.4 73.6 71H53.5z"/>',
    '<path class="piece-outline" d="M25.5 72 16 32.5 30.5 49 34 23.5 43.5 46.5 50 20.5 56.5 46.5 66 23.5 69.5 49 84 32.5 74.5 72z"/>',
    '<circle class="piece-body" cx="15" cy="29" r="4.6"/>',
    '<circle class="piece-body" cx="33.5" cy="20" r="4.8"/>',
    '<circle class="piece-body" cx="50" cy="17" r="5"/>',
    '<circle class="piece-body" cx="66.5" cy="20" r="4.8"/>',
    '<circle class="piece-body" cx="85" cy="29" r="4.6"/>',
    '<path class="piece-detail" d="M28 63.5c14-3 30-3 44 0"/>',
    '<rect class="piece-body" x="21" y="72" width="58" height="14" rx="5.5"/>',
    '<path class="piece-shade" d="M54 73h19.5c2.6 0 4.5 1.9 4.5 4.5v3c0 2.6-1.9 4.5-4.5 4.5H54z"/>',
    '<rect class="piece-outline" x="21" y="72" width="58" height="14" rx="5.5"/>',
  ].join(''),

  k: [
    '<path class="piece-body" d="M45.8 9h8.4v6.2h6.8v7.6h-6.8v8.5h-8.4v-8.5H39v-7.6h6.8z"/>',
    '<path class="piece-body" d="M27.5 72C22 61.5 18 52.8 18 45c0-11 8.4-18.8 18.8-18.8 6.4 0 10.8 2.8 13.2 7.2 2.4-4.4 6.8-7.2 13.2-7.2C73.6 26.2 82 34 82 45c0 7.8-4 16.5-9.5 27z"/>',
    '<path class="piece-shade" d="M51 34.4c2.4-4.4 6.6-7.2 12.2-7.2 9.8 0 17.8 7.3 17.8 17.8 0 7.6-3.9 15.8-9.2 26H54.5c2.2-10.5 2.4-23.4-3.5-36.6z"/>',
    '<path class="piece-outline" d="M27.5 72C22 61.5 18 52.8 18 45c0-11 8.4-18.8 18.8-18.8 6.4 0 10.8 2.8 13.2 7.2 2.4-4.4 6.8-7.2 13.2-7.2C73.6 26.2 82 34 82 45c0 7.8-4 16.5-9.5 27z"/>',
    '<path class="piece-detail" d="M50 33.5v29M28 62.5c14-3.2 30-3.2 44 0"/>',
    '<path class="piece-hi" d="M24.5 45c0-7.2 5-12.5 12-13"/>',
    '<rect class="piece-body" x="21" y="72" width="58" height="14" rx="5.5"/>',
    '<path class="piece-shade" d="M54 73h19.5c2.6 0 4.5 1.9 4.5 4.5v3c0 2.6-1.9 4.5-4.5 4.5H54z"/>',
    '<rect class="piece-outline" x="21" y="72" width="58" height="14" rx="5.5"/>',
  ].join(''),
};

function tile(x, y) {
  return { x: x * SIZE, y: y * SIZE };
}

function visualSquare(row, col, flipped) {
  return FILES[flipped ? 7 - col : col] + (flipped ? row + 1 : 8 - row);
}

function vectorPiece(piece, x, y) {
  return '<g class="chess-piece ' + (piece.color === 'w' ? 'white' : 'black') +
    '" transform="translate(' + x + ' ' + y + ')">' +
    neoShapes[piece.type] + '</g>';
}

function rect(x, y, name, inset = 0) {
  return '<rect x="' + (x + inset) + '" y="' + (y + inset) + '" width="' + (SIZE - 2 * inset) +
    '" height="' + (SIZE - 2 * inset) + '" class="' + name + '"/>';
}

function arrow(from, to, role) {
  const x1 = from.x + SIZE / 2;
  const y1 = from.y + SIZE / 2;
  const x2 = to.x + SIZE / 2;
  const y2 = to.y + SIZE / 2;
  const length = Math.hypot(x2 - x1, y2 - y1);
  const dx = (x2 - x1) / length;
  const dy = (y2 - y1) / length;
  const px = -dy;
  const py = dx;
  const start = 16;
  const tipInset = 10;
  const headLen = Math.min(34, length * 0.42);
  const shaftHalf = 8.5;
  const headHalf = 21;
  const sx = x1 + dx * start;
  const sy = y1 + dy * start;
  const tx = x2 - dx * tipInset;
  const ty = y2 - dy * tipInset;
  const bx = tx - dx * headLen;
  const by = ty - dy * headLen;
  const pts = [
    [sx + px * shaftHalf, sy + py * shaftHalf],
    [bx + px * shaftHalf, by + py * shaftHalf],
    [bx + px * headHalf, by + py * headHalf],
    [tx, ty],
    [bx - px * headHalf, by - py * headHalf],
    [bx - px * shaftHalf, by - py * shaftHalf],
    [sx - px * shaftHalf, sy - py * shaftHalf],
  ].map(([x, y]) => x.toFixed(1) + ' ' + y.toFixed(1));
  return '<path class="arrow arrow-' + role + '" d="M' + pts.join(' L') + ' Z"/>';
}

export class Board {
  constructor(element, { choose, dragMove }) {
    this.element = element;
    this.choose = choose;
    this.dragMove = dragMove;
    this.layers = Object.fromEntries(['squares', 'pieces', 'overlays', 'drag']
      .map((key) => [key, element.querySelector('#board-' + key)]));
    const grid = element.querySelector('#board-buttons');
    this.buttons = Array.from({ length: 64 }, (_, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'square';
      button.tabIndex = index === 0 ? 0 : -1;
      grid.append(button);
      return button;
    });
    this.cursor = 0;
    this.positions = new Map();
    this.swallowClick = false;
    grid.addEventListener('focusin', (event) => {
      const index = this.buttons.indexOf(event.target);
      if (index >= 0) this.setCursor(index);
    });
    grid.addEventListener('click', (event) => {
      const button = event.target.closest('button');
      if (!button) return;
      if (this.swallowClick && event.detail > 0) {
        this.swallowClick = false;
        return;
      }
      this.choose(button.dataset.square);
    });
    grid.addEventListener('keydown', (event) => {
      const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -8, ArrowDown: 8 }[event.key];
      if (delta === undefined || this.buttons.indexOf(event.target) < 0) return;
      event.preventDefault();
      const next = this.cursor + delta;
      if (next < 0 || next > 63 || (delta === 1 && next % 8 === 0) || (delta === -1 && this.cursor % 8 === 0)) return;
      this.setCursor(next);
      this.buttons[next].focus();
    });
    element.addEventListener('pointerdown', (event) => this.startPointer(event));
    document.addEventListener('pointermove', (event) => this.movePointer(event));
    document.addEventListener('pointerup', (event) => this.endPointer(event, true));
    document.addEventListener('pointercancel', (event) => this.endPointer(event, false));
    element.addEventListener('lostpointercapture', (event) => {
      if (event.target === element) this.endPointer(event, false);
    });
  }

  setCursor(index) {
    this.buttons[this.cursor].tabIndex = -1;
    this.cursor = index;
    this.buttons[index].tabIndex = 0;
  }

  draw(state) {
    this.state = state;
    const { chess, flipped, selected, legal, lastMove, hint, arrows, interactive } = state;
    const squares = [], pieces = [], overlays = [];
    for (const [index, button] of this.buttons.entries()) {
      const row = Math.floor(index / 8);
      const col = index % 8;
      const square = visualSquare(row, col, flipped);
      const { x, y } = tile(col, row);
      this.positions.set(square, { x, y });
      const dark = (row + col) % 2 ? 'dark' : 'light';
      squares.push(rect(x, y, 'square-' + dark));
      const piece = chess.get(square);
      const checked = piece?.type === 'k' && piece.color === chess.turn() && chess.isCheck();
      if (lastMove?.includes(square)) squares.push(rect(x, y, 'board-last board-last-' + dark));
      if (checked) squares.push(rect(x, y, 'board-check', 3));
      if (square === selected) squares.push(rect(x, y, 'board-selection board-selection-' + dark));
      if (hint === square) overlays.push(rect(x, y, 'board-hint', 6));
      if (piece && !(this.pointer?.active && this.pointer.square === square)) pieces.push(vectorPiece(piece, x, y));
      if (legal.has(square)) {
        const appearance = piece ? 'r="42" class="legal-capture"' : 'r="16" class="legal-dot"';
        overlays.push('<circle cx="' + (x + 50) + '" cy="' + (y + 50) + '" ' + appearance + '/>');
      }
      if (col === 0) squares.push('<text x="6" y="24" class="coord coord-on-' + dark +
        '" transform="translate(' + x + ' ' + y + ')">' + square[1] + '</text>');
      if (row === 7) squares.push('<text x="94" y="94" text-anchor="end" class="coord coord-on-' + dark +
        '" transform="translate(' + x + ' ' + y + ')">' + square[0] + '</text>');
      button.dataset.square = square;
      button.dataset.movable = String(Boolean(interactive && piece?.color === chess.turn()));
      button.dataset.legal = String(legal.has(square));
      button.setAttribute('aria-pressed', String(square === selected));
      const name = piece ? (piece.color === 'w' ? '백 ' : '흑 ') + PIECE_NAMES[piece.type] : '빈 칸';
      button.setAttribute('aria-label', [square, name, checked ? '체크' : '', legal.has(square) ? '이동 가능' : '']
        .filter(Boolean).join(' '));
    }
    for (const { uci, role } of arrows) {
      const from = this.positions.get(uci.slice(0, 2));
      const to = this.positions.get(uci.slice(2, 4));
      if (from && to && from !== to) overlays.push(arrow(from, to, role));
    }
    this.layers.squares.innerHTML = squares.join('');
    this.layers.pieces.innerHTML = pieces.join('');
    this.layers.overlays.innerHTML = overlays.join('');
  }

  startPointer(event) {
    if (!event.isPrimary || event.button !== 0 || this.pointer) return;
    this.swallowClick = false;
    const button = event.target.closest('.square');
    if (button?.dataset.movable !== 'true') return;
    this.pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, square: button.dataset.square, active: false };
  }

  movePointer(event) {
    const pointer = this.pointer;
    if (!pointer || pointer.id !== event.pointerId) return;
    if (!pointer.active) {
      if (Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) < 5) return;
      pointer.active = true;
      this.element.setPointerCapture(event.pointerId);
      this.element.classList.add('is-dragging');
      const destinations = this.state.chess.moves({ square: pointer.square, verbose: true }).map((move) => move.to);
      this.draw({ ...this.state, selected: pointer.square, legal: new Set(destinations) });
    }
    const box = this.element.getBoundingClientRect();
    const x = (event.clientX - box.left) * BOARD_SIZE / box.width;
    const y = (event.clientY - box.top) * BOARD_SIZE / box.height;
    const piece = this.state.chess.get(pointer.square);
    this.layers.drag.innerHTML = piece ? vectorPiece(piece, x - SIZE / 2, y - SIZE / 2) : '';
  }

  endPointer(event, commit) {
    const pointer = this.pointer;
    if (!pointer || pointer.id !== event.pointerId) return;
    this.pointer = null;
    if (!pointer.active) return;
    this.layers.drag.replaceChildren();
    this.element.classList.remove('is-dragging');
    this.swallowClick = true;
    const box = this.element.getBoundingClientRect();
    const row = Math.floor((event.clientY - box.top) * 8 / box.height);
    const col = Math.floor((event.clientX - box.left) * 8 / box.width);
    const to = commit && row >= 0 && row < 8 && col >= 0 && col < 8
      ? visualSquare(row, col, this.state.flipped) : null;
    this.dragMove(pointer.square, to);
  }
}
