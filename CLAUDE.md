> **Moved.** This site is now part of [alps-snow](https://hlantuit.github.io/alps-snow/) (https://hlantuit.github.io/alps-snow/les-sybelles/pistes/); this repository only redirects there and is no longer updated. The code and data carry on in https://github.com/hlantuit/alps-snow.

# CLAUDE.md — Sybelles, les pistes en chiffres

Static site (GitHub Pages, branch `main`, root, no build step) with statistics for every ski run of Les Sybelles.
Repo `hlantuit/sybelles-pistes`; sister project `corbier-meteo` (same owner, same dark alpine look; do not edit it).
Owner: a scientist; answers short, in English; FR is the site default, EN via toggle (`assets/js/i18n.js`, strings as `L('fr','en')`).

## Rules
1. `git pull --rebase` before starting and before every push (a monthly bot commits `data/`).
2. After changing `assets/`, `index.html` or `data/`: `sh scripts/bump-version.sh` (stamps `?v=` on CSS/JS/import map and the `data-version` meta used for JSON fetches).
3. `node --check` on every changed `.js`/`.mjs`, then `node tests/run.mjs . shots` (offline; expect ERRORS and MISSES empty apart from SwiftShader "GPU stall" warnings), then check the live site (`LIVE=https://hlantuit.github.io/sybelles-pistes/index.html node tests/run.mjs . shots`).
4. Free and open data only. No AI-looking figures: plain journal-like D3 charts, dark palette. Quiet race-board touches (bibs, gate flags, timing numerals, INT split marks) — keep them subtle.
5. Friendly for ordinary skiers: every number has a plain-language reading (`data.js` `summary`, `slopeFeel`).

## Pipeline (`scripts/`)
- `config.mjs`: area box, resorts (reference + front-de-neige points), famous comparison runs, speeds, snapping distances.
- `fetch-osm.mjs`: Overpass → `cache/osm.json` (runs, lifts, landuse=winter_sports) and `cache/famous-osm.json`.
- `build.mjs`: removes Alpe d'Huez / Albiez by their OSM outlines; splits ways at shared nodes; snaps loose ends ≤ 25 m;
  links lift stations to runs ≤ 80 m; orients pieces downhill by DEM; groups touching pieces with the same name+difficulty
  into runs (main path = longest downhill path); stats along the run every 5 m on the LiDAR HD DEM (≈ 1.8 m; slope = along-run
  gradient over ±10 m, so roads across steep slopes stay gentle); sun with 72-direction horizons from a 30 m DEM (9 km);
  difficulty index from 0.65·steepest100 + 0.35·p90, calibrated green≈2 blue≈4 red≈6 black≈7.5 (`SCORE_STOPS`, `COLOUR_RANGE`);
  graph (nodes, edges [a,b,kind 0 run/1 lift/2 walk, ref, len, time, rank]) → routes (longest, most drop, per colour cap,
  village routes, tours via brute-force order of villages). Outputs `data/runs.json, profiles.json, graph.json, routes.json,
  famous.json, quality.json, pistes.geojson, lifts.geojson`.
- `meltout.mjs`: Sentinel-2 SCL (tile 31TGL) springs 2019–2026 → `data/meltout.json`; merged by `build.mjs` (run build after it).
- `lib/geo.mjs`: TIFF reader (from corbier-meteo), tiled DEM with LiDAR → RGE ALTI fallback (cached in `cache/dem`), sun position.

## Site (`assets/js`)
`app.js` router + pages (#/ map, #/piste/<id>, #/classements, #/itineraires (+ client planner on graph.json), #/stations,
#/comparer, #/trouver, #/methode), `map.js` (MapLibre, IGN DEM decoded in browser, LiDAR shading), `charts.js` (D3),
`data.js` (loading, plain-language text, similarity), `i18n.js`. Vendor: maplibre-gl 5.24.1, d3 v7.

## Official run list (since 30 Nov 2026)
`scripts/fetch-official.mjs` reads the Lumiplan interactive map embedded on sybelles.ski (owner's OK to use it) into
`data/sources/official.json`. `build.mjs` step 1b keeps only OSM ways that match an official run (same name within 1.5 km,
else GPS line overlap ≥ 50 %, else all name words + colour), renames/recolours them officially (Haut/Bas halves merged
when one OSM way spans both), adds official runs missing from OSM from their GPS line (`official: 'line'`), and lists the
rest (`quality.official`). Debug a match with `DBG='name regex' node scripts/build.mjs`. Data © Les Sybelles / Lumiplan.

## Known limits
Off-piste routes (freeride) and the Col du Glandon runs are excluded on purpose (`config.mjs` EXCLUDE_*; owner: nobody uses Col du Glandon).
OSM coverage ≈ 145 named runs (resorts advertise more). Loose run ends are listed on the Method page and flagged
"connexion incertaine", never as dead ends. Saint-Colomban is not reached by the tours (OSM link gaps). No opening info.
