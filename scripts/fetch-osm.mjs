// Downloads runs (piste:type=downhill), lifts (aerialway) and ski-area outlines from OpenStreetMap via Overpass
// for Les Sybelles, plus a few famous French runs used for comparison. Writes cache/osm.json and cache/famous-osm.json.
// Public Overpass servers are often overloaded (502/504, especially from GitHub's runners): every server is tried in
// several rounds with pauses; if everything fails, the previous extract in cache/ is kept (the famous runs are optional).
// Usage: node scripts/fetch-osm.mjs
import fs from 'node:fs';
import { BBOX, FAMOUS } from './config.mjs';

const EP = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
const sleep = ms => new Promise(r => setTimeout(r, ms));
// Never go back in time: some mirrors lag by months. An answer older than the published data is refused.
const published = (() => { try { return JSON.parse(fs.readFileSync('data/quality.json')).osmTimestamp || ''; } catch { return ''; } })();
const fresh = j => !published || (j.osm3s?.timestamp_osm_base || '') >= published;
async function overpass(q, rounds = 3) {
  for (let k = 0; k < rounds; k++) {
    for (const ep of EP) {
      try {
        const r = await fetch(ep, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'sybelles-pistes (open data pipeline)' }, signal: AbortSignal.timeout(200000) });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const j = await r.json(); if (!j.elements?.length) throw new Error('empty');
        if (!fresh(j)) throw new Error('stale mirror (' + j.osm3s?.timestamp_osm_base + ' < ' + published + ')');
        console.log('  from', ep, 'OSM timestamp', j.osm3s?.timestamp_osm_base);
        return j;
      } catch (e) { console.log('  overpass failed at', ep, e.message); }
    }
    if (k < rounds - 1) { console.log('  all servers failed, retrying in', 30 * (k + 1), 's'); await sleep(30000 * (k + 1)); }
  }
  return null;
}
fs.mkdirSync('cache', { recursive: true }); fs.rmSync('cache/skip', { force: true });
const b = `${BBOX.s},${BBOX.w},${BBOX.n},${BBOX.e}`;
const main = await overpass(`[out:json][timeout:180];(way["piste:type"="downhill"](${b});way["aerialway"](${b});way["landuse"="winter_sports"](${b});relation["landuse"="winter_sports"](${b}););out body geom;`);
if (main) { fs.writeFileSync('cache/osm.json', JSON.stringify(main)); console.log('Sybelles:', main.elements.length, 'elements'); }
else if (fs.existsSync('cache/osm.json') && fresh(JSON.parse(fs.readFileSync('cache/osm.json')))) console.log('::warning::Overpass unavailable: keeping the previous OSM extract');
else { console.log('::warning::no OSM extract newer than the published data: skipping the build'); fs.writeFileSync('cache/skip', '1'); process.exit(0); }

const parts = FAMOUS.map(f => `way["piste:type"="downhill"]["name"~"${f.match}",i](${f.bbox.join(',')});`).join('');
const fam = await overpass(`[out:json][timeout:120];(${parts});out body geom;`, 2);
if (fam) { fs.writeFileSync('cache/famous-osm.json', JSON.stringify(fam)); console.log('famous runs:', fam.elements.length, 'ways'); }
else console.log('::warning::famous runs not refreshed (Overpass unavailable): the build keeps the previous ones');
