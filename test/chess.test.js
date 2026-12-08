import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess, START_FEN } from '../src/chess.js';

// perft : nombre de positions atteintes, comparé aux valeurs de référence.
function perft(game, depth) {
  const moves = game.moves();
  if (depth === 1) return moves.length;
  let nodes = 0;
  for (const m of moves) {
    game.move(m);
    nodes += perft(game, depth - 1);
    game.undo();
  }
  return nodes;
}

const CASES = [
  ['départ', START_FEN, [20, 400, 8902, 197281]],
  ['kiwipete', 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', [48, 2039, 97862]],
  ['finale', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', [14, 191, 2812, 43238]],
  ['promotions', 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', [6, 264, 9467]],
  ['position 5', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', [44, 1486, 62379]],
];

for (const [name, fen, expected] of CASES) {
  test(`perft ${name}`, () => {
    const game = new Chess(fen);
    expected.forEach((nodes, i) => assert.equal(perft(game, i + 1), nodes, `profondeur ${i + 1}`));
    assert.equal(game.fen(), fen);
  });
}

test('mat du berger détecté', () => {
  const game = new Chess();
  for (const m of ['e2e4', 'e7e5', 'f1c4', 'b8c6', 'd1h5', 'g8f6', 'h5f7']) {
    assert.ok(game.move({ from: m.slice(0, 2), to: m.slice(2) }), m);
  }
  assert.equal(game.status(), 'checkmate');
});

test('triple répétition', () => {
  const game = new Chess();
  for (const m of ['g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3', 'g8f6', 'f3g1', 'f6g8']) {
    game.move({ from: m.slice(0, 2), to: m.slice(2) });
  }
  assert.equal(game.status(), 'repetition');
});
