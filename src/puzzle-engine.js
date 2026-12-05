/**
 * SignalShift Daily — Deterministic Circuit-Routing Puzzle Engine
 *
 * Uses mulberry32 PRNG keyed by UTC date (YYYY-MM-DD) or practice seed so every
 * player worldwide receives the exact same mathematically verified solvable puzzle.
 */

export const GRID_SIZE = 6;

// Cardinal directions: 0 = North, 1 = East, 2 = South, 3 = West
export const DIRS = [
  { id: 0, name: 'N', dr: -1, dc: 0 },
  { id: 1, name: 'E', dr: 0, dc: 1 },
  { id: 2, name: 'S', dr: 1, dc: 0 },
  { id: 3, name: 'W', dr: 0, dc: -1 }
];

export const BASE_PORTS = {
  blocker: [],
  straight: [0, 2],      // N-S
  corner: [0, 1],        // N-E
  tee: [0, 1, 2],        // N-E-S
  cross: [0, 1, 2, 3]    // N-E-S-W
};

export const ROTATION_PERIOD = {
  blocker: 1,
  source: 1,
  target: 1,
  cross: 1,
  straight: 2,
  corner: 4,
  tee: 4
};

/**
 * Returns today's UTC date string in YYYY-MM-DD format.
 */
export function getUtcDateKey(date = new Date()) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Deterministic 32-bit FNV-1a hash from any seed string (e.g. "2026-12-05").
 */
export function hashSeedString(seedStr) {
  let h = 2166136261 >>> 0;
  const str = `SignalShiftDaily::${seedStr}`;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/**
 * Mulberry32 deterministic PRNG returning floats in [0, 1).
 */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1));
}

function shuffle(rng, arr) {
  const copy = arr.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function inBounds(r, c, size = GRID_SIZE) {
  return r >= 0 && r < size && c >= 0 && c < size;
}

/**
 * Returns the active open cardinal ports [0..3] for a tile at its current rotation.
 */
export function getTilePorts(tile) {
  if (!tile || tile.type === 'blocker') return [];
  if (tile.type === 'source' || tile.type === 'target') {
    return tile.fixedPorts ? tile.fixedPorts.slice() : [];
  }
  const base = BASE_PORTS[tile.type] || [];
  const rot = ((tile.rotation % 4) + 4) % 4;
  return base.map((p) => (p + rot) % 4).sort((a, b) => a - b);
}

/**
 * Maps a set of connected directions (degree 2..4) to { type, solutionRotation }.
 */
function inferRelayTypeAndRotation(portsSet) {
  const ports = Array.from(portsSet).sort((a, b) => a - b);
  const key = ports.join(',');

  if (ports.length === 4) {
    return { type: 'cross', solutionRotation: 0, locked: true };
  }
  if (ports.length === 3) {
    // Missing port determines rotation for base [0,1,2] (missing 3)
    const missing = [0, 1, 2, 3].find((d) => !portsSet.has(d));
    // missing 3 -> rot 0, missing 0 -> rot 1, missing 1 -> rot 2, missing 2 -> rot 3
    const rot = (missing + 1) % 4;
    return { type: 'tee', solutionRotation: rot, locked: false };
  }
  if (ports.length === 2) {
    if (key === '0,2') return { type: 'straight', solutionRotation: 0, locked: false };
    if (key === '1,3') return { type: 'straight', solutionRotation: 1, locked: false };
    if (key === '0,1') return { type: 'corner', solutionRotation: 0, locked: false };
    if (key === '1,2') return { type: 'corner', solutionRotation: 1, locked: false };
    if (key === '2,3') return { type: 'corner', solutionRotation: 2, locked: false };
    if (key === '0,3') return { type: 'corner', solutionRotation: 3, locked: false };
  }
  // Fallback (should not happen for interior tree nodes)
  return { type: 'cross', solutionRotation: 0, locked: true };
}

/**
 * Evaluates live signal propagation across the grid via BFS starting from the Source node.
 */
export function evaluateGrid(grid) {
  const size = grid.length;
  let sourcePos = null;
  let totalTargets = 0;

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (grid[r][c].type === 'source') sourcePos = { r, c };
      if (grid[r][c].type === 'target') totalTargets++;
    }
  }

  const powered = Array.from({ length: size }, () => Array(size).fill(false));
  const distance = Array.from({ length: size }, () => Array(size).fill(-1));
  const poweredEdges = new Set();

  if (!sourcePos) {
    return {
      powered,
      distance,
      poweredEdges,
      poweredCount: 0,
      poweredTargets: 0,
      totalTargets,
      solved: false
    };
  }

  const queue = [{ r: sourcePos.r, c: sourcePos.c, dist: 0 }];
  powered[sourcePos.r][sourcePos.c] = true;
  distance[sourcePos.r][sourcePos.c] = 0;

  let poweredCount = 1;
  let poweredTargets = 0;

  while (queue.length > 0) {
    const { r, c, dist } = queue.shift();
    const tile = grid[r][c];
    const ports = getTilePorts(tile);

    for (const d of ports) {
      const dir = DIRS[d];
      const nr = r + dir.dr;
      const nc = c + dir.dc;
      if (!inBounds(nr, nc, size)) continue;

      const neighbor = grid[nr][nc];
      const neighborPorts = getTilePorts(neighbor);
      const opposite = (d + 2) % 4;

      if (neighborPorts.includes(opposite)) {
        const edgeKey = `${Math.min(r, nr)},${Math.min(c, nc)}-${Math.max(r, nr)},${Math.max(c, nc)}`;
        poweredEdges.add(edgeKey);

        if (!powered[nr][nc]) {
          powered[nr][nc] = true;
          distance[nr][nc] = dist + 1;
          poweredCount++;
          if (neighbor.type === 'target') {
            poweredTargets++;
          }
          queue.push({ r: nr, c: nc, dist: dist + 1 });
        }
      }
    }
  }

  return {
    powered,
    distance,
    poweredEdges,
    poweredCount,
    poweredTargets,
    totalTargets,
    solved: totalTargets > 0 && poweredTargets === totalTargets
  };
}

