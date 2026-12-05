/**
 * SignalShift Daily — Main Game Controller & SVG Circuit Renderer
 */

import {
  GRID_SIZE,
  getUtcDateKey,
  generatePuzzle,
  cloneGrid,
  rotateTile,
  evaluateGrid,
  getNextHint,
  calculateScore,
  formatShareCard
} from './puzzle-engine.js';
import { DevvitAdapter } from './devvit-adapter.js';
import { SynthAudio } from './audio.js';

const adapter = new DevvitAdapter();
const audio = new SynthAudio();

// DOM references
const elGrid = document.getElementById('circuit-grid');
const elSubtitle = document.getElementById('seed-subtitle');
const elMoves = document.getElementById('stat-moves');
const elPar = document.getElementById('stat-par');
const elTargets = document.getElementById('stat-targets');
const elTotalTargets = document.getElementById('stat-total-targets');
const elTime = document.getElementById('stat-time');
const elStreak = document.getElementById('stat-streak');
const elBanner = document.getElementById('daily-banner');
const elRuntimeBadge = document.getElementById('runtime-badge');

const btnSound = document.getElementById('btn-sound');
const btnLeaderboard = document.getElementById('btn-leaderboard');
const btnHelp = document.getElementById('btn-help');
const tabDaily = document.getElementById('tab-daily');
const tabPractice = document.getElementById('tab-practice');
const btnNewPractice = document.getElementById('btn-new-practice');
const btnUndo = document.getElementById('btn-undo');
const btnReset = document.getElementById('btn-reset');
const btnHint = document.getElementById('btn-hint');
const btnShareInline = document.getElementById('btn-share-inline');
const controlsBar = document.querySelector('.controls-bar');

const victoryModal = document.getElementById('victory-modal');
const victoryStars = document.getElementById('victory-stars');
const victoryMeta = document.getElementById('victory-meta');
const sharePreview = document.getElementById('share-preview');
const btnCopyShare = document.getElementById('btn-copy-share');
const btnNextPractice = document.getElementById('btn-next-practice');

const lbModal = document.getElementById('leaderboard-modal');
const lbSubtitle = document.getElementById('lb-subtitle');
const lbList = document.getElementById('leaderboard-list');
const helpModal = document.getElementById('help-modal');
const elToast = document.getElementById('toast');

// Game state
const state = {
  mode: 'daily', // 'daily' | 'practice'
  utcDateKey: getUtcDateKey(),
  practiceCounter: 1,
  puzzle: null,
  grid: null,
  visualAngles: [], // cumulative degrees per cell for smooth rotation
  moves: 0,
  hintsUsed: 0,
  history: [],
  elapsedSeconds: 0,
  timerStarted: false,
  timerHandle: null,
  solved: false,
  streak: 0,
  dailyCompletion: null,
  hintCell: null,
  lastShareText: '',
  prevPoweredTargets: 0
};

