/**
 * Runway Control — Global & Daily Ops Leaderboard Worker (Cloudflare Workers + KV)
 *
 * Binding required in Cloudflare Dashboard -> Worker -> Settings -> Bindings:
 *   Type: KV Namespace
 *   Variable name: SCORES_KV
 *
 * Recommended Custom Domain in Worker -> Settings -> Domains & Routes:
 *   api.runwaycontrolgame.com
 */

const ALLOWED_ORIGINS = new Set([
  'https://runwaycontrolgame.com',
  'https://www.runwaycontrolgame.com',
  'https://karthikmns.github.io',
]);

function corsHeaders(request) {
  const origin = request.headers.get('Origin') || '';
  const allowOrigin =
    ALLOWED_ORIGINS.has(origin) || origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:')
      ? origin
      : 'https://runwaycontrolgame.com';
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  };
}

function json(data, status, request) {
  return new Response(JSON.stringify(data), {
    status,
    headers: corsHeaders(request),
  });
}

function sanitizeCallsign(raw) {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 12);
}

function sanitizeStageName(raw) {
  return String(raw || 'Airfield')
    .replace(/[^\w\s•.-]/g, '')
    .trim()
    .slice(0, 28);
}

function isValidDateKey(str) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(str || ''));
}

async function readBoard(env, key) {
  const raw = await env.SCORES_KV.get(key);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function upsertEntry(env, key, entry, ttlSeconds) {
  const list = await readBoard(env, key);
  const idx = list.findIndex((e) => e.callsign === entry.callsign);
  if (idx >= 0) {
    if (entry.score > list[idx].score) {
      list[idx] = entry;
    }
  } else {
    list.push(entry);
  }
  list.sort((a, b) => b.score - a.score || b.landings - a.landings);
  const top20 = list.slice(0, 20);
  const opts = ttlSeconds ? { expirationTtl: ttlSeconds } : undefined;
  await env.SCORES_KV.put(key, JSON.stringify(top20), opts);
  const rankIdx = top20.findIndex((e) => e.callsign === entry.callsign);
  return { entries: top20, rank: rankIdx >= 0 ? rankIdx + 1 : null };
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(request) });
    }

    if (!env.SCORES_KV) {
      return json({ error: 'SCORES_KV binding not configured' }, 500, request);
    }

    const url = new URL(request.url);

    // GET /leaderboard?board=daily&date=YYYY-MM-DD  OR  ?board=alltime
    if (request.method === 'GET' && url.pathname === '/leaderboard') {
      const board = url.searchParams.get('board') === 'daily' ? 'daily' : 'alltime';
      if (board === 'daily') {
        const dateKey = url.searchParams.get('date');
        if (!isValidDateKey(dateKey)) {
          return json({ error: 'Invalid date key' }, 400, request);
        }
        const entries = await readBoard(env, `daily:${dateKey}`);
        return json({ board: 'daily', dateKey, entries }, 200, request);
      }
      const entries = await readBoard(env, 'alltime');
      return json({ board: 'alltime', entries }, 200, request);
    }

    // POST /score
    if (request.method === 'POST' && url.pathname === '/score') {
      let body;
      try {
        body = await request.json();
      } catch {
        return json({ error: 'Invalid JSON body' }, 400, request);
      }

      const callsign = sanitizeCallsign(body.callsign);
      const score = Math.floor(Number(body.score) || 0);
      const landings = Math.floor(Number(body.landings) || 0);
      const stageId = Math.floor(Number(body.stageId) || 1);
      const stageName = sanitizeStageName(body.stageName);
      const isDaily = Boolean(body.isDaily);
      const dateKey = isValidDateKey(body.dateKey) ? body.dateKey : null;

      if (callsign.length < 3) {
        return json({ error: 'Callsign must be 3-12 letters/numbers' }, 400, request);
      }
      if (score < 100 || score > 500000 || landings < 1 || landings > 500) {
        return json({ error: 'Score out of valid range' }, 400, request);
      }

      const entry = {
        callsign,
        score,
        landings,
        stageId,
        stageName,
        updatedAt: Date.now(),
      };

      // Always update All-Time board
      const allTimeRes = await upsertEntry(env, 'alltime', entry);
      let dailyRank = null;
      let dailyEntries = null;

      if (isDaily && dateKey) {
        // Keep daily boards for 30 days automatically
        const dailyRes = await upsertEntry(env, `daily:${dateKey}`, entry, 60 * 60 * 24 * 30);
        dailyRank = dailyRes.rank;
        dailyEntries = dailyRes.entries;
      }

      return json(
        {
          ok: true,
          callsign,
          allTimeRank: allTimeRes.rank,
          dailyRank,
          entries: isDaily && dailyEntries ? dailyEntries : allTimeRes.entries,
        },
        200,
        request
      );
    }

    return json({ service: 'runway-control-leaderboard', ok: true }, 200, request);
  },
};
