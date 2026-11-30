// Downloads runs (piste:type=downhill), lifts (aerialway) and ski-area outlines from OpenStreetMap via Overpass
// for Les Sybelles, plus a few famous French runs used for comparison. Writes cache/osm.json and cache/famous-osm.json.
// Usage: node scripts/fetch-osm.mjs
import fs from 'node:fs';
import { BBOX, FAMOUS } from './config.mjs';

const EP = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
async function overpass(q) {
  for (const ep of EP) {
    try {
      const r = await fetch(ep, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'sybelles-pistes (open data pipeline)' } });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json(); if (!j.elements?.length) throw new Error('empty');
      return j;
    } catch (e) { console.log('overpass failed at', ep, e.message); }
  }
  throw new Error('all Overpass endpoints failed');
}
const b = `${BBOX.s},${BBOX.w},${BBOX.n},${BBOX.e}`;
fs.mkdirSync('cache', { recursive: true });
const main = await overpass(`[out:json][timeout:180];(way["piste:type"="downhill"](${b});way["aerialway"](${b});way["landuse"="winter_sports"](${b});relation["landuse"="winter_sports"](${b}););out body geom;`);
fs.writeFileSync('cache/osm.json', JSON.stringify(main));
console.log('Sybelles:', main.elements.length, 'elements, OSM timestamp', main.osm3s?.timestamp_osm_base);

const parts = FAMOUS.map(f => `way["piste:type"="downhill"]["name"~"${f.match}",i](${f.bbox.join(',')});`).join('');
const fam = await overpass(`[out:json][timeout:120];(${parts});out body geom;`);
fs.writeFileSync('cache/famous-osm.json', JSON.stringify(fam));
console.log('famous runs:', fam.elements.length, 'ways');
