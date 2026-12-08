> **Moved.** This site is now part of [alps-snow](https://hlantuit.github.io/alps-snow/) (https://hlantuit.github.io/alps-snow/les-sybelles/pistes/); this repository only redirects there and is no longer updated. The code and data carry on in https://github.com/hlantuit/alps-snow.

# Sybelles — les pistes en chiffres

Every ski run of **Les Sybelles** (Le Corbier, La Toussuire, Les Bottières, Saint-Jean-d'Arves, Saint-Sorlin-d'Arves,
Saint-Colomban-des-Villards), measured from open data: length, vertical drop, slope (mean, steepest 50/100 m,
histogram), profile, sun by month and hour, snow reliability, spring melt-out, a slope-based difficulty index,
lifts, rankings, route records (longest descent, biggest drop, tours) and a route planner.

Site: https://hlantuit.github.io/sybelles-pistes/ — sister site: https://hlantuit.github.io/corbier-meteo/

## Data
- Official run list (names, colours, which runs exist): sybelles.ski interactive map (Lumiplan), © Les Sybelles.
- Runs, lifts, ski-area outlines: © OpenStreetMap contributors (ODbL), via Overpass.
- Terrain: IGN LiDAR HD terrain model (RGE ALTI where missing), Géoplateforme WMS-R, Etalab Open Licence.
- Snow melt-out: Copernicus Sentinel-2 L2A scene classification (Earth Search, AWS open data).

## Update the data
```
npm install
node scripts/fetch-official.mjs # official run list -> data/sources/official.json
node scripts/fetch-osm.mjs     # OSM -> cache/osm.json
node scripts/meltout.mjs       # optional, slow (~20 min): Sentinel-2 -> data/meltout.json
node scripts/build.mjs         # IGN terrain (cached in cache/dem) + statistics -> data/*.json
sh scripts/bump-version.sh     # new ?v= stamp so browsers reload code and data
node tests/run.mjs . shots     # offline render test, every page FR + EN; expect ERRORS/MISSES empty
```
A GitHub Action (`.github/workflows/update-data.yml`) does this on the 3rd of every month.