function formatTime(sec) {
  const m = String(Math.floor(sec / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

let toastTimer = null;
function showToast(msg) {
  elToast.textContent = msg;
  elToast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    elToast.classList.add('hidden');
  }, 2400);
}

function stopTimer() {
  if (state.timerHandle) {
    clearInterval(state.timerHandle);
    state.timerHandle = null;
  }
}

function startTimerIfNeeded() {
  if (state.timerStarted || state.solved) return;
  state.timerStarted = true;
  state.timerHandle = setInterval(() => {
    state.elapsedSeconds += 1;
    elTime.textContent = formatTime(state.elapsedSeconds);
  }, 1000);
}

/**
 * Generates crisp inline SVG markup for a tile's base orientation (rotation = 0).
 */
function buildTileSvg(tile) {
  const portCoords = {
    0: [50, 0],   // N
    1: [100, 50], // E
    2: [50, 100], // S
    3: [0, 50]    // W
  };

  if (tile.type === 'blocker') {
    return `
      <svg class="tile-svg" viewBox="0 0 100 100" aria-hidden="true">
        <rect x="20" y="20" width="60" height="60" rx="10" fill="#11192b" stroke="#24324d" stroke-width="3" />
        <path d="M35 35 L65 65 M65 35 L35 65" stroke="#2e3f63" stroke-width="5" stroke-linecap="round" />
      </svg>
    `;
  }

  if (tile.type === 'source' || tile.type === 'target') {
    const ports = tile.fixedPorts || [];
    const lines = ports
      .map((d) => {
        const [x, y] = portCoords[d];
        return `<line class="pipe-track" x1="50" y1="50" x2="${x}" y2="${y}" />
                <line class="pipe-core" x1="50" y1="50" x2="${x}" y2="${y}" />`;
      })
      .join('');

    if (tile.type === 'source') {
      return `
        <svg class="tile-svg" viewBox="0 0 100 100" aria-hidden="true">
          ${lines}
          <circle cx="50" cy="50" r="26" fill="#251a07" stroke="#ffb703" stroke-width="4" />
          <path d="M54 32 L38 53 H50 L46 68 L62 47 H50 Z" fill="#ffb703" />
        </svg>
      `;
    }

    return `
      <svg class="tile-svg" viewBox="0 0 100 100" aria-hidden="true">
        ${lines}
        <circle cx="50" cy="50" r="24" fill="#1a1228" stroke="#ff2a85" stroke-width="4" class="target-ring" />
        <circle cx="50" cy="50" r="10" fill="#ff2a85" class="target-dot" />
      </svg>
    `;
  }

  let pathD = '';
  if (tile.type === 'straight') {
    pathD = 'M50 0 L50 100';
  } else if (tile.type === 'corner') {
    pathD = 'M50 0 Q50 50 100 50';
  } else if (tile.type === 'tee') {
    pathD = 'M50 0 L50 100 M50 50 L100 50';
  } else if (tile.type === 'cross') {
    pathD = 'M50 0 L50 100 M0 50 L100 50';
  }

  const hubCircle =
    tile.type === 'cross'
      ? '<circle cx="50" cy="50" r="13" fill="#0e172a" stroke="#4f6d9e" stroke-width="3" />'
      : tile.type === 'tee'
        ? '<circle cx="50" cy="50" r="9" fill="#0e172a" stroke="#4f6d9e" stroke-width="2.5" />'
        : '';

  return `
    <svg class="tile-svg" viewBox="0 0 100 100" aria-hidden="true">
      <path class="pipe-track" d="${pathD}" />
      <path class="pipe-core" d="${pathD}" />
      ${hubCircle}
    </svg>
  `;
}

/**
 * Builds the 6x6 DOM grid for the current puzzle.
 */
function buildBoardDom() {
  elGrid.innerHTML = '';
  elGrid.classList.remove('grid-solved');

  for (let r = 0; r < state.puzzle.size; r++) {
    for (let c = 0; c < state.puzzle.size; c++) {
      const tile = state.grid[r][c];
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = `tile-cell tile-${tile.type}${tile.locked ? ' locked' : ''}`;
      cell.dataset.r = String(r);
      cell.dataset.c = String(c);
      cell.setAttribute(
        'aria-label',
        tile.locked
          ? `${tile.type} node at row ${r + 1}, column ${c + 1} (fixed)`
          : `${tile.type} relay at row ${r + 1}, column ${c + 1}`
      );

      const rotor = document.createElement('div');
      rotor.className = 'tile-rotor';
      rotor.style.transform = `rotate(${state.visualAngles[r][c]}deg)`;
      rotor.innerHTML = buildTileSvg(tile);
      cell.appendChild(rotor);

      cell.addEventListener('click', () => handleTileRotate(r, c, 1));
      cell.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        handleTileRotate(r, c, -1);
      });

      elGrid.appendChild(cell);
    }
  }
}

/**
 * Syncs live signal propagation visuals, HUD counters, and target lighting.
 */
function syncBoardVisuals() {
  const ev = evaluateGrid(state.grid);

  if (ev.poweredTargets > state.prevPoweredTargets && !ev.solved) {
    audio.playTargetLit(ev.poweredTargets);
  }
  state.prevPoweredTargets = ev.poweredTargets;

  elMoves.textContent = String(state.moves);
  elPar.textContent = String(state.puzzle.parMoves);
  elTargets.textContent = String(ev.poweredTargets);
  elTotalTargets.textContent = String(ev.totalTargets);
  elStreak.textContent = String(state.streak);
  btnUndo.disabled = state.history.length === 0 || state.solved;

  const cells = elGrid.children;
  for (let r = 0; r < state.puzzle.size; r++) {
    for (let c = 0; c < state.puzzle.size; c++) {
      const idx = r * state.puzzle.size + c;
      const cell = cells[idx];
      if (!cell) continue;
      const tile = state.grid[r][c];
      const isPowered = ev.powered[r][c];
      const dist = ev.distance[r][c];

      cell.classList.toggle('powered', isPowered);
      cell.style.setProperty('--wave-delay', `${Math.max(0, dist) * 55}ms`);

      const isHinted = state.hintCell && state.hintCell.r === r && state.hintCell.c === c;
      cell.classList.toggle('hint-pulse', Boolean(isHinted));

      const rotor = cell.firstElementChild;
      if (rotor) {
        rotor.style.transform = `rotate(${state.visualAngles[r][c]}deg)`;
      }

      if (tile.type === 'target') {
        const ring = cell.querySelector('.target-ring');
        const dot = cell.querySelector('.target-dot');
        if (ring && dot) {
          ring.setAttribute('stroke', isPowered ? '#00e676' : '#ff2a85');
          ring.setAttribute('fill', isPowered ? '#082919' : '#1a1228');
          dot.setAttribute('fill', isPowered ? '#00e676' : '#ff2a85');
        }
      }
    }
  }

  return ev;
}