/**
 * Generates a winding path from start to goal avoiding blocked cells via randomized BFS/DFS.
 */
function findPath(rng, start, goal, forbiddenSet, size = GRID_SIZE) {
  const queue = [[start]];
  const visited = new Set([`${start.r},${start.c}`]);

  while (queue.length > 0) {
    // Pick from the front with slight randomness for interesting non-trivial routes
    const pickIdx = queue.length > 1 && rng() < 0.35 ? 1 : 0;
    const path = queue.splice(pickIdx, 1)[0];
    const curr = path[path.length - 1];

    if (curr.r === goal.r && curr.c === goal.c) {
      return path;
    }

    const dirs = shuffle(rng, DIRS);
    for (const d of dirs) {
      const nr = curr.r + d.dr;
      const nc = curr.c + d.dc;
      const key = `${nr},${nc}`;
      if (!inBounds(nr, nc, size)) continue;
      if (visited.has(key)) continue;
      if (forbiddenSet.has(key) && !(nr === goal.r && nc === goal.c)) continue;

      visited.add(key);
      queue.push([...path, { r: nr, c: nc }]);
    }
  }
  return null;
}

/**
 * Generates a single candidate puzzle for the given RNG stream.
 */
function buildCandidatePuzzle(rng, seedKey, size = GRID_SIZE) {
  // 1. Place Source on left or top edge (classic circuit flow feel)
  const sourceOnLeft = rng() < 0.5;
  const source = sourceOnLeft
    ? { r: randInt(rng, 1, size - 2), c: 0 }
    : { r: 0, c: randInt(rng, 1, size - 2) };

  // 2. Place 3 well-spaced Target nodes
  const targetCount = 3;
  const candidates = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const distFromSource = Math.abs(r - source.r) + Math.abs(c - source.c);
      if (distFromSource >= 3) {
        candidates.push({ r, c });
      }
    }
  }

  const shuffledCandidates = shuffle(rng, candidates);
  const targets = [];
  for (const cand of shuffledCandidates) {
    const wellSpaced = targets.every(
      (t) => Math.abs(t.r - cand.r) + Math.abs(t.c - cand.c) >= 2
    );
    if (wellSpaced) {
      targets.push(cand);
      if (targets.length === targetCount) break;
    }
  }

  if (targets.length < targetCount) return null;

  // 3. Build a spanning tree connecting Source to all Targets
  const portMap = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => new Set())
  );
  const treeCells = new Set([`${source.r},${source.c}`]);
  const targetSet = new Set(targets.map((t) => `${t.r},${t.c}`));

  for (const target of targets) {
    // Connect target from either source or an existing non-target tree node (creates natural splitters!)
    const treeList = Array.from(treeCells)
      .filter((k) => !targetSet.has(k))
      .map((k) => {
        const [r, c] = k.split(',').map(Number);
        return { r, c };
      });

    // Prefer branching from an existing relay or source
    const anchor = treeList[randInt(rng, 0, treeList.length - 1)];
    const forbidden = new Set(targets.map((t) => `${t.r},${t.c}`));
    forbidden.delete(`${target.r},${target.c}`);

    const path = findPath(rng, anchor, target, forbidden, size);
    if (!path || path.length < 2) return null;

    for (let i = 0; i < path.length - 1; i++) {
      const a = path[i];
      const b = path[i + 1];
      const dir = DIRS.find((d) => a.r + d.dr === b.r && a.c + d.dc === b.c);
      const opp = (dir.id + 2) % 4;
      portMap[a.r][a.c].add(dir.id);
      portMap[b.r][b.c].add(opp);
      treeCells.add(`${a.r},${a.c}`);
      treeCells.add(`${b.r},${b.c}`);
    }
  }

  // 4. Construct grid with exact solved tiles + decoys & blockers
  const grid = Array.from({ length: size }, () => Array(size).fill(null));
  const decoyTypes = ['straight', 'corner', 'corner', 'tee'];

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const key = `${r},${c}`;
      const ports = portMap[r][c];

      if (r === source.r && c === source.c) {
        grid[r][c] = {
          r,
          c,
          type: 'source',
          fixedPorts: Array.from(ports).sort((a, b) => a - b),
          rotation: 0,
          solutionRotation: 0,
          locked: true,
          onSolutionPath: true
        };
      } else if (targetSet.has(key)) {
        grid[r][c] = {
          r,
          c,
          type: 'target',
          fixedPorts: Array.from(ports).sort((a, b) => a - b),
          rotation: 0,
          solutionRotation: 0,
          locked: true,
          onSolutionPath: true
        };
      } else if (ports.size >= 2) {
        const { type, solutionRotation, locked } = inferRelayTypeAndRotation(ports);
        grid[r][c] = {
          r,
          c,
          type,
          rotation: solutionRotation,
          solutionRotation,
          locked,
          onSolutionPath: true
        };
      } else {
        // Unused cell: 28% firewall blocker, 72% decoy relay
        if (rng() < 0.28) {
          grid[r][c] = {
            r,
            c,
            type: 'blocker',
            rotation: 0,
            solutionRotation: 0,
            locked: true,
            onSolutionPath: false
          };
        } else {
          const type = decoyTypes[randInt(rng, 0, decoyTypes.length - 1)];
          const rot = randInt(rng, 0, ROTATION_PERIOD[type] - 1);
          grid[r][c] = {
            r,
            c,
            type,
            rotation: rot,
            solutionRotation: rot,
            locked: false,
            onSolutionPath: false
          };
        }
      }
    }
  }

  // 5. Verify solved state with BFS before scrambling
  const solvedEval = evaluateGrid(grid);
  if (!solvedEval.solved) return null;

  // 6. Scramble rotatable solution-path tiles deterministically
  const rotatablePathTiles = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const tile = grid[r][c];
      if (tile.onSolutionPath && !tile.locked) {
        rotatablePathTiles.push(tile);
      }
    }
  }

  if (rotatablePathTiles.length < 4) return null;

  let parMoves = 0;
  for (const tile of rotatablePathTiles) {
    const period = ROTATION_PERIOD[tile.type];
    // Choose how many clockwise clicks (1 or 2) are needed to reach solutionRotation
    const clicksNeeded = period === 2 ? 1 : (rng() < 0.65 ? 1 : 2);
    tile.rotation = (tile.solutionRotation - clicksNeeded + 4) % 4;
    parMoves += clicksNeeded;
  }

  // Verify initial scrambled state is NOT already solved
  const initialEval = evaluateGrid(grid);
  if (initialEval.solved) return null;

  // Store initial rotations so Reset can restore exact starting state
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      grid[r][c].initialRotation = grid[r][c].rotation;
    }
  }

  return {
    seedKey,
    size,
    parMoves,
    targetCount,
    grid
  };
}

