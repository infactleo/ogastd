// GET /api/visits?id=<this browser's id>[&new=1] - the website's own visitor numbers for the home page: people on the
// site right now and visits today / this week / this year / all time.
//
// - "On the site now": browsers that pinged in the last 2.5 minutes (the page pings once a minute while it's on screen).
// - A visit = one browser session (the page sends new=1 once per session). Days, weeks (ISO, Monday first) and years
//   are UTC.
//
// Storage: Upstash Redis (free tier is plenty). Setup, once: Vercel > this project > Storage > Create / Connect >
// Upstash Redis (or Marketplace > Upstash > Redis) > connect it to this project, then redeploy. That adds the env vars
// KV_REST_API_URL + KV_REST_API_TOKEN (UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN also work).
// Without them this answers 503 and the page shows dashes.

const ONLINE_SECONDS = 150;

function redisEnv() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url: url.replace(/\/+$/, ''), token } : null;
}

async function pipeline(env, commands) {
  const res = await fetch(`${env.url}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(commands),
  });
  if (!res.ok) throw new Error(`redis ${res.status}`);
  const out = await res.json();
  return out.map((r) => (r && r.error ? null : r && r.result));
}

// ISO week key, e.g. 2026-W49
function isoWeek(d) {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const year = t.getUTCFullYear();
  const week = Math.ceil(((t - Date.UTC(year, 0, 1)) / 864e5 + 1) / 7);
  return `${year}-W${String(week).padStart(2, '0')}`;
}

module.exports = async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  const env = redisEnv();
  if (!env) {
    res.statusCode = 503;
    res.end(JSON.stringify({ error: 'not set up' }));
    return;
  }
  try {
    const q = new URL(req.url || '/', 'http://x').searchParams;
    const id = String(q.get('id') || '').toLowerCase();
    const isNew = q.get('new') === '1';
    const now = new Date();
    const sec = Math.floor(now.getTime() / 1000);
    const day = `v:day:${now.toISOString().slice(0, 10)}`;
    const week = `v:week:${isoWeek(now)}`;
    const year = `v:year:${now.getUTCFullYear()}`;
    const cmds = [];
    const validId = /^[a-z0-9]{8,40}$/.test(id);
    if (validId) cmds.push(['ZADD', 'v:online', String(sec), id]);
    if (validId && isNew) {
      cmds.push(['INCR', 'v:total'], ['INCR', day], ['EXPIRE', day, String(40 * 86400)],
        ['INCR', week], ['EXPIRE', week, String(20 * 86400)], ['INCR', year],
        ['ZREMRANGEBYSCORE', 'v:online', '0', String(sec - ONLINE_SECONDS)]);
    }
    const first = cmds.length;
    cmds.push(['ZCOUNT', 'v:online', String(sec - ONLINE_SECONDS), '+inf'], ['MGET', day, week, year, 'v:total']);
    const r = await pipeline(env, cmds);
    const m = Array.isArray(r[first + 1]) ? r[first + 1] : [];
    const n = (v) => (v == null ? 0 : Number(v) || 0);
    res.statusCode = 200;
    res.end(JSON.stringify({
      live: true,
      online: n(r[first]),
      today: n(m[0]),
      week: n(m[1]),
      year: n(m[2]),
      total: n(m[3]),
    }));
  } catch (err) {
    res.statusCode = 502;
    res.end(JSON.stringify({ error: String((err && err.message) || err).slice(0, 80) }));
  }
};
