# ⚡ SignalShift Daily

**A deterministic daily circuit-routing logic puzzle built for Reddit Devvit Web and instant browser play.**

Wordle meets Mini Metro on a glowing 6×6 neon circuit grid: rotate directional relays and splitters to route live power from the **Source Node** to all **Target Nodes** within the daily Par move budget, then share your spoiler-free emoji circuit grid straight into Reddit comments.

---

## Key Features

- **100% Deterministic Global Daily Seed**: Keyed by UTC date (`YYYY-MM-DD`) via FNV-1a + `mulberry32` PRNG so every player on Reddit receives the exact same puzzle each day.
- **BFS-Guaranteed Solvability**: Every generated daily circuit is constructed from a verified spanning tree and validated with live Breadth-First Search (BFS) signal propagation before scrambling.
- **Spoiler-Free Reddit Share Grid**: One-click copy generates a Wordle-style comment card:
  ```text
  ⚡ SignalShift #2026-12-05 | 7/8 Moves | ⏱️ 42s | 🔥 Streak 1
  ★★★ Score: 1280
  ⬛⚡🟦🟦⬛⬛
  ⬛⬛⬛🟦🎯⬛
  ...
  Play daily circuit: SignalShift Daily
  ```
- **Daily Challenge + Unlimited Practice Mode**: One official scored run per UTC day with streak tracking and Daily Leaderboard, plus unlimited seeded Practice Circuits.
- **Reddit Devvit Web + Standalone Dual Runtime**: Includes `devvit.json` and Redis-backed server routes (`/api/daily`, `/api/score`, `/api/leaderboard`) for Reddit posts, while automatically falling back to `localStorage` + seeded community benchmarks for zero-backend static hosting (GitHub Pages).
- **Zero-Asset Web Audio Synth**: Tactile click, target chime, and victory chord effects synthesized via Web Audio API (muted by default).

---

## How to Play

1. Locate the amber **⚡ Source** node and the three **🎯 Target** nodes.
2. **Click / tap** any unlocked relay tile (`straight`, `corner`, `tee` splitter) to rotate it **90° clockwise** (right-click for counter-clockwise).
3. Watch live neon power propagate in real time from the Source through connected ports.
4. Energize all 3 Target nodes in **Par moves or fewer** with **0 hints** for a `★★★` rating and top Daily Leaderboard score.
5. Use **Undo**, **Reset**, or **Hint** anytime, and click **Copy Reddit Share Grid** when solved.

---

## Project Architecture

```text
reddit-daily-game/
├── devvit.json               # Reddit Devvit Web app manifest & mod menu action
├── index.html                # Responsive mobile-first game shell
├── vite.config.js            # Static build config (base: './' for Devvit & GitHub Pages)
├── src/
│   ├── puzzle-engine.js      # Seeded mulberry32 PRNG, BFS solver/evaluator, scoring & share card
│   ├── devvit-adapter.js     # Dual-mode client adapter (Devvit API <-> localStorage fallback)
│   ├── devvit/main.ts        # Devvit Web Redis endpoints (/api/daily, /api/score, /api/leaderboard)
│   ├── audio.js              # Pure Web Audio API synth sound effects (muted by default)
│   ├── main.js               # Interactive SVG grid controller, timer, undo/hint & modals
│   └── styles.css            # Neon circuit dark theme & signal-flow animations
└── tests/
    └── puzzle.test.mjs       # Node test suite verifying determinism & 30-day BFS solvability
```

---

## Local Development & Verification

```bash
# Install dependencies
npm install

# Run automated test suite (determinism, 30 consecutive days BFS solvability, scoring, share card)
npm test

# Start local dev server
npm run dev

# Build static production bundle (dist/) for Devvit Web & GitHub Pages
npm run build
```

---

## Reddit Devvit Web Deployment

1. Build the static webview bundle:
   ```bash
   npm run build
   ```
2. Install the Devvit CLI and log in:
   ```bash
   npm install -g devvit
   devvit login
   ```
3. Playtest in your test subreddit or upload to Reddit:
   ```bash
   devvit playtest r/YourTestSubreddit
   devvit upload
   ```
4. Use the moderator menu item **"Create SignalShift Daily Post"** configured in `devvit.json` to publish today's interactive puzzle post.

---

## License

MIT License — see [LICENSE](./LICENSE).