/**
 * Generates a deterministic, 100% BFS-verified solvable puzzle for any seed key (e.g. "2026-12-05").
 */
export function generatePuzzle(seedKey = getUtcDateKey(), size = GRID_SIZE) {
  const baseSeed = hashSeedString(seedKey);
  for (let attempt = 0; attempt < 50; attempt++) {
    const rng = mulberry32((baseSeed + attempt * 7919) >>> 0);
    const puzzle = buildCandidatePuzzle(rng, seedKey, size);
    if (puzzle) {
      return puzzle;
    }
  }
  throw new Error(`Failed to generate solvable puzzle for seed: ${seedKey}`);
}

/**
 * Deep-clones a puzzle grid.
 */
export function cloneGrid(grid) {
  return grid.map((row) =>
    row.map((tile) => ({
      ...tile,
      fixedPorts: tile.fixedPorts ? tile.fixedPorts.slice() : undefined
    }))
  );
}

/**
 * Rotates a tile at (r, c) by `delta` quarter-turns (+1 = clockwise, -1 = counter-clockwise).
 * Returns a new grid and whether the tile was rotatable.
 */
export function rotateTile(grid, r, c, delta = 1) {
  const tile = grid[r]?.[c];
  if (!tile || tile.locked) {
    return { grid, rotated: false };
  }
  const nextGrid = cloneGrid(grid);
  nextGrid[r][c].rotation = ((nextGrid[r][c].rotation + delta) % 4 + 4) % 4;
  return { grid: nextGrid, rotated: true };
}

