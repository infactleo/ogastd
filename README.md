# Anime Star Tower Defense Wiki

The wiki for **Anime Star Tower Defense** on Roblox: units, banners, story worlds, trials, shop, codes and a tier list maker. Pictures and numbers come from the game's own files.

Live at https://ogastd.com

## Website visitor stats

The home page shows people on the site now and visits today / this week / this year / all time, counted by
`api/visits.js`. It needs a small Redis store, connected once: Vercel > this project > Storage > Create Database >
Upstash (Redis, free plan) > connect it to this project, then redeploy. Until then the strip stays hidden.
