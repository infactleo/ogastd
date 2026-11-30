// GET /api/stats - the live numbers on the website's home page: players in the game right now and visits
// today / this week / all time.
//
// Players and all-time visits: Roblox's public games API (the same numbers as the game's Roblox page).
// Today / this week: the all-time count minus the count at the start of the day (UTC) / 7 days ago. Those
// start-of-day counts are written by the game itself (lobby ServerScriptService.SiteStatsService) into DataStore
// "SiteStats_v1", key "visits_YYYY-MM-DD", and read here through Open Cloud with the same ROBLOX_API_KEY as
// /api/codes (Data Stores, Read Entry). Until 7 days of counts exist, "week" counts from the oldest day there is
// ("weekSince"). Without the key, today / week are null and the page shows a dash.
//
// ?raw=1 -> only { visits, playing } (what SiteStatsService asks for; the game can't call Roblox's web APIs itself).

const UNIVERSE = '10779019785';
const STORE = 'SiteStats_v1';
const ENTRY = (key) =>
  `https://apis.roblox.com/datastores/v1/universes/${UNIVERSE}/standard-datastores/datastore/entries/entry` +
  `?datastoreName=${encodeURIComponent(STORE)}&entryKey=${encodeURIComponent(key)}`;

async function readGame() {
  const res = await fetch(`https://games.roblox.com/v1/games?universeIds=${UNIVERSE}`);
  if (!res.ok) throw new Error(`games ${res.status}`);
  const j = await res.json();
  const g = j && j.data && j.data[0];
  if (!g) throw new Error('no game');
  return { playing: Number(g.playing) || 0, visits: Number(g.visits) || 0 };
}

const dayKey = (t) => 'visits_' + new Date(t).toISOString().slice(0, 10);

// the all-time visit count the game saved at the start of that UTC day, or null
async function readSnap(apiKey, t) {
  const res = await fetch(ENTRY(dayKey(t)), { headers: { 'x-api-key': apiKey } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${STORE} ${res.status}`);
  const v = await res.json();
  const n = Number(typeof v === 'object' && v ? v.Visits : v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

module.exports = async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  try {
    const raw = new URL(req.url || '/', 'http://x').searchParams.get('raw');
    const g = await readGame();
    if (raw) {
      res.setHeader('Cache-Control', 'no-store');
      res.statusCode = 200;
      res.end(JSON.stringify(g));
      return;
    }
    let today = null;
    let week = null;
    let weekSince = null;
    const apiKey = process.env.ROBLOX_API_KEY;
    if (apiKey) {
      const DAY = 864e5;
      const now = new Date();
      const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
      // today, then 7..1 days ago (the oldest one there is counts for the week)
      const days = [0, 7, 6, 5, 4, 3, 2, 1].map((d) => start - d * DAY);
      const snaps = await Promise.all(days.map((t) => readSnap(apiKey, t).catch(() => null)));
      if (snaps[0] != null) today = Math.max(0, g.visits - snaps[0]);
      for (let i = 1; i < days.length; i++) {
        if (snaps[i] != null) {
          week = Math.max(0, g.visits - snaps[i]);
          weekSince = i === 1 ? null : new Date(days[i]).toISOString().slice(0, 10);
          break;
        }
      }
      if (week == null && today != null) {
        week = today;
        weekSince = new Date(start).toISOString().slice(0, 10);
      }
    }
    res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
    res.statusCode = 200;
    res.end(JSON.stringify({ live: true, checked: new Date().toISOString(), ...g, today, week, weekSince }));
  } catch (err) {
    res.statusCode = 502;
    res.end(JSON.stringify({ error: String((err && err.message) || err).slice(0, 80) }));
  }
};