async function handleTileRotate(r, c, delta) {
  if (state.solved) return;
  const tile = state.grid[r][c];
  if (!tile || tile.locked) return;

  startTimerIfNeeded();
  state.history.push({
    r,
    c,
    prevRotation: tile.rotation,
    prevAngle: state.visualAngles[r][c]
  });

  const { grid: nextGrid, rotated } = rotateTile(state.grid, r, c, delta);
  if (!rotated) return;

  state.grid = nextGrid;
  state.visualAngles[r][c] += delta * 90;
  state.moves += 1;
  state.hintCell = null;

  audio.playClick();
  const ev = syncBoardVisuals();

  if (ev.solved) {
    await handlePuzzleSolved(ev);
  }
}

async function handlePuzzleSolved(ev) {
  state.solved = true;
  stopTimer();
  elGrid.classList.add('grid-solved');
  audio.playVictory();

  const { stars, points } = calculateScore({
    moves: state.moves,
    parMoves: state.puzzle.parMoves,
    elapsedSeconds: state.elapsedSeconds,
    hintsUsed: state.hintsUsed
  });

  if (state.mode === 'daily') {
    const submitted = await adapter.submitDailyScore({
      dateKey: state.utcDateKey,
      moves: state.moves,
      parMoves: state.puzzle.parMoves,
      elapsedSeconds: state.elapsedSeconds,
      points,
      stars
    });
    state.streak = submitted.streak;
    state.dailyCompletion = submitted.completion;
    elStreak.textContent = String(state.streak);
    showDailyCompletedBanner();
  }

  state.lastShareText = formatShareCard({
    seedKey: state.puzzle.seedKey,
    moves: state.moves,
    parMoves: state.puzzle.parMoves,
    elapsedSeconds: state.elapsedSeconds,
    streak: Math.max(1, state.streak),
    stars,
    points,
    grid: state.grid,
    evaluation: ev,
    isPractice: state.mode === 'practice'
  });

  btnShareInline.classList.remove('hidden');
  controlsBar.classList.add('has-share');

  victoryStars.textContent = '★'.repeat(stars) + '☆'.repeat(3 - stars);
  victoryMeta.textContent = `Solved in ${state.moves}/${state.puzzle.parMoves} moves • ${formatTime(state.elapsedSeconds)} • Score ${points}`;
  sharePreview.textContent = state.lastShareText;

  setTimeout(() => {
    victoryModal.classList.remove('hidden');
  }, 360);
}

function showDailyCompletedBanner() {
  if (state.mode === 'daily' && state.dailyCompletion) {
    const c = state.dailyCompletion;
    elBanner.textContent = `✅ Today's Official Run Logged: ${c.moves}/${c.parMoves} moves • ${c.points} pts`;
    elBanner.classList.remove('hidden');
  } else {
    elBanner.classList.add('hidden');
  }
}

function loadPuzzleForSeed(seedKey, isPractice) {
  stopTimer();
  const puzzle = generatePuzzle(seedKey, GRID_SIZE);
  state.puzzle = puzzle;
  state.grid = cloneGrid(puzzle.grid);
  state.visualAngles = puzzle.grid.map((row) => row.map((t) => t.rotation * 90));
  state.moves = 0;
  state.hintsUsed = 0;
  state.history = [];
  state.elapsedSeconds = 0;
  state.timerStarted = false;
  state.solved = false;
  state.hintCell = null;
  state.prevPoweredTargets = 0;

  elTime.textContent = '00:00';
  elSubtitle.textContent = isPractice
    ? `Practice Circuit • Seed ${seedKey}`
    : `Global UTC Circuit • #${seedKey}`;

  btnShareInline.classList.add('hidden');
  controlsBar.classList.remove('has-share');
  showDailyCompletedBanner();

  buildBoardDom();
  syncBoardVisuals();
}

function switchMode(mode) {
  state.mode = mode;
  tabDaily.classList.toggle('active', mode === 'daily');
  tabPractice.classList.toggle('active', mode === 'practice');
  btnNewPractice.classList.toggle('hidden', mode !== 'practice');

  if (mode === 'daily') {
    loadPuzzleForSeed(state.utcDateKey, false);
  } else {
    const seed = `PRAC-${state.utcDateKey}-${state.practiceCounter}`;
    loadPuzzleForSeed(seed, true);
  }
}

