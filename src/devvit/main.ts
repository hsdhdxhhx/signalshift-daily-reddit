/**
 * SignalShift Daily — Reddit Devvit Web Server Entrypoint
 *
 * Implements Redis-backed daily puzzle state, streak tracking, and sorted-set
 * daily leaderboards for Reddit Devvit Web (`devvit upload` / `devvit playtest`).
 *
 * Endpoints:
 *   GET  /api/daily?date=YYYY-MM-DD       -> User's streak & daily completion
 *   POST /api/score                       -> Record official daily score in Redis
 *   GET  /api/leaderboard?date=YYYY-MM-DD -> Top daily leaderboard from Redis ZSET
 *   POST /internal/menu/post-create       -> Moderator menu action to create daily post
 */

// NOTE: In a Devvit CLI workspace (`npm i @devvit/web express`), these imports
// resolve directly to Devvit's managed runtime. Kept dependency-light here so
// the static Vite build (`npm run build`) remains zero-config for GitHub Pages.
import type { Request, Response } from 'express';

interface RedisLike {
  hGet(key: string, field: string): Promise<string | undefined>;
  hSet(key: string, fieldValues: Record<string, string>): Promise<number>;
  zAdd(key: string, ...members: Array<{ member: string; score: number }>): Promise<number>;
  zRange(
    key: string,
    start: number,
    stop: number,
    options?: { by?: 'rank' | 'score'; reverse?: boolean }
  ): Promise<Array<{ member: string; score: number }>>;
}

interface RedditLike {
  getCurrentUsername(): Promise<string | undefined>;
  submitCustomPost(opts: { title: string; subredditName: string }): Promise<{ id: string }>;
}

interface DevvitContext {
  redis: RedisLike;
  reddit: RedditLike;
  subredditName?: string;
}

interface ScoreSubmission {
  dateKey: string;
  moves: number;
  parMoves: number;
  elapsedSeconds: number;
  points: number;
  stars: number;
}

function getPreviousUtcDate(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d - 1));
  const py = dt.getUTCFullYear();
  const pm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const pd = String(dt.getUTCDate()).padStart(2, '0');
  return `${py}-${pm}-${pd}`;
}

function isValidDateKey(dateKey: unknown): dateKey is string {
  return typeof dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateKey);
}

/**
 * Registers all SignalShift Daily routes on a Devvit Web Express router.
 */
export function registerSignalShiftRoutes(
  router: {
    get(path: string, handler: (req: Request, res: Response) => Promise<void>): void;
    post(path: string, handler: (req: Request, res: Response) => Promise<void>): void;
  },
  getContext: () => DevvitContext
): void {
  // 1. GET /api/daily — fetch current user's streak & completion for dateKey
  router.get('/api/daily', async (req: Request, res: Response) => {
    const { redis, reddit } = getContext();
    const dateKey = String(req.query.date || '');
    if (!isValidDateKey(dateKey)) {
      res.status(400).json({ ok: false, error: 'Invalid dateKey (expected YYYY-MM-DD)' });
      return;
    }

    const username = (await reddit.getCurrentUsername()) || 'anonymous';
    const userKey = `signalshift:user:${username}`;
    const completionRaw = await redis.hGet(userKey, `day:${dateKey}`);
    const streakRaw = await redis.hGet(userKey, 'streak');

    res.json({
      ok: true,
      username: `u/${username}`,
      streak: Number(streakRaw || 0),
      completion: completionRaw ? JSON.parse(completionRaw) : null
    });
  });

  // 2. POST /api/score — persist official daily run & update Redis leaderboard
  router.post('/api/score', async (req: Request, res: Response) => {
    const { redis, reddit } = getContext();
    const body = req.body as Partial<ScoreSubmission>;

    if (!isValidDateKey(body?.dateKey)) {
      res.status(400).json({ ok: false, error: 'Invalid dateKey' });
      return;
    }

    const moves = Math.max(1, Math.min(999, Number(body.moves) || 1));
    const parMoves = Math.max(1, Math.min(999, Number(body.parMoves) || 1));
    const elapsedSeconds = Math.max(1, Math.min(86400, Number(body.elapsedSeconds) || 1));
    const points = Math.max(100, Math.min(2500, Number(body.points) || 100));
    const stars = Math.max(1, Math.min(3, Number(body.stars) || 1));

    const username = (await reddit.getCurrentUsername()) || 'anonymous';
    const userKey = `signalshift:user:${username}`;
    const dayField = `day:${body.dateKey}`;

    const existing = await redis.hGet(userKey, dayField);
    if (existing) {
      const streak = Number((await redis.hGet(userKey, 'streak')) || 1);
      res.json({ ok: true, streak, completion: JSON.parse(existing) });
      return;
    }

    const lastDate = await redis.hGet(userKey, 'lastDate');
    const prevStreak = Number((await redis.hGet(userKey, 'streak')) || 0);
    const yesterday = getPreviousUtcDate(body.dateKey);
    const nextStreak = lastDate === yesterday ? prevStreak + 1 : 1;

    const completion = {
      dateKey: body.dateKey,
      moves,
      parMoves,
      elapsedSeconds,
      points,
      stars,
      completedAt: new Date().toISOString()
    };

    await redis.hSet(userKey, {
      [dayField]: JSON.stringify(completion),
      streak: String(nextStreak),
      lastDate: body.dateKey
    });

    const boardKey = `signalshift:lb:${body.dateKey}`;
    const metaKey = `signalshift:lbmeta:${body.dateKey}`;
    await redis.zAdd(boardKey, { member: username, score: points });
    await redis.hSet(metaKey, {
      [username]: JSON.stringify({ moves, elapsedSeconds, points })
    });

    res.json({ ok: true, streak: nextStreak, completion });
  });

  // 3. GET /api/leaderboard — top players for the given UTC date
  router.get('/api/leaderboard', async (req: Request, res: Response) => {
    const { redis, reddit } = getContext();
    const dateKey = String(req.query.date || '');
    if (!isValidDateKey(dateKey)) {
      res.status(400).json({ ok: false, error: 'Invalid dateKey' });
      return;
    }

    const currentUsername = (await reddit.getCurrentUsername()) || '';
    const boardKey = `signalshift:lb:${dateKey}`;
    const metaKey = `signalshift:lbmeta:${dateKey}`;
    const top = await redis.zRange(boardKey, 0, 9, { by: 'rank', reverse: true });

    const entries = await Promise.all(
      top.map(async (item) => {
        const metaRaw = await redis.hGet(metaKey, item.member);
        const meta = metaRaw ? JSON.parse(metaRaw) : { moves: 0, elapsedSeconds: 0 };
        return {
          username: `u/${item.member}`,
          points: item.score,
          moves: meta.moves,
          elapsedSeconds: meta.elapsedSeconds,
          isCurrentUser: item.member === currentUsername
        };
      })
    );

    res.json({ ok: true, entries });
  });

  // 4. POST /internal/menu/post-create — Moderator menu creates today's puzzle post
  router.post('/internal/menu/post-create', async (_req: Request, res: Response) => {
    const { reddit, subredditName } = getContext();
    const today = new Date().toISOString().slice(0, 10);
    const post = await reddit.submitCustomPost({
      subredditName: subredditName || 'SignalShiftDaily',
      title: `⚡ SignalShift Daily #${today} — Can you route the circuit within Par?`
    });
    res.json({
      navigateTo: `https://reddit.com/r/${subredditName || 'SignalShiftDaily'}/comments/${post.id}`
    });
  });
}
