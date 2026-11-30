// GET /api/codes - the game's LIVE code list for the website's Codes page, so a code that was expired in the Admin
// Panel moves to "Expired codes" and a new code shows up (with a NEW tag) without rebuilding the site.
//
// Where it reads: the same place the game does - DataStore "Codes_v1", key "all" (the lobby's CodeStore) and
// DataStore "LikeGoal_v1", key "state" (the highest like count that ever unlocked a code) - through Roblox Open Cloud,
// plus the game's like count from the public games API.
//
// Setup (once): Roblox Creator Dashboard > Open Cloud > API Keys > Create API Key: add the "Data Stores" (standard)
// API system, pick the Anime Star Tower Defense experience, operation "Read Entry" only; Accepted IP Addresses 0.0.0.0/0.
// Then Vercel > this project > Settings > Environment Variables: ROBLOX_API_KEY = that key, and redeploy.
// Without the key this answers 503 and the page keeps showing the list the site was built with.
//
// Never sent to the browser: tester-only codes, the text of a like-goal code that is still locked, who made or
// expired a code.

const UNIVERSE = '10779019785';
const ENTRY = (store, key) =>
  `https://apis.roblox.com/datastores/v1/universes/${UNIVERSE}/standard-datastores/datastore/entries/entry` +
  `?datastoreName=${encodeURIComponent(store)}&entryKey=${encodeURIComponent(key)}`;

// store times are os.time() seconds (ms tolerated) -> "YYYY-MM-DD"
function day(t) {
  const n = Number(t);
  if (!n) return null;
  return new Date(n > 1e11 ? n : n * 1000).toISOString().slice(0, 10);
}

// the store's reward shape (CodeRewards) -> the page's: Mounts / Emotes / Passes as lists
function rewards(r) {
  const out = {};
  if (!r || typeof r !== 'object') return out;
  for (const k of ['Gems', 'Gold', 'StarPassTiers', 'PlayerXP']) if (Number(r[k]) > 0) out[k] = Math.floor(Number(r[k]));
  for (const k of ['Units', 'Skins']) {
    if (r[k] && typeof r[k] === 'object') {
      const m = {};
      for (const [id, n] of Object.entries(r[k])) if (Number(n) > 0) m[id] = Math.floor(Number(n));
      if (Object.keys(m).length) out[k] = m;
    }
  }
  for (const k of ['Mounts', 'Emotes', 'Passes']) {
    const v = r[k];
    const list = Array.isArray(v) ? v : v && typeof v === 'object' ? Object.keys(v).filter((id) => v[id]) : [];
    if (list.length) out[k] = list.map(String);
  }
  return out;
}

async function readEntry(key, store, entry) {
  const res = await fetch(ENTRY(store, entry), { headers: { 'x-api-key': key } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${store} ${res.status}`);
  return res.json();
}

async function readLikes() {
  try {
    const res = await fetch(`https://games.roblox.com/v1/games/votes?universeIds=${UNIVERSE}`);
    if (!res.ok) return null;
    const j = await res.json();
    const n = j && j.data && j.data[0] && Number(j.data[0].upVotes);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

module.exports = async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  const key = process.env.ROBLOX_API_KEY;
  if (!key) {
    res.statusCode = 503;
    res.end(JSON.stringify({ error: 'not set up' }));
    return;
  }
  try {
    const [doc, state, fetched] = await Promise.all([
      readEntry(key, 'Codes_v1', 'all'),
      readEntry(key, 'LikeGoal_v1', 'state').catch(() => null),
      readLikes(),
    ]);
    if (!doc || typeof doc.Codes !== 'object') throw new Error('no code list');
    // like-goal codes stay open once opened (the game's LikeGoal.Unlocked: the highest count that ever unlocked one)
    const unlocked = Math.max(fetched || 0, Number(state && state.Manual) || 0, Number(state && state.Highest) || 0);
    const active = [];
    const expired = [];
    const goals = [];
    for (const r of Object.values(doc.Codes)) {
      if (!r || typeof r.Code !== 'string' || r.TesterOnly) continue;
      if (Number(r.Likes) > 0) {
        if (r.Active === false) continue;
        const likes = Number(r.Likes);
        goals.push(likes <= unlocked ? { likes, c: r.Code, r: rewards(r.Rewards) } : { likes, r: rewards(r.Rewards) });
      } else if (r.Active) {
        active.push({ c: r.Code, r: rewards(r.Rewards), at: day(r.CreatedAt) });
      } else {
        expired.push({ c: r.Code, r: rewards(r.Rewards), at: day(r.CreatedAt), gone: day(r.ExpiredAt) });
      }
    }
    active.sort((a, b) => String(b.at).localeCompare(String(a.at)));
    expired.sort((a, b) => String(b.gone || b.at).localeCompare(String(a.gone || a.at)));
    goals.sort((a, b) => a.likes - b.likes);
    res.setHeader('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=600');
    res.statusCode = 200;
    res.end(JSON.stringify({ live: true, checked: new Date().toISOString(), likes: fetched ?? unlocked, active, expired, goals }));
  } catch (err) {
    res.statusCode = 502;
    res.end(JSON.stringify({ error: String(err && err.message || err).slice(0, 80) }));
  }
};
