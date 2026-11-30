// Usual spring melt-out date of each run from Sentinel-2 L2A scene classification (SCL, 20 m), springs 2019–2026.
// Free data: Element 84 Earth Search STAC (AWS open data, no account). Needs data/pistes.geojson (node scripts/build.mjs).
// Writes data/meltout.json; re-run node scripts/build.mjs afterwards to merge it into runs.json.
// Method: for every clear scene (≥ 60 % of the run's points cloud-free) the share of the run's points classed "snow"
// (SCL 11). Melt-out = midpoint between the last scene with ≥ 50 % snow and the next scene with < 50 %, after which
// no scene shows ≥ 50 % again. The usual date = median over the years.
import fs from 'node:fs';
import { fromUrl } from 'geotiff';
import { hav } from './lib/geo.mjs';

const YEARS = (process.env.YEARS || '2019,2020,2021,2022,2023,2024,2025,2026').split(',').map(Number);
const TILE = '31TGL';
const geo = JSON.parse(fs.readFileSync('data/pistes.geojson'));
const cacheF = 'cache/meltout-scenes.json'; const cache = fs.existsSync(cacheF) ? JSON.parse(fs.readFileSync(cacheF)) : {};

// lon/lat -> UTM zone 31N (EPSG:32631)
function utm31(lon, lat) {
  const a = 6378137, f = 1 / 298.257223563, k0 = 0.9996, e2 = f * (2 - f), ep2 = e2 / (1 - e2);
  const phi = lat * Math.PI / 180, lam = (lon - 3) * Math.PI / 180;
  const N = a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2), T = Math.tan(phi) ** 2, C = ep2 * Math.cos(phi) ** 2, A = Math.cos(phi) * lam;
  const M = a * ((1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * phi - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * phi) + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * phi) - (35 * e2 ** 3 / 3072) * Math.sin(6 * phi));
  const x = k0 * N * (A + (1 - T + C) * A ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * ep2) * A ** 5 / 120) + 500000;
  const y = k0 * (M + N * Math.tan(phi) * (A * A / 2 + (5 - T + 9 * C + 4 * C * C) * A ** 4 / 24 + (61 - 58 * T + T * T + 600 * C - 330 * ep2) * A ** 6 / 720));
  return [x, y];
}
// sample points every 20 m along each run
const pts = {}; let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
for (const f of geo.features) {
  if (f.properties.l) continue; const arr = [];
  for (const line of f.geometry.coordinates) for (let i = 1; i < line.length; i++) { const L = hav(line[i - 1], line[i]); const n = Math.max(1, Math.round(L / 20)); for (let k = 0; k < n; k++) { const t = k / n; arr.push(utm31(line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t)); } }
  arr.forEach(([x, y]) => { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); });
  pts[f.properties.id] = arr;
}
console.log('runs', Object.keys(pts).length, 'window', Math.round((maxX - minX) / 1000), '×', Math.round((maxY - minY) / 1000), 'km');

async function search(y) {
  const body = { collections: ['sentinel-2-l2a'], intersects: { type: 'Point', coordinates: [6.25, 45.24] }, datetime: `${y}-03-10T00:00:00Z/${y}-07-20T00:00:00Z`, limit: 200, query: { 'eo:cloud_cover': { lt: 80 }, 'grid:code': { eq: 'MGRS-' + TILE } } };
  const r = await fetch('https://earth-search.aws.element84.com/v1/search', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json(); return (j.features || []).filter(f => f.assets?.scl?.href).map(f => ({ id: f.id, date: f.properties.datetime.slice(0, 10), href: f.assets.scl.href }));
}
async function readScene(s) {
  const tif = await fromUrl(s.href); const img = await tif.getImage();
  const [ox, , , oy] = img.getBoundingBox(); const [rx, ry] = img.getResolution(); // ry < 0
  const x0 = Math.floor((minX - 40 - ox) / rx), x1 = Math.ceil((maxX + 40 - ox) / rx), y0 = Math.floor((maxY + 40 - oy) / ry), y1 = Math.ceil((minY - 40 - oy) / ry);
  const W = x1 - x0, H = y1 - y0; const [band] = await img.readRasters({ window: [x0, y0, x1, y1] });
  const out = {};
  for (const [id, arr] of Object.entries(pts)) {
    let snow = 0, clear = 0;
    for (const [x, y] of arr) { const i = Math.floor((x - ox) / rx) - x0, j = Math.floor((y - oy) / ry) - y0; if (i < 0 || j < 0 || i >= W || j >= H) continue; const c = band[j * W + i]; if (c === 11) { snow++; clear++; } else if (c >= 4 && c <= 7 || c === 2) clear++; }
    out[id] = clear / arr.length >= 0.6 ? Math.round(snow / clear * 100) : null;
  }
  return out;
}
const doy = d => Math.round((Date.parse(d) - Date.parse(d.slice(0, 4) + '-01-01')) / 864e5) + 1;
const result = {};
for (const y of YEARS) {
  const scenes = (await search(y)).sort((a, b) => a.date.localeCompare(b.date));
  console.log(y, scenes.length, 'scenes');
  for (const s of scenes) {
    if (cache[s.id]) continue;
    try { cache[s.id] = { date: s.date, v: await readScene(s) }; } catch (e) { console.log('  failed', s.id, e.message); continue; }
    fs.mkdirSync('cache', { recursive: true }); fs.writeFileSync(cacheF, JSON.stringify(cache));
  }
  const obs = scenes.map(s => cache[s.id]).filter(Boolean).sort((a, b) => a.date.localeCompare(b.date));
  for (const id of Object.keys(pts)) {
    const series = obs.map(o => [o.date, o.v[id]]).filter(([, v]) => v !== null && v !== undefined);
    if (series.length < 4 || series[0][1] < 50) continue; // must start snow-covered
    let lastSnow = -1; series.forEach(([, v], i) => { if (v >= 50) lastSnow = i; });
    if (lastSnow === series.length - 1) continue; // never melted inside the window
    const a = doy(series[lastSnow][0]), b = doy(series[lastSnow + 1][0]);
    if (b - a > 30) continue; // gap too long to date it
    (result[id] ??= {})[y] = Math.round((a + b) / 2);
  }
}
const runs = {};
for (const [id, yrs] of Object.entries(result)) { const v = Object.values(yrs).sort((a, b) => a - b); if (v.length < 3) continue; runs[id] = { doy: v[Math.floor(v.length / 2)], min: v[0], max: v.at(-1), n: v.length, years: yrs }; }
fs.writeFileSync('data/meltout.json', JSON.stringify({ built: new Date().toISOString(), tile: TILE, years: YEARS, runs }));
console.log('melt-out dated for', Object.keys(runs).length, 'runs');
