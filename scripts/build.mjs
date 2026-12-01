// Builds every statistic of the site from cache/osm.json (OpenStreetMap) and the IGN RGE ALTI (fetched and cached in
// cache/dem). Writes data/*.json. Usage: node scripts/fetch-osm.mjs && node scripts/build.mjs
import fs from 'node:fs';
import { EXCLUDE_DIFFICULTY, EXCLUDE_NAMES, BBOX, KEEP, OTHER_AREAS, RESORTS, FAMOUS, COLOUR, RANK, SNAP_M, LIFT_SNAP_M, STEP_M, DEM_RES, COARSE_RES, HORIZON_KM, SKI_SPEED, LIFT_SPEED, LIFT_WAIT_S } from './config.mjs';
import { hav, localFrame, tiledDem, sunPos, writeJSON, D2R, R2D, LIDAR, RGEALTI } from './lib/geo.mjs';

const t0 = Date.now(); const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)} s]`, ...a);
const osm = JSON.parse(fs.readFileSync('cache/osm.json'));
const famousOsm = fs.existsSync('cache/famous-osm.json') ? JSON.parse(fs.readFileSync('cache/famous-osm.json')) : { elements: [] };
const LF = localFrame(6.25, 45.24);
const r1 = x => Math.round(x * 10) / 10, r0 = Math.round, r5 = x => Math.round(x * 1e5) / 1e5;

// ---------- 1. select elements ----------
const inRing = (p, r) => { let c = false; for (let i = 0, k = r.length - 1; i < r.length; k = i++) { const a = r[i], b = r[k]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
const ringsOf = e => (e.type === 'way' ? [e.geometry] : (e.members || []).filter(m => m.role === 'outer' && m.geometry).map(m => m.geometry)).map(g => g.map(p => [p.lon, p.lat]));
const others = osm.elements.filter(e => e.tags?.landuse === 'winter_sports' && OTHER_AREAS.test(e.tags.name || '')).flatMap(ringsOf);
const coordsOf = e => e.geometry.map(p => [r5(p.lon), r5(p.lat)]);
const mid = c => c[Math.floor(c.length / 2)];
const inside = c => { const m = mid(c); return m[1] > KEEP.s && m[0] < KEEP.e && !others.some(r => inRing(m, r)); };
const ways = [], areas = [], lifts = [];
for (const e of osm.elements) {
  if (e.type !== 'way' || !e.geometry || !e.tags) continue;
  const c = coordsOf(e); if (!inside(c)) continue;
  if (e.tags['piste:type'] === 'downhill') {
    if (EXCLUDE_DIFFICULTY.has(e.tags['piste:difficulty']) || EXCLUDE_NAMES.test(e.tags.name || e.tags['piste:name'] || '')) continue;
    const closed = e.nodes[0] === e.nodes.at(-1);
    const d = e.tags['piste:difficulty'] || '';
    const rec = { osm: e.id, name: (e.tags.name || e.tags['piste:name'] || '').trim(), d, colour: COLOUR[d] || 'unknown', coords: c, nodes: e.nodes, groomed: e.tags['piste:grooming'] || '', lit: e.tags.lit === 'yes' || e.tags['piste:lit'] === 'yes' };
    if (e.tags.area === 'yes' || (closed && e.tags.area !== 'no' && c.length > 4 && !e.tags.oneway)) areas.push(rec); else ways.push(rec);
  } else if (e.tags.aerialway && !['station', 'zip_line', 'goods', 'pylon'].includes(e.tags.aerialway) && e.nodes.length >= 2) {
    lifts.push({ osm: e.id, name: (e.tags.name || '').trim(), type: e.tags.aerialway, coords: c, nodes: e.nodes, dur: parseDur(e.tags['aerialway:duration']), cap: +e.tags['aerialway:capacity'] || null, seats: +e.tags['aerialway:occupancy'] || null, bubble: e.tags['aerialway:bubble'] === 'yes', heated: e.tags['aerialway:heating'] === 'yes' });
  }
}
function parseDur(s) { if (!s) return null; const m = String(s).match(/^(\d+)(?::(\d+))?$/); if (!m) return null; return m[2] ? +m[1] * 60 + +m[2] : +m[1] * 60; }
log('pistes', ways.length, 'areas', areas.length, 'lifts', lifts.length);

// ---------- 1b. the official run list (sybelles.ski / Lumiplan) is the reference ----------
// OSM ways that match an official run (GPS line, or name when the official run has no line) take its name and colour;
// named OSM ways that match nothing are left out (not on the official map); official runs that OSM lacks are added from
// their official GPS line, or listed as "on the official map but not drawn" when they have none.
const OFFICIAL = fs.existsSync('data/sources/official.json') ? JSON.parse(fs.readFileSync('data/sources/official.json')) : null;
const officialReport = { dropped: [], added: [], missing: [], matched: 0 };
if (OFFICIAL) {
  const strip = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/['’ʼ.-]/g, ' ').replace(/\bp\s+tit\b/g, 'petit').replace(/\b(le|la|les|l|de|des|du|d|piste)\b/g, ' ').replace(/\s+/g, ' ').trim();
  const base = s => strip(s).replace(/\b(haut|bas|inferieur|superieur)\b/g, '').replace(/\b([a-z]{3,})s\b/g, '$1').replace(/\s+/g, ' ').trim();
  const SMALL = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'et', 'à', 'a']);
  const title = s => s.toLowerCase().split(/(\s+|-)/).map((w, i) => (i && SMALL.has(w) ? w : w.replace(/^(l'|d')?(\p{L})/u, (m, p, c) => (p ? p : '') + c.toUpperCase()))).join('').replace(/^(l'|d')(\p{L})/u, (m, p, c) => p.toUpperCase() + c.toUpperCase()).replace(/\bJ-n\b/, 'J.-N.').replace(/\bJ-p\b/, 'J.-P.');
  const O = OFFICIAL.trails.map(t => ({ ...t, pts: t.paths.flatMap(p => p.pts), b: base(t.name), title: title(t.name) }));
  const CELL = 40; const og = new Map(); const ok = (x, y) => `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`;
  O.forEach((t, ti) => t.pts.forEach(p => { const [x, y] = LF.fwd(...p); const k = ok(x, y); if (!og.has(k)) og.set(k, []); og.get(k).push([ti, x, y]); }));
  const nearOfficial = (p, R = 40) => { const [x, y] = LF.fwd(...p); const out = new Set(); const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [ti, X, Y] of og.get(`${cx + i},${cy + j}`) || []) if (Math.hypot(X - x, Y - y) <= R) out.add(ti); return out; };
  const dense = c => { const out = [c[0]]; for (let i = 1; i < c.length; i++) { const L = hav(c[i - 1], c[i]); const n = Math.max(1, Math.round(L / 10)); for (let k = 1; k <= n; k++) out.push([c[i - 1][0] + (c[i][0] - c[i - 1][0]) * k / n, c[i - 1][1] + (c[i][1] - c[i - 1][1]) * k / n]); } return out; };
  const keep = [];
  for (const w of ways) {
    const P = dense(w.coords); const cnt = new Map(); P.forEach(p => nearOfficial(p).forEach(ti => cnt.set(ti, (cnt.get(ti) || 0) + 1)));
    let best = -1, bs = 0; for (const [ti, c] of cnt) if (c / P.length > bs) { bs = c / P.length; best = ti; }
    // 1. same name, 2. GPS line, 3. official name containing every word of the OSM name (same colour).
    // Among same-name candidates: exact (with haut/bas) first, then those whose GPS line is under this way, then those
    // without a GPS line (a same-name run elsewhere in the area has a line, and it is not here), then same colour.
    const share = o => (cnt.get(O.indexOf(o)) || 0) / P.length;
    let t = null, sameBase = [];
    if (w.name) {
      const nb = base(w.name), ns = strip(w.name);
      sameBase = O.filter(o => o.b === nb);
      const rank = o => (strip(o.name) === ns ? 8 : 0) + (share(o) >= 0.2 ? 4 : 0) + (!o.pts.length ? 2 : 0) + (o.colour === w.colour ? 1 : 0);
      // a same-name run without an official line only counts when no official line runs under this piece
      const c = sameBase.filter(o => share(o) >= 0.2 || (!o.pts.length && bs < 0.5)).sort((a, b) => rank(b) - rank(a));
      const m = w.coords[Math.floor(w.coords.length / 2)];
      const nearby = o => !o.pts.length || o.pts.some(p => hav(p, m) < 1500); // a same-name run in another resort is not this one
      const exact = O.filter(o => strip(o.name) === ns && nearby(o));
      t = exact.length === 1 ? exact[0] : c[0] || null;
    }
    if (process.env.DBG && new RegExp(process.env.DBG, 'i').test(w.name)) console.log('DBG', w.name, base(w.name), sameBase.map(o => o.name + ':' + o.b + ':' + share(o).toFixed(2) + ':' + o.pts.length), t?.name, bs.toFixed(2), O[best]?.name);
    if (!t && bs >= 0.5) t = O[best];
    if (!t && w.name) { const tok = base(w.name).split(' ').filter(x => x && !/^\d+$/.test(x)); const c = O.filter(o => o.colour === w.colour && tok.length && tok.every(x => o.b.split(' ').includes(x))); if (c.length === 1) t = c[0]; }
    const len = P.length * 10;
    if (!t) { if (!w.name && len < 400) { keep.push(w); continue; } officialReport.dropped.push({ name: w.name || null, colour: w.colour, osm: w.osm, len }); continue; }
    // an OSM way without "haut"/"bas" in its name that stands for both official halves (it covers the other half's line,
    // or the halves have no line) keeps the shared name: "Boulevards", not "Boulevards Bas"
    // (only halves of the same colour: Chardon Haut is black and Chardon Bas red, they stay two runs)
    if (/\b(haut|bas)$/i.test(t.name) && t.colour !== w.colour) { const alt = O.find(o => o !== t && o.b === t.b && o.colour === w.colour && /\b(haut|bas)$/i.test(o.name)); if (alt) t = alt; }
    const halves = O.filter(o => o !== t && o.b === t.b && o.colour === t.colour && /\b(haut|bas)$/i.test(o.name) && /\b(haut|bas)$/i.test(t.name));
    const wHasHalf = /\b(haut|bas)\b/i.test(w.name || '');
    // OSM uses the plain name where the official map has Haut/Bas halves: every such OSM piece is the whole run
    const spans = !wHasHalf && halves.length > 0;
    if (spans) halves.forEach(o => { o.used = true; });
    w.name = spans ? title(t.name.replace(/\s+(haut|bas)$/i, '')) : t.title; w.colour = t.colour; w.d = { green: 'novice', blue: 'easy', red: 'intermediate', black: 'advanced' }[t.colour]; w.official = spans ? 'base-' + t.b : t.id; t.used = true; officialReport.matched++;
    keep.push(w);
  }
  ways.length = 0; ways.push(...keep);
  // official runs that the kept OSM ways do not cover: add their GPS line, or list them
  const osmPts = new Set(); const cellK = p => { const [x, y] = LF.fwd(...p); return ok(x, y); };
  ways.forEach(w => dense(w.coords).forEach(p => { const [x, y] = LF.fwd(...p); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) osmPts.add(`${Math.floor(x / CELL) + i},${Math.floor(y / CELL) + j}`); }));
  let synth = -1; const nodeOf = new Map(); const nid = key => { if (!nodeOf.has(key)) nodeOf.set(key, synth--); return nodeOf.get(key); };
  for (const t of O) {
    if (t.pts.length) {
      const covered = t.pts.filter(p => osmPts.has(cellK(p))).length / t.pts.length;
      if (covered >= 0.5) { t.used = true; continue; }
      for (const p of t.paths) { if (p.pts.length < 2) continue; const nodes = p.pts.map((_, i) => (i === 0 ? nid(p.a) : i === p.pts.length - 1 ? nid(p.b) : synth--));
        ways.push({ osm: null, source: 'lumiplan', name: t.title, d: { green: 'novice', blue: 'easy', red: 'intermediate', black: 'advanced' }[t.colour], colour: t.colour, coords: p.pts, nodes, groomed: 'classic', lit: false, official: t.id }); }
      t.used = true; officialReport.added.push({ name: t.title, colour: t.colour });
    } else if (!t.used) officialReport.missing.push({ name: t.title, colour: t.colour });
  }
  log('official: matched', officialReport.matched, 'OSM ways, dropped', officialReport.dropped.length, ', added', officialReport.added.length, 'runs from official GPS,', officialReport.missing.length, 'official runs not drawn');
} else log('::warning:: no official run list (data/sources/official.json): using OSM as is');

// ---------- 2. DEM ----------
const dem = tiledDem({ res: DEM_RES, size: 1000, cacheDir: 'cache/dem', layers: [LIDAR, RGEALTI] });
const coarse = tiledDem({ res: COARSE_RES, size: 1000, cacheDir: 'cache/dem' });
const famousWays = famousOsm.elements.filter(e => e.type === 'way' && e.geometry && e.tags.area !== 'yes' && e.nodes[0] !== e.nodes.at(-1)).map(e => ({ osm: e.id, name: e.tags.name, d: e.tags['piste:difficulty'] || '', coords: coordsOf(e), nodes: e.nodes }));
for (const w of [...ways, ...lifts, ...famousWays]) for (const [lon, lat] of w.coords) dem.want(lon, lat, 30);
// horizon DEM: the area plus HORIZON_KM all round
for (let lat = BBOX.s - 0.09; lat <= BBOX.n + 0.09; lat += 0.05) for (let lon = BBOX.w - 0.13; lon <= BBOX.e + 0.13; lon += 0.05) coarse.want(lon, lat);
log('fine DEM tiles', dem.count(), 'coarse', coarse.count());
await dem.load(log); await coarse.load(log);
const Z = (lon, lat) => { const z = dem.at(lon, lat); return Number.isFinite(z) ? z : coarse.at(lon, lat); };
log('DEM loaded');

// ---------- 3. network: junctions, snapping, lift links ----------
const parent = new Map(); const find = a => { while (parent.has(a) && parent.get(a) !== a) { const p = parent.get(a); parent.set(a, parent.get(p) ?? p); a = p; } return a; };
const union = (a, b) => { a = find(a); b = find(b); if (a !== b) parent.set(a, b); };
const nodeLL = new Map(); // node id -> [lon, lat]
ways.forEach(w => w.nodes.forEach((n, i) => nodeLL.set(n, w.coords[i])));
const useCount = new Map(); ways.forEach(w => new Set(w.nodes).forEach(n => useCount.set(n, (useCount.get(n) || 0) + 1)));
const split = new Set(); ways.forEach(w => { split.add(w.nodes[0]); split.add(w.nodes.at(-1)); w.nodes.forEach(n => { if (useCount.get(n) > 1) split.add(n); }); });
// spatial index of piste vertices
const CELL = 60; const grid = new Map(); const gk = (x, y) => `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`;
ways.forEach((w, wi) => w.coords.forEach((c, vi) => { const [x, y] = LF.fwd(...c); const k = gk(x, y); if (!grid.has(k)) grid.set(k, []); grid.get(k).push({ wi, vi, x, y }); }));
const near = (c, R, filter) => { const [x, y] = LF.fwd(...c); const out = []; const n = Math.ceil(R / CELL); const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL); for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) for (const v of grid.get(`${cx + i},${cy + j}`) || []) { const d = Math.hypot(v.x - x, v.y - y); if (d <= R && (!filter || filter(v))) out.push({ ...v, d }); } return out.sort((a, b) => a.d - b.d); };
// lift stations (bottom = lower end)
lifts.forEach((l, i) => {
  const za = Z(...l.coords[0]), zb = Z(...l.coords.at(-1));
  if (za > zb) { l.coords.reverse(); l.nodes.reverse(); }
  l.zb = Math.min(za, zb); l.zt = Math.max(za, zb); l.bottom = l.coords[0]; l.top = l.coords.at(-1);
  l.len = l.coords.slice(1).reduce((s, p, k) => s + hav(l.coords[k], p), 0);
  l.time = l.dur || l.len / (LIFT_SPEED[l.type] || 2.5);
  l.id = 'L' + i; l.nb = `${l.id}b`; l.nt = `${l.id}t`;
});
// snap loose piste ends to other pistes
const snaps = []; const loose = [];
const liftStations = lifts.flatMap(l => [l.bottom, l.top]);
ways.forEach((w, wi) => {
  for (const end of [0, w.nodes.length - 1]) {
    const n = w.nodes[end]; if (useCount.get(n) > 1) continue;
    const cand = near(w.coords[end], SNAP_M, v => v.wi !== wi)[0];
    if (cand) { const m = ways[cand.wi].nodes[cand.vi]; split.add(m); union(n, m); if (cand.d > 3) snaps.push({ at: w.coords[end], d: r0(cand.d), name: w.name }); continue; }
    const nearLift = liftStations.some(s => hav(s, w.coords[end]) <= LIFT_SNAP_M);
    loose.push({ node: n, at: w.coords[end], wi, nearLift });
  }
});
// lift links: nearest vertex of each piste way near a station
const walk = []; // {a, b, len}
lifts.forEach(l => {
  for (const [st, isTop] of [[l.bottom, false], [l.top, true]]) {
    const zs = isTop ? l.zt : l.zb; const seen = new Set();
    for (const v of near(st, LIFT_SNAP_M)) {
      if (seen.has(v.wi)) continue; seen.add(v.wi);
      const n = ways[v.wi].nodes[v.vi]; const zv = Z(...ways[v.wi].coords[v.vi]);
      if (isTop && zv > zs + 15) continue; if (!isTop && zv < zs - 15) continue;
      split.add(n); walk.push(isTop ? { a: l.nt, b: n, len: v.d } : { a: n, b: l.nb, len: v.d });
    }
  }
});
// segments
const segs = [];
ways.forEach((w, wi) => {
  let i0 = 0;
  for (let i = 1; i < w.nodes.length; i++) if (split.has(w.nodes[i]) || i === w.nodes.length - 1) { if (i > i0) segs.push({ wi, coords: w.coords.slice(i0, i + 1), na: w.nodes[i0], nb: w.nodes[i] }); i0 = i; }
});
// graph nodes
const gnodes = new Map(); // key -> {id, ll:[..], z}
const gid = n => { const k = String(find(n)); if (!gnodes.has(k)) gnodes.set(k, { key: k, pts: [] }); return gnodes.get(k); };
for (const s of segs) { gid(s.na).pts.push(s.coords[0]); gid(s.nb).pts.push(s.coords.at(-1)); }
lifts.forEach(l => { gid(l.nb).pts.push(l.bottom); gid(l.nt).pts.push(l.top); });
walk.forEach(w => { gid(w.a); gid(w.b); });
let ni = 0; for (const g of gnodes.values()) { if (!g.pts.length) g.pts.push(nodeLL.get(+g.key) || [0, 0]); g.ll = [r5(g.pts.reduce((s, p) => s + p[0], 0) / g.pts.length), r5(g.pts.reduce((s, p) => s + p[1], 0) / g.pts.length)]; g.z = Z(...g.ll); g.id = ni++; }
lifts.forEach(l => { gnodes.get(String(find(l.nb))).z = l.zb; gnodes.get(String(find(l.nt))).z = l.zt; });
const G = n => gnodes.get(String(find(n)));
// orient segments downhill and sample them
for (const s of segs) {
  let A = G(s.na), B = G(s.nb);
  if (A.z < B.z) { s.coords.reverse(); [A, B] = [B, A]; }
  s.a = A.id; s.b = B.id; s.len = s.coords.slice(1).reduce((t, p, k) => t + hav(s.coords[k], p), 0);
  s.drop = A.z - B.z; const w = ways[s.wi]; s.colour = w.colour; s.rank = RANK[w.colour];
}
// a piece whose two ends meet at the same junction (closed loop, or both ends snapped together) has no direction
for (let i = segs.length - 1; i >= 0; i--) if (segs[i].a === segs[i].b) segs.splice(i, 1);
log('segments', segs.length, 'graph nodes', gnodes.size, 'loose ends', loose.length, 'snapped', snaps.length);

// ---------- 4. runs = connected pieces with the same name and difficulty ----------
const wParent = ways.map((_, i) => i); const wf = i => { while (wParent[i] !== i) i = wParent[i] = wParent[wParent[i]]; return i; };
const keyOf = w => (w.official ? 'official-' + w.official + '|' + w.name : (w.name ? w.name.toLowerCase() : '') + '|' + w.d);
const byNode = new Map();
segs.forEach(s => { for (const n of [s.a, s.b]) { const k = n + '#' + keyOf(ways[s.wi]); if (byNode.has(k)) { const a = wf(byNode.get(k)), b = wf(s.wi); if (a !== b) wParent[a] = b; } else byNode.set(k, s.wi); } });
// every piece of one official run is one run, even where OSM leaves a gap between pieces
{ const first = new Map(); ways.forEach((w, i) => { if (!w.official) return; const k = keyOf(w); if (first.has(k)) { const a = wf(first.get(k)), b = wf(i); if (a !== b) wParent[a] = b; } else first.set(k, i); }); }
const groups = new Map(); ways.forEach((w, i) => { const r = wf(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(i); });
const segsOf = new Map(); segs.forEach((s, i) => { const r = wf(s.wi); if (!segsOf.has(r)) segsOf.set(r, []); segsOf.get(r).push(i); });

function longestPath(segIdx) { // longest downhill path (by length) through these segments
  const ids = segIdx.slice().sort((p, q) => gz(segs[q].a) - gz(segs[p].a));
  const best = new Map(); const prev = new Map(); // node -> length of best path ending at node
  const nodes = [...new Set(ids.flatMap(i => [segs[i].a, segs[i].b]))].sort((p, q) => gz(q) - gz(p));
  const out = new Map(); ids.forEach(i => { const a = segs[i].a; if (!out.has(a)) out.set(a, []); out.get(a).push(i); });
  nodes.forEach(n => { if (!best.has(n)) best.set(n, 0); for (const i of out.get(n) || []) { const v = best.get(n) + segs[i].len; if (v > (best.get(segs[i].b) ?? -1)) { best.set(segs[i].b, v); prev.set(segs[i].b, i); } } });
  let end = nodes[0], bl = -1; for (const [n, v] of best) if (v > bl) { bl = v; end = n; }
  const path = []; let n = end; const guard = new Set(); while (prev.has(n) && !guard.has(n)) { guard.add(n); const i = prev.get(n); path.unshift(i); n = segs[i].a; }
  return path;
}
const zOfNode = []; for (const g of gnodes.values()) zOfNode[g.id] = g.z; const gz = id => zOfNode[id];
const llOfNode = []; for (const g of gnodes.values()) llOfNode[g.id] = g.ll;

const slug = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const nearestResort = ll => RESORTS.reduce((b, r) => (hav(ll, r.ref) < hav(ll, b.ref) ? r : b), RESORTS[0]);
const runs = []; const usedIds = new Set();
for (const [r, wis] of groups) {
  const si = segsOf.get(r) || []; if (!si.length) continue;
  const w0 = ways[wis[0]]; const path = longestPath(si); if (!path.length) continue;
  const coords = []; path.forEach(i => { const c = segs[i].coords; coords.push(...(coords.length ? c.slice(1) : c)); });
  const lower = coords.slice(Math.floor(coords.length / 2)); const resort = nearestResort([lower.reduce((s, p) => s + p[0], 0) / lower.length, lower.reduce((s, p) => s + p[1], 0) / lower.length]);
  let id = slug(`${w0.name || 'liaison'}-${resort.id}-${w0.colour}`); let k = 2; while (usedIds.has(id)) id = slug(`${w0.name || 'liaison'}-${resort.id}-${w0.colour}`) + '-' + k++; usedIds.add(id);
  const run = { id, name: w0.name, liaison: !w0.name, d: w0.d, colour: w0.colour, resort: resort.id, segs: si, path, coords, start: segs[path[0]].a, end: segs[path.at(-1)].b,
    osm: [...new Set(wis.map(i => ways[i].osm).filter(Boolean))], official: wis.some(i => ways[i].source === 'lumiplan') ? 'line' : wis.some(i => ways[i].official) ? 'matched' : null, groomed: wis.some(i => ways[i].groomed && ways[i].groomed !== 'backcountry'), lit: wis.some(i => ways[i].lit), parts: wis.length };
  si.forEach(i => { segs[i].run = id; });
  runs.push(run);
}
log('runs', runs.length, 'named', runs.filter(r => !r.liaison).length);

// ---------- 5. per-run statistics ----------
function resample(coords, step) { // equal steps in metres; returns [[lon, lat, d], ...]
  const out = [[...coords[0], 0]]; let d = 0, carry = 0;
  for (let i = 1; i < coords.length; i++) {
    const a = coords[i - 1], b = coords[i]; const L = hav(a, b); let t = step - carry;
    while (t <= L) { out.push([a[0] + (b[0] - a[0]) * t / L, a[1] + (b[1] - a[1]) * t / L, d + t]); t += step; }
    carry = L - (t - step); d += L;
  }
  if (d - out.at(-1)[2] > step / 3) out.push([...coords.at(-1), d]);
  return out;
}
function terrain(lon, lat, h = 5) { // fall-line slope (deg) and aspect (deg, direction the slope faces) from the fine DEM
  const [x, y] = LF.fwd(lon, lat); const at = (dx, dy) => Z(...LF.inv(x + dx, y + dy));
  const gx = (at(h, 0) - at(-h, 0)) / (2 * h), gy = (at(0, h) - at(0, -h)) / (2 * h);
  const s = Math.atan(Math.hypot(gx, gy)) * R2D; let a = Math.atan2(-gx, -gy) * R2D; if (a < 0) a += 360;
  return [s, a];
}
const rolling = (arr, n) => { const out = new Array(arr.length).fill(NaN); if (arr.length < n) return out; let s = 0; for (let i = 0; i < arr.length; i++) { s += arr[i]; if (i >= n) s -= arr[i - n]; if (i >= n - 1) out[i - Math.floor(n / 2)] = s / n; } return out; };
const quant = (a, q) => { const s = a.slice().sort((x, y) => x - y); const i = (s.length - 1) * q; const lo = Math.floor(i); return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo); };
const interp = (stops, x) => { if (x <= stops[0][0]) return stops[0][1]; for (let i = 1; i < stops.length; i++) if (x <= stops[i][0]) { const [x0, y0] = stops[i - 1], [x1, y1] = stops[i]; return y0 + (y1 - y0) * (x - x0) / (x1 - x0); } return stops.at(-1)[1]; };
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

// Difficulty index (0–10) from slope only: anchors on a blend of the steepest 100 m and the 90th percentile
// calibrated on Les Sybelles (along-run slopes, LiDAR): typical green ≈ 2, blue ≈ 4, red ≈ 6, black ≈ 7.5
const SCORE_STOPS = [[4, 0.5], [8, 1.2], [12, 2.2], [17, 4], [24, 6.1], [27, 7.2], [32, 8.6], [38, 10]];
const COLOUR_RANGE = { green: [0, 3.4], blue: [2.0, 5.4], red: [4.4, 7.4], black: [6.2, 10] };

function stats(coords, colour) {
  const P = resample(coords, STEP_M); const n = P.length;
  const z = P.map(p => Z(p[0], p[1]));
  for (let i = 0; i < n; i++) if (!Number.isFinite(z[i])) z[i] = i ? z[i - 1] : coarse.at(P[i][0], P[i][1]);
  const T = P.map(p => terrain(p[0], p[1]));
  const ts = T.map(t => t[0]); const len = P.at(-1)[2];
  // along-track gradient over ±10 m
  const g = z.map((_, i) => { const a = Math.max(0, i - 2), b = Math.min(n - 1, i + 2); return b > a ? Math.atan((z[a] - z[b]) / ((b - a) * STEP_M)) * R2D : 0; });
  // slopes are measured along the run (what you ski), not across it: a road cut into a steep hillside stays gentle
  const s = g.map(v => Math.max(0, v));
  let len3d = 0; for (let i = 1; i < n; i++) len3d += Math.hypot(P[i][2] - P[i - 1][2], z[i] - z[i - 1]);
  const s15 = rolling(s, 3).map((v, i) => (Number.isFinite(v) ? v : s[i]));
  const win = m => { const r = rolling(s, Math.max(1, Math.round(m / STEP_M))); let best = -1, at = 0; r.forEach((v, i) => { if (v > best) { best = v; at = i; } }); return best < 0 ? { deg: Math.max(...s), at: 0 } : { deg: best, at: P[at][2] }; };
  const w50 = win(50), w100 = win(100);
  const share = th => s.filter(v => v >= th).length / n;
  const hist = Array.from({ length: 9 }, (_, k) => s.filter(v => v >= k * 5 && (k === 8 || v < k * 5 + 5)).length / n);
  // walls: ≥ 30 m continuously ≥ 25°; flats: ≥ 60 m where the run descends < 2.5° (you may have to push); climbs
  const sections = (test, minM) => { const out = []; let st = -1; for (let i = 0; i <= n; i++) { if (i < n && test(i)) { if (st < 0) st = i; } else if (st >= 0) { if ((i - st) * STEP_M >= minM) out.push([r0(P[st][2]), r0(P[i - 1][2])]); st = -1; } } return out; };
  const walls = sections(i => s15[i] >= 25, 30);
  const g60 = rolling(g, 12).map((v, i) => (Number.isFinite(v) ? v : g[i]));
  const flats = sections(i => g60[i] < 2.5, 60);
  // aspect: slope-weighted circular mean
  let ax = 0, ay = 0; T.forEach(([sl, a]) => { ax += Math.sin(a * D2R) * sl; ay += Math.cos(a * D2R) * sl; });
  let aspect = Math.atan2(ax, ay) * R2D; if (aspect < 0) aspect += 360;
  const aspectStrength = Math.hypot(ax, ay) / s.reduce((t, v) => t + v, 0);
  const straight = hav(coords[0], coords.at(-1));
  const roll50 = rolling(s, 10).filter(Number.isFinite);
  const mean = s.reduce((t, v) => t + v, 0) / n;
  const x = 0.65 * w100.deg + 0.35 * quant(s, 0.9);
  const score = Math.round(interp(SCORE_STOPS, x) * 10) / 10;
  const rng = COLOUR_RANGE[colour]; const flag = !rng ? 0 : score > rng[1] ? 1 : score < rng[0] ? -1 : 0;
  // profile, ≤ 240 points: [d, z, slope over 50 m]
  const stepP = Math.max(1, Math.ceil(n / 240)); const r50 = rolling(s, 10);
  const profile = []; for (let i = 0; i < n; i += stepP) profile.push([r0(P[i][2]), r1(z[i]), r1(Number.isFinite(r50[i]) ? r50[i] : s[i])]);
  if (profile.at(-1)[0] !== r0(len)) profile.push([r0(len), r1(z[n - 1]), r1(s[n - 1])]);
  return {
    P, z, T, n,
    out: {
      len: r0(len), len3d: r0(len3d), top: r0(z[0]), bottom: r0(z[n - 1]), zmax: r0(Math.max(...z)), zmin: r0(Math.min(...z)), drop: r0(z[0] - z[n - 1]),
      grad: r1(Math.atan(Math.max(0, z[0] - z[n - 1]) / len) * R2D),
      slope: { mean: r1(mean), median: r1(quant(s, 0.5)), p90: r1(quant(s, 0.9)), max: r1(Math.max(...s15)), terrain: r1(quant(ts, 0.5)), s50: r1(w50.deg), s50at: r0(w50.at), s100: r1(w100.deg), s100at: r0(w100.at) },
      share: { 15: r1(share(15) * 100), 25: r1(share(25) * 100), 30: r1(share(30) * 100), 35: r1(share(35) * 100) },
      hist: hist.map(v => r1(v * 100)), walls, flats,
      climb: r0(z.slice(1).reduce((t, v, i) => t + Math.max(0, v - z[i]), 0) > 0 ? sections(i => g60[i] < -1.5, 30).reduce((t, [a, b]) => t + b - a, 0) : 0),
      sinuosity: Math.round(len / Math.max(1, straight) * 100) / 100,
      regularity: r1(roll50.length > 2 ? Math.sqrt(roll50.reduce((t, v) => t + (v - mean) ** 2, 0) / roll50.length) : 0),
      aspect: r0(aspect), aspect8: COMPASS[Math.round(aspect / 45) % 8], aspectStrength: Math.round(aspectStrength * 100) / 100,
      score, flag,
      time: { relax: r0(len / (SKI_SPEED[colour] || 6)), sport: r0(len / 13) },
    },
    profile,
  };
}

// ---------- 6. sun: horizon from the coarse DEM, direct sun on the slope ----------
const AZ_N = 72; const EARTH_K = 1 / (2 * 6371000) * 0.87; // curvature with standard refraction
function horizon(lon, lat) {
  const [x, y] = LF.fwd(lon, lat); const z0 = coarse.at(lon, lat) + 2; const h = new Float32Array(AZ_N);
  for (let k = 0; k < AZ_N; k++) {
    const a = k * 360 / AZ_N * D2R; const sx = Math.sin(a), sy = Math.cos(a); let best = -10;
    for (let d = 90; d <= HORIZON_KM * 1000; d += d < 1500 ? 30 : d * 0.03) {
      const zz = coarse.at(...LF.inv(x + sx * d, y + sy * d)); if (!Number.isFinite(zz)) continue;
      const ang = Math.atan((zz - z0 - d * d * EARTH_K) / d) * R2D; if (ang > best) best = ang;
    }
    h[k] = best;
  }
  return h;
}
const MONTHS = [{ m: 12, y: 2025, tz: 1 }, { m: 1, y: 2026, tz: 1 }, { m: 2, y: 2026, tz: 1 }, { m: 3, y: 2026, tz: 1 }, { m: 4, y: 2026, tz: 2 }];
const HOURS = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17]; // local clock hours (each covers h:00–h:59)
const SUN = MONTHS.map(({ m, y, tz }) => HOURS.map(h => [0, 15, 30, 45].map(mm => sunPos(new Date(Date.UTC(y, m - 1, 15, h - tz, mm + 7)), 6.25, 45.24))));
const FLAT = MONTHS.map((_, mi) => SUN[mi].flat().reduce((t, p) => t + Math.max(0, Math.sin(p.el * D2R)), 0));
function sunOf(P, T, every = 5) {
  const grid = MONTHS.map(() => HOURS.map(() => 0)); const ratio = MONTHS.map(() => 0); let cnt = 0;
  for (let i = 0; i < P.length; i += every) {
    const [lon, lat] = P[i]; const [sl, asp] = T[i]; const hz = horizon(lon, lat); cnt++;
    MONTHS.forEach((_, mi) => HOURS.forEach((_, hi) => {
      let lit = 0; for (const p of SUN[mi][hi]) {
        if (p.el <= 0) continue; const k = p.az / (360 / AZ_N); const k0 = Math.floor(k) % AZ_N, k1 = (k0 + 1) % AZ_N, f = k - Math.floor(k);
        const hor = hz[k0] * (1 - f) + hz[k1] * f; if (p.el <= hor) continue;
        const cosi = Math.cos(sl * D2R) * Math.sin(p.el * D2R) + Math.sin(sl * D2R) * Math.cos(p.el * D2R) * Math.cos((p.az - asp) * D2R);
        if (cosi <= 0.02) continue; lit += 0.25; ratio[mi] += cosi;
      }
      grid[mi][hi] += lit;
    }));
  }
  const g = grid.map(row => row.map(v => Math.round(v / cnt * 100))); // % of the run in sun, per hour
  return { grid: g, hours: g.map(row => r1(row.reduce((t, v) => t + v, 0) / 100)), ratio: ratio.map((v, mi) => Math.round(v / cnt / FLAT[mi] * 100) / 100) };
}

// ---------- 7. compute everything per run ----------
const profiles = {}; let done = 0;
for (const run of runs) {
  const st = stats(run.coords, run.colour); Object.assign(run, st.out); profiles[run.id] = st.profile;
  const sun = sunOf(st.P, st.T, Math.max(1, Math.round(25 / STEP_M)));
  const amH = [9, 10, 11].map(h => HOURS.indexOf(h)), pmH = [13, 14, 15].map(h => HOURS.indexOf(h));
  const avg = (rows, idx) => rows.reduce((t, row) => t + idx.reduce((u, i) => u + row[i], 0) / idx.length, 0) / rows.length;
  const mid3 = sun.grid.slice(0, 3); // Dec–Feb
  run.sun = { grid: sun.grid, hours: sun.hours, ratio: sun.ratio, am: r0(avg(mid3, amH)), pm: r0(avg(mid3, pmH)) };
  // snow reliability (indicative): elevation of the lower fifth, shifted by winter sun (sunny slopes melt as if lower)
  const zLow = quant(st.z, 0.2); const R = (sun.ratio[0] + sun.ratio[1] + sun.ratio[2]) / 3;
  const effZ = zLow - 300 * (R - 1);
  run.snow = { zLow: r0(zLow), effZ: r0(effZ), idx: Math.max(1, Math.min(5, Math.round(interp([[1350, 1], [1600, 2], [1850, 3], [2100, 4], [2350, 5]], effZ)))) };
  delete run.coords; if (++done % 25 === 0) log('stats', done, '/', runs.length);
}
log('stats done');

// ---------- 8. graph, lift links ----------
const nodesOut = [...gnodes.values()].sort((a, b) => a.id - b.id).map(g => [g.ll[0], g.ll[1], r0(g.z)]);
const edges = []; // [a, b, kind 0 run / 1 lift / 2 walk, ref, len, time, rank]
const simplify = (c, tol = 6) => { if (c.length < 3) return c; const keep = [c[0]]; let last = c[0]; for (let i = 1; i < c.length - 1; i++) if (hav(last, c[i]) >= tol) { keep.push(c[i]); last = c[i]; } keep.push(c.at(-1)); return keep; };
const edgeGeom = [];
segs.forEach(s => { edges.push([s.a, s.b, 0, s.run, r0(s.len), r0(s.len / (SKI_SPEED[s.colour] || 6)), s.rank]); edgeGeom.push(simplify(s.coords).map(p => [r5(p[0]), r5(p[1])])); s.e = edges.length - 1; });
lifts.forEach(l => { edges.push([G(l.nb).id, G(l.nt).id, 1, l.id, r0(l.len), r0(l.time + LIFT_WAIT_S), 0]); edgeGeom.push([l.bottom, l.top]); });
walk.forEach(w => { const A = G(w.a), B = G(w.b); if (A.id === B.id) return; edges.push([A.id, B.id, 2, null, r0(w.len), r0(w.len / 1.2 + 10), 0]); edgeGeom.push([A.ll, B.ll]); });
const outE = new Map(), inE = new Map(); edges.forEach((e, i) => { (outE.get(e[0]) || outE.set(e[0], []).get(e[0])).push(i); (inE.get(e[1]) || inE.set(e[1], []).get(e[1])).push(i); });
function dij(src, { reverse = false, allow = () => true, w = e => e[4], max = Infinity } = {}) {
  const dist = new Map([[src, 0]]); const prev = new Map(); const q = [[0, src]];
  while (q.length) {
    q.sort((a, b) => a[0] - b[0]); const [d, u] = q.shift(); if (d > dist.get(u) || d > max) continue;
    for (const i of (reverse ? inE : outE).get(u) || []) { const e = edges[i]; if (!allow(e)) continue; const v = reverse ? e[0] : e[1]; const nd = d + w(e); if (nd < (dist.get(v) ?? Infinity) && nd <= max) { dist.set(v, nd); prev.set(v, i); q.push([nd, v]); } }
  }
  return { dist, prev };
}
const liftById = new Map(lifts.map(l => [l.id, l]));
const runById = new Map(runs.map(r => [r.id, r]));
for (const run of runs) {
  // lifts that bring you to the start: walk back up the runs (≤ 2 km of skiing) to a lift top
  const back = dij(run.start, { reverse: true, allow: e => e[2] !== 1, max: 2500 });
  const acc = []; for (const [n, d] of back.dist) for (const i of inE.get(n) || []) if (edges[i][2] === 1) acc.push([edges[i][3], d]);
  run.access = [...new Map(acc.sort((a, b) => a[1] - b[1]).map(([l, d]) => [l, r0(d)])).entries()].slice(0, 4);
  const fwd = dij(run.end, { allow: e => e[2] !== 1, max: 1200 });
  const bel = []; for (const [n, d] of fwd.dist) for (const i of outE.get(n) || []) if (edges[i][2] === 1) bel.push([edges[i][3], d]);
  run.below = [...new Map(bel.sort((a, b) => a[1] - b[1]).map(([l, d]) => [l, r0(d)])).entries()].slice(0, 4);
  const nxt = new Set(); for (const i of outE.get(run.end) || []) if (edges[i][2] === 0 && edges[i][3] !== run.id) nxt.add(edges[i][3]);
  run.next = [...nxt];
  const prevRuns = new Set(); for (const i of inE.get(run.start) || []) if (edges[i][2] === 0 && edges[i][3] !== run.id) prevRuns.add(edges[i][3]);
  run.prev = [...prevRuns];
  run.sector = run.access[0] ? liftById.get(run.access[0][0]).name || null : null;
  run.looseEnd = loose.some(l => G(l.node).id === run.end && !l.nearLift);
}

// ---------- 9. routes across the ski area ----------
const nN = nodesOut.length;
const order = [...Array(nN).keys()].sort((a, b) => zOfNode[b] - zOfNode[a] || a - b);
const runEdges = edges.map((e, i) => i).filter(i => edges[i][2] === 0);
function dagBest(cap, score) { // best downhill path without lifts, edges with rank ≤ cap. score: 'len' | 'drop'
  const ok = i => edges[i][6] <= cap;
  const len = new Float64Array(nN).fill(0), src = Int32Array.from({ length: nN }, (_, i) => i), prv = new Int32Array(nN).fill(-1);
  for (const u of order) for (const i of outE.get(u) || []) { if (edges[i][2] !== 0 || !ok(i)) continue; const v = edges[i][1]; const cand = len[u] + edges[i][4];
    const better = score === 'len' ? cand > len[v] : (zOfNode[src[u]] > zOfNode[src[v]] || (zOfNode[src[u]] === zOfNode[src[v]] && cand > len[v]));
    if (better) { len[v] = cand; src[v] = src[u]; prv[v] = i; } }
  let end = 0, bv = -1; for (let v = 0; v < nN; v++) { const val = score === 'len' ? len[v] : zOfNode[src[v]] - zOfNode[v] + len[v] * 1e-6; if (prv[v] >= 0 && val > bv) { bv = val; end = v; } }
  const path = []; let v = end; let guard = 0; while (prv[v] >= 0 && guard++ < 5000) { path.unshift(prv[v]); v = edges[prv[v]][0]; }
  return path;
}
function describe(path, extra = {}) {
  const e = path.map(i => edges[i]); let len = 0, ski = 0, drop = 0, time = 0, nl = 0; const steps = [];
  e.forEach((x, k) => { time += x[5]; if (x[2] === 0) { len += x[4]; ski += x[4]; drop += Math.max(0, zOfNode[x[0]] - zOfNode[x[1]]); } if (x[2] === 1) nl++;
    const ref = x[2] === 2 ? null : x[3]; const last = steps.at(-1); if (ref && last && last.ref === ref) { last.len += x[4]; last.to = x[1]; } else if (ref) steps.push({ kind: x[2] === 1 ? 'lift' : 'run', ref, len: x[4], from: x[0], to: x[1] }); });
  steps.forEach(s => { s.zFrom = r0(zOfNode[s.from]); s.zTo = r0(zOfNode[s.to]); s.len = r0(s.len); });
  const first = e[0]?.[0], last = e.at(-1)?.[1];
  const visited = [...new Set(steps.filter(s => s.kind === 'run').map(s => runById.get(s.ref)?.resort))];
  return { edges: path, steps, ski: r0(ski), drop: r0(drop), time: r0(time), lifts: nl, top: r0(zOfNode[first]), bottom: r0(zOfNode[last]), resorts: visited, maybeLonger: loose.some(l => G(l.node).id === last && !l.nearLift), maxRank: Math.max(0, ...e.filter(x => x[2] === 0).map(x => x[6])), ...extra };
}
const routes = {};
routes.longest = describe(dagBest(4, 'len'), { kind: 'longest', cap: 4 });
routes.mostDrop = describe(dagBest(4, 'drop'), { kind: 'drop', cap: 4 });
routes.byColour = [1, 2, 3].map(cap => describe(dagBest(cap, 'len'), { kind: 'longest', cap }));
// top to village for each resort
// longest descent (no lift) ending at a node: back-propagate from low to high
function backDP(target, cap = 4) {
  const back = new Float64Array(nN).fill(-1), prv = new Int32Array(nN).fill(-1); back[target] = 0;
  for (const u of [...order].reverse()) { if (back[u] < 0) continue; for (const i of inE.get(u) || []) { if (edges[i][2] !== 0 || edges[i][6] > cap) continue; const a = edges[i][0]; if (back[u] + edges[i][4] > back[a]) { back[a] = back[u] + edges[i][4]; prv[a] = i; } } }
  let s = target, bl = 0; back.forEach((v, i) => { if (v > bl) { bl = v; s = i; } });
  const path = []; let u = s; while (u !== target && prv[u] >= 0 && path.length < 5000) { path.push(prv[u]); u = edges[prv[u]][1]; }
  return { path, len: bl };
}
// a resort's arrival point: the run junction within 450 m of its front de neige that the longest descent reaches
const villageNode = r => { let best = -1, bl = -1; nodesOut.forEach((n, i) => { if (!(inE.get(i) || []).some(k => edges[k][2] === 0) || hav(r.village, n) > 450) return; const { len } = backDP(i); if (len > bl) { bl = len; best = i; } }); return best; };
const VN = new Map(RESORTS.map(r => [r.id, villageNode(r)]));
const liftRes = l => nearestResort(l.top);
routes.villages = RESORTS.map(r => {
  const target = VN.get(r.id); if (target < 0) return { resort: r.id, missing: true };
  const pathL = backDP(target).path;
  // easiest way down from the resort's highest lift
  const tops = lifts.filter(l => liftRes(l).id === r.id).sort((a, b) => b.zt - a.zt); let easy = null;
  for (const top of tops.slice(0, 3)) { const src = G(top.nt).id;
    for (const cap of [1, 2, 3, 4]) { const d = dij(src, { allow: e => e[2] === 2 || (e[2] === 0 && e[6] <= cap) }); if (d.dist.has(target)) { const p = []; let v = target; while (v !== src) { const i = d.prev.get(v); p.unshift(i); v = edges[i][0]; } easy = describe(p, { cap, fromLift: top.id }); break; } }
    if (easy) break; }
  return { resort: r.id, at: nodesOut[target], longest: describe(pathL, { kind: 'village' }), easiest: easy };
});
// tour of Les Sybelles: visit as many villages as possible and come back, red or easier, shortest time
function tour(cap) {
  const pen = e => (e[2] === 0 && e[6] === 4 ? 1.4 : 1);
  const vs = RESORTS.map(r => ({ r, n: VN.get(r.id) })).filter(v => v.n >= 0);
  const D = vs.map(a => { const d = dij(a.n, { allow: e => e[2] !== 0 || e[6] <= cap, w: e => e[5] * pen(e) }); return { d, row: vs.map(b => d.dist.get(b.n) ?? Infinity) }; });
  const perm = a => (a.length <= 1 ? [a] : a.flatMap((x, i) => perm([...a.slice(0, i), ...a.slice(i + 1)]).map(p => [x, ...p])));
  const start = vs.findIndex(v => v.r.id === 'corbier'); const restIdx = vs.map((_, i) => i).filter(i => i !== start);
  let best = null;
  for (let k = restIdx.length; k >= 1 && !best; k--) {
    const subsets = (arr, k) => (k === 0 ? [[]] : arr.flatMap((x, i) => subsets(arr.slice(i + 1), k - 1).map(s => [x, ...s])));
    for (const sub of subsets(restIdx, k)) for (const p of perm(sub)) { const seq = [start, ...p, start]; let t = 0; for (let i = 0; i < seq.length - 1; i++) t += D[seq[i]].row[seq[i + 1]]; if (t < Infinity && (!best || t < best.t)) best = { t, seq }; }
  }
  if (!best) return null;
  const path = []; for (let i = 0; i < best.seq.length - 1; i++) { const { d } = D[best.seq[i]]; const tgt = vs[best.seq[i + 1]].n; const p = []; let v = tgt; while (v !== vs[best.seq[i]].n) { const k = d.prev.get(v); p.unshift(k); v = edges[k][0]; } path.push(...p); }
  return describe(path, { kind: 'tour', cap, order: best.seq.map(i => vs[i].r.id) });
}
routes.tour = tour(3); routes.tourEasy = tour(2);
log('routes done');

// ---------- 10. famous runs, same method (no sun) ----------
const famous = [];
for (const f of FAMOUS) {
  const re = new RegExp(f.match, 'i'); const ws = famousWays.filter(w => re.test(w.name || '') && w.coords.every(c => c[1] >= f.bbox[0] && c[1] <= f.bbox[2] && c[0] >= f.bbox[1] && c[0] <= f.bbox[3]));
  if (!ws.length) { log('famous: not found', f.name); continue; }
  // chain the ways: order by elevation of their tops, link ends within 40 m
  ws.forEach(w => { if (Z(...w.coords[0]) < Z(...w.coords.at(-1))) w.coords.reverse(); });
  ws.sort((a, b) => Z(...b.coords[0]) - Z(...a.coords[0]));
  const chain = [ws[0].coords.slice()]; const used = new Set([ws[0]]);
  for (;;) { const end = chain.at(-1).at(-1); let nx = null, bd = 320; for (const w of ws) if (!used.has(w)) { const d = hav(end, w.coords[0]); if (d < bd && Z(...w.coords[0]) < Z(...end) + 10) { bd = d; nx = w; } } if (!nx) break; used.add(nx); chain.push(nx.coords); }
  const coords = chain.flat();
  const st = stats(coords, 'black'); famous.push({ ...f, ...st.out, profile: st.profile, parts: used.size });
}
log('famous', famous.map(f => `${f.name} ${f.len} m`).join(', '));

// ---------- 11. resorts, quality, outputs ----------
const named = runs.filter(r => !r.liaison);
const resorts = RESORTS.map(r => {
  const rs = named.filter(x => x.resort === r.id); const ls = lifts.filter(l => liftRes(l).id === r.id);
  const byC = {}; rs.forEach(x => { byC[x.colour] ??= { n: 0, km: 0 }; byC[x.colour].n++; byC[x.colour].km += x.len / 1000; });
  Object.values(byC).forEach(v => { v.km = r1(v.km); });
  return { id: r.id, name: r.name, village: r.village, runs: rs.length, km: r1(rs.reduce((t, x) => t + x.len, 0) / 1000), byColour: byC, lifts: ls.length,
    top: r0(Math.max(0, ...rs.map(x => x.zmax), ...ls.map(l => l.zt))), bottom: r0(Math.min(...rs.map(x => x.zmin))) };
});
const quality = {
  osmTimestamp: osm.osm3s?.timestamp_osm_base, ways: ways.length, areas: areas.length, runs: named.length, liaisons: runs.length - named.length,
  unnamedWays: ways.filter(w => !w.name).length, splitRuns: named.filter(r => r.parts > 1).length,
  mixedNames: Object.entries(ways.reduce((m, w) => { if (w.name) (m[w.name] ??= new Set()).add(w.colour); return m; }, {})).filter(([, s]) => s.size > 1).map(([n, s]) => [n, [...s]]),
  loose: loose.filter(l => !l.nearLift).map(l => { const w = ways[l.wi]; const g = G(l.node); const isEnd = segs.some(s => s.b === g.id); return { at: l.at, name: w.name || null, colour: w.colour, osm: w.osm, end: isEnd }; }),
  snapped: snaps,
  official: OFFICIAL ? { fetched: OFFICIAL.fetched, source: OFFICIAL.source, ...officialReport } : null,
  liftsUnlinked: lifts.filter(l => !walk.some(w => w.a === l.nt) || !walk.some(w => w.b === l.nb)).map(l => ({ id: l.id, name: l.name, bottom: !walk.some(w => w.b === l.nb), top: !walk.some(w => w.a === l.nt) })),
};
const meta = { built: new Date().toISOString(), osm: osm.osm3s?.timestamp_osm_base, dem: 'IGN LiDAR HD MNT (RGE ALTI where missing), Géoplateforme WMS-R, sampled ≈ 1.8 m', colourRange: COLOUR_RANGE, months: MONTHS.map(m => m.m), hours: HOURS };
const melt = fs.existsSync('data/meltout.json') ? JSON.parse(fs.readFileSync('data/meltout.json')) : null;
runs.forEach(r => { if (melt?.runs?.[r.id]) r.melt = melt.runs[r.id]; delete r.segs; delete r.path; });
writeJSON('data/runs.json', { meta, resorts, runs, lifts: lifts.map(l => ({ id: l.id, name: l.name, type: l.type, len: r0(l.len), zb: r0(l.zb), zt: r0(l.zt), time: r0(l.time), dur: l.dur, cap: l.cap, seats: l.seats, bubble: l.bubble, heated: l.heated, resort: liftRes(l).id, bottom: l.bottom, top: l.top, osm: l.osm })) });
writeJSON('data/profiles.json', profiles);
writeJSON('data/graph.json', { nodes: nodesOut, edges, geom: edgeGeom });
writeJSON('data/routes.json', routes);
if (famous.length || !fs.existsSync('data/famous.json')) writeJSON('data/famous.json', famous); else log('famous runs: keeping the previous data/famous.json');
writeJSON('data/quality.json', quality);
// map layers: one feature per run (all its pieces) + lifts
const runGeo = { type: 'FeatureCollection', features: runs.map(r => ({ type: 'Feature', id: runs.indexOf(r), properties: { id: r.id, name: r.name, c: r.colour, l: r.liaison ? 1 : 0 }, geometry: { type: 'MultiLineString', coordinates: segs.filter(s => s.run === r.id).map(s => simplify(s.coords, 4)) } })) };
writeJSON('data/pistes.geojson', runGeo);
writeJSON('data/lifts.geojson', { type: 'FeatureCollection', features: lifts.map(l => ({ type: 'Feature', properties: { id: l.id, name: l.name, t: l.type }, geometry: { type: 'LineString', coordinates: [l.bottom, l.top] } })) });
log('done');