async function copyShareCard() {
  if (!state.lastShareText) return;
  try {
    await navigator.clipboard.writeText(state.lastShareText);
    showToast('Copied spoiler-free Reddit grid!');
  } catch {
    showToast('Select & copy the grid above');
  }
}

async function openLeaderboard() {
  lbSubtitle.textContent = `Top architects for #${state.utcDateKey} (UTC)`;
  lbList.innerHTML = '<li class="lb-row"><span></span><span>Loading...</span></li>';
  lbModal.classList.remove('hidden');

  const entries = await adapter.fetchLeaderboard(
    state.utcDateKey,
    state.puzzle ? state.puzzle.parMoves : 10
  );

  lbList.innerHTML = entries
    .map(
      (entry, i) => `
      <li class="lb-row${entry.isCurrentUser ? ' lb-me' : ''}">
        <span class="lb-rank">#${i + 1}</span>
        <span class="lb-user">${entry.username}</span>
        <span class="lb-meta">${entry.moves}m • ${entry.elapsedSeconds}s</span>
        <span class="lb-pts">${entry.points}</span>
      </li>
    `
    )
    .join('');
}

// Event Listeners
btnSound.addEventListener('click', () => {
  const on = audio.toggle();
  btnSound.textContent = on ? '🔊' : '🔇';
  btnSound.title = on ? 'Sound On' : 'Sound Muted';
  showToast(on ? 'Synth audio enabled' : 'Audio muted');
});

btnLeaderboard.addEventListener('click', openLeaderboard);
btnHelp.addEventListener('click', () => helpModal.classList.remove('hidden'));

tabDaily.addEventListener('click', () => switchMode('daily'));
tabPractice.addEventListener('click', () => switchMode('practice'));
btnNewPractice.addEventListener('click', () => {
  state.practiceCounter += 1;
  switchMode('practice');
});

btnUndo.addEventListener('click', () => {
  if (state.history.length === 0 || state.solved) return;
  const last = state.history.pop();
  state.grid[last.r][last.c].rotation = last.prevRotation;
  state.visualAngles[last.r][last.c] = last.prevAngle;
  state.moves = Math.max(0, state.moves - 1);
  state.hintCell = null;
  audio.playClick();
  syncBoardVisuals();
});

btnReset.addEventListener('click', () => {
  if (!state.puzzle) return;
  for (let r = 0; r < state.puzzle.size; r++) {
    for (let c = 0; c < state.puzzle.size; c++) {
      const initRot = state.puzzle.grid[r][c].initialRotation;
      state.grid[r][c].rotation = initRot;
      state.visualAngles[r][c] = initRot * 90;
    }
  }
  state.moves = 0;
  state.history = [];
  state.solved = false;
  state.hintCell = null;
  elGrid.classList.remove('grid-solved');
  btnShareInline.classList.add('hidden');
  controlsBar.classList.remove('has-share');
  audio.playClick();
  syncBoardVisuals();
});

btnHint.addEventListener('click', () => {
  if (state.solved) return;
  const hint = getNextHint(state.grid);
  if (!hint) {
    showToast('All solution relays are already aligned!');
    return;
  }
  state.hintCell = { r: hint.r, c: hint.c };
  state.hintsUsed += 1;
  audio.playHint();
  syncBoardVisuals();
  showToast(`Hint: Rotate row ${hint.r + 1}, col ${hint.c + 1} (${hint.clicksNeeded}×)`);
});

btnShareInline.addEventListener('click', () => victoryModal.classList.remove('hidden'));
btnCopyShare.addEventListener('click', copyShareCard);
btnNextPractice.addEventListener('click', () => {
  victoryModal.classList.add('hidden');
  state.practiceCounter += 1;
  switchMode('practice');
});

document.querySelectorAll('[data-close]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const id = btn.getAttribute('data-close');
    document.getElementById(id)?.classList.add('hidden');
  });
});

[victoryModal, lbModal, helpModal].forEach((backdrop) => {
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) backdrop.classList.add('hidden');
  });
});

// Initialize
async function init() {
  const status = await adapter.loadDailyStatus(state.utcDateKey);
  state.streak = status.streak;
  state.dailyCompletion = status.completion;
  elRuntimeBadge.textContent =
    status.mode === 'devvit' ? `Reddit Devvit • ${status.username}` : 'Standalone Web';

  loadPuzzleForSeed(state.utcDateKey, false);
}

init();
