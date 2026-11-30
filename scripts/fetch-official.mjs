// Official run list of Les Sybelles: the Lumiplan interactive map embedded on sybelles.ski
// (https://www.sybelles.ski/skier-aux-sybelles/plan-des-pistes/). Used as the reference for which runs exist, their
// official names and colours, and the GPS line of runs that OpenStreetMap lacks. Data © Les Sybelles / Lumiplan.
// Writes data/sources/official.json (a small subset, kept in the repo so builds are reproducible).
// If the download fails, the previous snapshot is kept.
import fs from 'node:fs';

const MAP = 'les-sybelles';
const API = 'https://public.lumiplay.link/interactive-map/v1/map';
const OUT = 'data/sources/official.json';
const KEEP_TYPES = new Set(['DOWNHILL_SKIING', 'BOARDERCROSS', 'SNOWPARK']);
const COL = { GREEN: 'green', BLUE: 'blue', RED: 'red', BLACK: 'black' };
try {
  const meta = await (await fetch(`${API}/name/${MAP}`)).json();
  const id = meta.id || meta.uuid || meta.mapId;
  if (!id) throw new Error('no map id in ' + JSON.stringify(meta).slice(0, 200));
  const r = await fetch(`${API}/${id}/staticPoiData?lang=fr`); if (!r.ok) throw new Error('HTTP ' + r.status);
  const s = await r.json();
  const items = s.items.map(i => i.data);
  const trails = items.filter(d => d.type === 'TRAIL' && KEEP_TYPES.has(d.trailType) && COL[d.trailLevel]).map(d => ({
    id: d.id, name: d.name.trim(), colour: COL[d.trailLevel], type: d.trailType,
    paths: (d.gps?.paths || []).map(p => ({ a: p.startNodeId, b: p.endNodeId, pts: p.points.map(([lon, lat]) => [+lon.toFixed(6), +lat.toFixed(6)]) })),
  }));
  const lifts = items.filter(d => d.type === 'LIFT').map(d => ({ id: d.id, name: d.name.trim(), paths: (d.gps?.paths || []).map(p => p.points.map(([lon, lat]) => [+lon.toFixed(6), +lat.toFixed(6)])) }));
  if (trails.length < 80) throw new Error('only ' + trails.length + ' trails');
  fs.mkdirSync('data/sources', { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify({ fetched: new Date().toISOString(), source: 'https://www.sybelles.ski/skier-aux-sybelles/plan-des-pistes/ (Lumiplan)', trails, lifts }));
  console.log('official:', trails.length, 'runs,', trails.filter(t => t.paths.length).length, 'with GPS,', lifts.length, 'lifts');
} catch (e) {
  console.log(`::warning::official run list not refreshed (${e.message}); keeping ${fs.existsSync(OUT) ? 'the previous snapshot' : 'nothing'}`);
}