/**
 * Computes how many clockwise clicks a tile needs to match its solutionRotation.
 */
export function clicksToSolution(tile) {
  if (!tile || tile.locked || !tile.onSolutionPath) return 0;
  const period = ROTATION_PERIOD[tile.type] || 1;
  return ((tile.solutionRotation - tile.rotation) % period + period) % period;
}

/**
 * Finds the next helpful hint: the first misaligned tile on the verified solution path.
 */
export function getNextHint(grid) {
  for (let r = 0; r < grid.length; r++) {
    for (let c = 0; c < grid[r].length; c++) {
      const tile = grid[r][c];
      const remaining = clicksToSolution(tile);
      if (remaining > 0) {
        return {
          r,
          c,
          clicksNeeded: remaining,
          targetRotation: tile.solutionRotation
        };
      }
    }
  }
  return null;
}

/**
 * Calculates star rating (1..3) and numeric leaderboard score.
 */
export function calculateScore({ moves, parMoves, elapsedSeconds, hintsUsed = 0 }) {
  let stars = 1;
  if (moves <= parMoves && hintsUsed === 0) {
    stars = 3;
  } else if (moves <= parMoves + 3) {
    stars = 2;
  }

  const efficiencyDelta = Math.max(0, parMoves + 4 - moves);
  const efficiencyBonus = efficiencyDelta * 45;
  const speedBonus = Math.max(0, 180 - Math.floor(elapsedSeconds)) * 2;
  const hintPenalty = hintsUsed * 120;
  const points = Math.max(100, 1000 + efficiencyBonus + speedBonus - hintPenalty);

  return { stars, points };
}

/**
 * Formats a spoiler-free Wordle-style Reddit comment grid for sharing.
 */
export function formatShareCard({
  seedKey,
  moves,
  parMoves,
  elapsedSeconds,
  streak = 1,
  stars = 3,
  points = 1000,
  grid,
  evaluation,
  isPractice = false
}) {
  const ev = evaluation || evaluateGrid(grid);
  const starStr = '★'.repeat(stars) + '☆'.repeat(3 - stars);
  const label = isPractice ? `Practice (${seedKey})` : `#${seedKey}`;
  const header = `⚡ SignalShift ${label} | ${moves}/${parMoves} Moves | ⏱️ ${elapsedSeconds}s | 🔥 Streak ${streak}`;
  const subheader = `${starStr} Score: ${points}`;

  const rows = grid.map((row, r) =>
    row
      .map((tile, c) => {
        if (tile.type === 'source') return '⚡';
        if (tile.type === 'target') return ev.powered[r][c] ? '🎯' : '🟥';
        if (tile.type === 'blocker') return '⬛';
        return ev.powered[r][c] ? '🟦' : '⬜';
      })
      .join('')
  );

  return [
    header,
    subheader,
    ...rows,
    'Play daily circuit: SignalShift Daily'
  ].join('\n');
}
