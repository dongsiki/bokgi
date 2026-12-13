import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { Chess, validateFen } from '../docs/vendor/chess.mjs';
import { PHASES, MOTIFS } from '../docs/data.mjs';

const UCI = /^[a-h][1-8][a-h][1-8][qrbn]?$/;

export function moveUci(board, uci) {
  assert.match(uci, UCI);
  return board.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
}

export function verifyPuzzle(puzzle) {
  assert.match(puzzle.id, /^[a-f0-9]{24}$/);
  assert.equal(validateFen(puzzle.fen).ok, true);
  assert.ok(['w', 'b'].includes(puzzle.playerColor));
  assert.ok(Object.hasOwn(PHASES, puzzle.phase));
  assert.ok(Object.hasOwn(MOTIFS, puzzle.motif));
  assert.ok(Number.isInteger(puzzle.cpLoss) && puzzle.cpLoss > 0);
  assert.equal(puzzle.evalBeforeCp - puzzle.evalAfterCp, puzzle.cpLoss);
  assert.notEqual(puzzle.blunderMoveUci, puzzle.bestMoveUci);
  const played = new Chess(puzzle.fen);
  assert.equal(played.turn(), puzzle.playerColor);
  assert.equal(moveUci(played, puzzle.blunderMoveUci).san, puzzle.blunderMoveSan);
  for (const move of puzzle.refutationLineUci ?? []) moveUci(played, move);
  assert.ok(Array.isArray(puzzle.pvLineUci) && puzzle.pvLineUci.length >= 1 && puzzle.pvLineUci.length <= 5);
  assert.equal(puzzle.pvLineUci[0], puzzle.bestMoveUci);
  const best = new Chess(puzzle.fen);
  assert.equal(moveUci(best, puzzle.bestMoveUci).san, puzzle.bestMoveSan);
  for (const move of puzzle.pvLineUci.slice(1)) moveUci(best, move);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const puzzles = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  assert.ok(Array.isArray(puzzles));
  assert.equal(new Set(puzzles.map(({ id }) => id)).size, puzzles.length);
  for (const puzzle of puzzles) verifyPuzzle(puzzle);
  console.log('Validated ' + puzzles.length + ' puzzle(s), including their playable continuations.');
}
