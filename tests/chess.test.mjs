import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { Chess } from '../docs/vendor/chess.mjs';
import { moveUci, verifyPuzzle } from './check-dataset.mjs';

const asJson = (path) => JSON.parse(fs.readFileSync(new URL(path, import.meta.url), 'utf8'));
const puzzles = asJson('../docs/data/puzzles.json');
const stats = asJson('../docs/data/stats.json');

test('dataset IDs are unique and count agrees with metadata', () => {
  assert.equal(stats.puzzleCount, puzzles.length);
  assert.equal(new Set(puzzles.map(({ id }) => id)).size, puzzles.length);
  if (stats.source === 'demo') {
    assert.equal(puzzles.length, 12);
    assert.deepEqual(new Set(puzzles.map((puzzle) => puzzle.playerColor)), new Set(['w', 'b']));
    for (const name of ['Italian', 'Sicilian', "Queen's Gambit", 'French', 'Caro-Kann', 'London']) {
      assert.ok(puzzles.some((puzzle) => puzzle.openingName.includes(name)));
    }
    assert.ok(puzzles.filter((puzzle) => puzzle.phase === 'endgame').length >= 2);
  }
});

for (const puzzle of puzzles) {
  test('puzzle ' + puzzle.id + ' (' + puzzle.openingName + ') has legal SAN/UCI and both continuations', () => {
    verifyPuzzle(puzzle);
  });
}

test('castling moves the king and rook on either side', () => {
  const fen = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
  const short = new Chess(fen);
  const long = new Chess(fen);
  assert.equal(moveUci(short, 'e1g1').san, 'O-O');
  assert.equal(short.get('f1').type, 'r');
  assert.equal(moveUci(long, 'e1c1').san, 'O-O-O');
  assert.equal(long.get('d1').type, 'r');
});

test('castling through check is illegal', () => {
  const checked = new Chess('4kr2/8/8/8/8/8/8/4K2R w K - 0 1');
  assert.throws(() => moveUci(checked, 'e1g1'));
});

test('en passant captures from the adjacent square and expires immediately', () => {
  const fen = '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2';
  const board = new Chess(fen);
  assert.equal(moveUci(board, 'e5d6').isEnPassant(), true);
  assert.equal(board.get('d5'), undefined);
  const expired = new Chess(fen);
  moveUci(expired, 'e1f1');
  moveUci(expired, 'e8f8');
  assert.throws(() => moveUci(expired, 'e5d6'));
});

test('promotion provides exactly four legal choices and allows underpromotion', () => {
  const board = new Chess('7k/P7/8/8/8/8/8/7K w - - 0 1');
  assert.deepEqual(board.moves({ square: 'a7', verbose: true }).map((move) => move.promotion).sort(), ['b', 'n', 'q', 'r']);
  assert.match(moveUci(board, 'a7a8n').san, /=N/);
  assert.equal(board.get('a8').type, 'n');
});

test('pinned pieces cannot expose their king', () => {
  const board = new Chess('4r2k/8/8/8/8/8/4R3/4K3 w - - 0 1');
  assert.throws(() => moveUci(board, 'e2d2'));
  assert.equal(moveUci(board, 'e2e8').san, 'Rxe8+');
});

test('check and checkmate are recognized', () => {
  const board = new Chess();
  for (const uci of ['f2f3', 'e7e5', 'g2g4', 'd8h4']) moveUci(board, uci);
  assert.equal(board.isCheck(), true);
  assert.equal(board.isCheckmate(), true);
  assert.equal(board.moves().length, 0);
});
