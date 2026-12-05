import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GRID_SIZE,
  generatePuzzle,
  cloneGrid,
  rotateTile,
  evaluateGrid,
  getNextHint,
  clicksToSolution,
  calculateScore,
  formatShareCard
} from '../src/puzzle-engine.js';

test('deterministic date seeding produces identical puzzles for same UTC date', () => {
  const a = generatePuzzle('2026-12-05');
  const b = generatePuzzle('2026-12-05');
  const c = generatePuzzle('2026-12-06');

  assert.deepEqual(a, b, 'Same date seed must produce bit-for-bit identical puzzle');
  assert.notDeepEqual(a.grid, c.grid, 'Different dates must produce distinct puzzles');
});

test('30 consecutive daily puzzles are 100% solvable by BFS within parMoves', () => {
  for (let day = 1; day <= 30; day++) {
    const dateKey = `2026-12-${String(day).padStart(2, '0')}`;
    const puzzle = generatePuzzle(dateKey, GRID_SIZE);

    assert.equal(puzzle.size, 6);
    assert.equal(puzzle.targetCount, 3);
    assert.ok(puzzle.parMoves >= 4, `Expected parMoves >= 4 on ${dateKey}, got ${puzzle.parMoves}`);

    // Initial state must NOT already be solved
    const initialEval = evaluateGrid(puzzle.grid);
    assert.equal(initialEval.solved, false, `Initial puzzle on ${dateKey} should not start solved`);

    // Solve step-by-step using clockwise rotations via getNextHint
    let grid = cloneGrid(puzzle.grid);
    let clicks = 0;

    while (clicks <= puzzle.parMoves + 2) {
      const ev = evaluateGrid(grid);
      if (ev.solved) break;

      const hint = getNextHint(grid);
      assert.ok(hint, `Expected a valid hint on ${dateKey} while unsolved`);

      const beforeClicks = clicksToSolution(grid[hint.r][hint.c]);
      const res = rotateTile(grid, hint.r, hint.c, 1);
      assert.equal(res.rotated, true);
      grid = res.grid;
      clicks += 1;

      const afterClicks = clicksToSolution(grid[hint.r][hint.c]);
      assert.equal(afterClicks, beforeClicks - 1, 'Clockwise hint rotation must reduce remaining clicks by 1');
    }

    const finalEval = evaluateGrid(grid);
    assert.equal(finalEval.solved, true, `Puzzle ${dateKey} must be 100% solvable by BFS`);
    assert.equal(finalEval.poweredTargets, 3, `All 3 targets must be powered on ${dateKey}`);
    assert.ok(
      clicks <= puzzle.parMoves,
      `Solved ${dateKey} in ${clicks} clicks, which must be <= parMoves (${puzzle.parMoves})`
    );
  }
});

test('signal propagation respects ports, blockers, and win detection', () => {
  const miniGrid = [
    [
      { r: 0, c: 0, type: 'source', fixedPorts: [1], rotation: 0, locked: true },
      { r: 0, c: 1, type: 'straight', rotation: 0, locked: false }, // N-S (disconnected from W)
      { r: 0, c: 2, type: 'target', fixedPorts: [3], rotation: 0, locked: true }
    ],
    [
      { r: 1, c: 0, type: 'blocker', rotation: 0, locked: true },
      { r: 1, c: 1, type: 'blocker', rotation: 0, locked: true },
      { r: 1, c: 2, type: 'blocker', rotation: 0, locked: true }
    ],
    [
      { r: 2, c: 0, type: 'blocker', rotation: 0, locked: true },
      { r: 2, c: 1, type: 'blocker', rotation: 0, locked: true },
      { r: 2, c: 2, type: 'blocker', rotation: 0, locked: true }
    ]
  ];

  const evBefore = evaluateGrid(miniGrid);
  assert.equal(evBefore.solved, false);
  assert.equal(evBefore.powered[0][0], true);
  assert.equal(evBefore.powered[0][1], false);
  assert.equal(evBefore.powered[0][2], false);

  // Rotate center straight tile from N-S (0) to E-W (1)
  const { grid: rotatedGrid, rotated } = rotateTile(miniGrid, 0, 1, 1);
  assert.equal(rotated, true);

  const evAfter = evaluateGrid(rotatedGrid);
  assert.equal(evAfter.solved, true);
  assert.equal(evAfter.poweredTargets, 1);
  assert.equal(evAfter.distance[0][2], 2);

  // Attempting to rotate a locked blocker or source must return rotated: false
  const blocked = rotateTile(rotatedGrid, 0, 0, 1);
  assert.equal(blocked.rotated, false);
});

test('par scoring awards 3 stars for par & zero hints and penalizes hints', () => {
  const perfect = calculateScore({ moves: 8, parMoves: 8, elapsedSeconds: 30, hintsUsed: 0 });
  const twoStar = calculateScore({ moves: 10, parMoves: 8, elapsedSeconds: 45, hintsUsed: 0 });
  const hinted = calculateScore({ moves: 8, parMoves: 8, elapsedSeconds: 30, hintsUsed: 1 });
  const overPar = calculateScore({ moves: 16, parMoves: 8, elapsedSeconds: 120, hintsUsed: 2 });

  assert.equal(perfect.stars, 3);
  assert.equal(twoStar.stars, 2);
  assert.equal(hinted.stars, 2);
  assert.equal(overPar.stars, 1);
  assert.ok(perfect.points > hinted.points, 'Using a hint should lower points');
  assert.ok(perfect.points > twoStar.points, 'Fewer moves should score higher');
});

test('spoiler-free Reddit share card formats header, stats, and 6x6 emoji grid', () => {
  const puzzle = generatePuzzle('2026-12-05');
  const grid = cloneGrid(puzzle.grid);
  for (let r = 0; r < grid.length; r++) {
    for (let c = 0; c < grid[r].length; c++) {
      grid[r][c].rotation = grid[r][c].solutionRotation;
    }
  }
  const ev = evaluateGrid(grid);
  assert.equal(ev.solved, true);

  const card = formatShareCard({
    seedKey: '2026-12-05',
    moves: puzzle.parMoves,
    parMoves: puzzle.parMoves,
    elapsedSeconds: 42,
    streak: 5,
    stars: 3,
    points: 1350,
    grid,
    evaluation: ev
  });

  const lines = card.split('\n');
  assert.equal(lines[0], `⚡ SignalShift #2026-12-05 | ${puzzle.parMoves}/${puzzle.parMoves} Moves | ⏱️ 42s | 🔥 Streak 5`);
  assert.equal(lines[1], '★★★ Score: 1350');
  // 2 header lines + 6 grid rows + 1 footer = 9 lines
  assert.equal(lines.length, 9);
  assert.ok(card.includes('⚡'), 'Share card must show source emoji');
  assert.ok(card.includes('🎯'), 'Share card must show lit target emoji');
});
