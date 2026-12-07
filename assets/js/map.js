// MapLibre map built only from free IGN services and the baked OpenStreetMap layers.
// The IGN RGE ALTI arrives as float32 GeoTIFF (WMS-R); it is decoded here and re-encoded as Terrain-RGB for the
// hillshade and the 3D view (same method as corbier-meteo/assets/js/map.js).
import { L, getLang } from './i18n.js';

const maplibregl = window.maplibregl;
const WMS = 'https://data.geopf.fr/wms-r', WMTS = 'https://data.geopf.fr/wmts';
export const BOUNDS = [6.12, 45.15, 6.36, 45.33];
const DEM_SIZE = 256;

function tileBBox3857(z, x, y) { const R = 20037508.342789244; const s = (2 * R) / 2 ** z; return [-R + x * s, R - (y + 1) * s, -R + (x + 1) * s, R - y * s]; }
function readTiffFloat32(buf) {
  const dv = new DataView(buf); const le = dv.getUint16(0) === 0x4949; const u16 = o => dv.getUint16(o, le), u32 = o => dv.getUint32(o, le);
  const ifd = u32(4); const n = u16(ifd); const tags = {};
  for (let i = 0; i < n; i++) { const e = ifd + 2 + i * 12; const tag = u16(e), type = u16(e + 2), count = u32(e + 4); if (type !== 3 && type !== 4) continue; const sz = type === 3 ? 2 : 4; const off = count * sz > 4 ? u32(e + 8) : e + 8; const v = []; for (let k = 0; k < Math.min(count, 4096); k++) v.push(type === 3 ? u16(off + k * 2) : u32(off + k * 4)); tags[tag] = v; }
  const W = tags[256][0], H = tags[257][0]; const out = new Float32Array(W * H); const rd = o => dv.getFloat32(o, le);
  if (tags[324]) { const tw = tags[322][0], th = tags[323][0]; const across = Math.ceil(W / tw); tags[324].forEach((o, ti) => { const tx = (ti % across) * tw, ty = Math.floor(ti / across) * th; for (let r = 0; r < th; r++) for (let c = 0; c < tw; c++) { const X = tx + c, Y = ty + r; if (X < W && Y < H) out[Y * W + X] = rd(o + (r * tw + c) * 4); } }); }
  else { const rps = (tags[278] || [H])[0]; tags[273].forEach((o, si) => { const r0 = si * rps; for (let r = 0; r < rps && r0 + r < H; r++) for (let c = 0; c < W; c++) out[(r0 + r) * W + c] = rd(o + (r * W + c) * 4); }); }
  return { W, H, data: out };
}
// nearest-neighbour copies of rows (Mercator stretch) make stripes: interpolate across them, then blur lightly
function dedupe(a, W, H) {
  const same = (r1, r2) => { for (let x = 0; x < W; x += 7) if (a[r1 * W + x] !== a[r2 * W + x]) return false; return true; };
  const anchors = [0]; for (let y = 1; y < H; y++) if (!same(y, y - 1)) anchors.push(y);
  const runs = anchors.map((y0, i) => ({ src: y0, c: (y0 + (i + 1 < anchors.length ? anchors[i + 1] : H) - 1) / 2 })); if (runs.length === H) return;
  const copy = new Float32Array(a); let k = 0;
  for (let y = 0; y < H; y++) { while (k + 1 < runs.length && runs[k + 1].c <= y) k++; const A = runs[k], B = runs[Math.min(k + 1, runs.length - 1)]; const t = B.c === A.c ? 0 : Math.max(0, Math.min(1, (y - A.c) / (B.c - A.c))); for (let x = 0; x < W; x++) a[y * W + x] = copy[A.src * W + x] * (1 - t) + copy[B.src * W + x] * t; }
}
function blur(a, W, H) { const t = new Float32Array(a); for (let y = 1; y < H - 1; y++) for (let x = 0; x < W; x++) a[y * W + x] = (t[(y - 1) * W + x] + 2 * t[y * W + x] + t[(y + 1) * W + x]) / 4; }
async function demTile(params) {
  const [z, x, y] = params.url.replace('igndem://', '').split('/').map(Number); const b = tileBBox3857(z, x, y);
  const r = await fetch(`${WMS}?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=ELEVATION.ELEVATIONGRIDCOVERAGE.HIGHRES&STYLES=&FORMAT=image/geotiff&CRS=EPSG:3857&BBOX=${b.join(',')}&WIDTH=${DEM_SIZE}&HEIGHT=${DEM_SIZE}`);
  if (!r.ok) throw new Error('DEM ' + r.status);
  const { W, H, data } = readTiffFloat32(await r.arrayBuffer()); dedupe(data, W, H); blur(data, W, H);
  const img = new ImageData(W, H); const px = img.data;
  for (let i = 0; i < data.length; i++) { let h = data[i]; if (!(h > -500 && h < 9000)) h = 0; const v = Math.round((h + 10000) * 10); px[i * 4] = (v >> 16) & 255; px[i * 4 + 1] = (v >> 8) & 255; px[i * 4 + 2] = v & 255; px[i * 4 + 3] = 255; }
  const c = new OffscreenCanvas(W, H); c.getContext('2d').putImageData(img, 0, 0);
  return { data: await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer() };
}
let protocolAdded = false;
const RELIEF = [[700, '#0c1424'], [1100, '#111c31'], [1500, '#16233b'], [1900, '#1c2c47'], [2300, '#253855'], [2800, '#2f4565'], [3400, '#3a5275']];
export const PISTE_COLOUR = ['match', ['get', 'c'], 'green', '#2fc46b', 'blue', '#3d8bff', 'red', '#ff4b4b', 'black', '#0a0a0a', 'off', '#ffb547', '#8a97ab'];

export function createMap(container, { mini = false, center = [6.262, 45.245], zoom = 12.2, onReady, onClick } = {}) {
  if (!protocolAdded) { maplibregl.addProtocol('igndem', demTile); protocolAdded = true; }
  const lidar = `${WMTS}?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=IGNF_LIDAR-HD_MNT_ELEVATION.ELEVATIONGRIDCOVERAGE.SHADOW&STYLE=normal&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&FORMAT=image/png`;
  const map = new maplibregl.Map({
    container, attributionControl: false, maxPitch: 75, cooperativeGestures: !mini ? true : false, interactive: true,
    locale: getLang() === 'fr' ? { 'CooperativeGesturesHandler.WindowsHelpText': 'Ctrl + molette pour zoomer', 'CooperativeGesturesHandler.MacHelpText': '⌘ + molette pour zoomer', 'CooperativeGesturesHandler.MobileHelpText': 'Deux doigts pour déplacer la carte' } : {},
    center, zoom, minZoom: 10.5, maxZoom: 17, maxBounds: [[BOUNDS[0] - 0.12, BOUNDS[1] - 0.08], [BOUNDS[2] + 0.12, BOUNDS[3] + 0.08]],
    style: {
      version: 8,
      sources: {
        dem: { type: 'raster-dem', tiles: ['igndem://{z}/{x}/{y}'], tileSize: DEM_SIZE, encoding: 'mapbox', minzoom: 10, maxzoom: 14 },
        lidar: { type: 'raster', tiles: [lidar], tileSize: 256, minzoom: 12, maxzoom: 17 },
        pistes: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
        lifts: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
        route: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
        marks: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      },
      layers: [
        { id: 'bg', type: 'background', paint: { 'background-color': '#0b1220' } },
        { id: 'relief', type: 'color-relief', source: 'dem', paint: { 'color-relief-color': ['interpolate', ['linear'], ['elevation'], ...RELIEF.flat()] } },
        { id: 'hillshade', type: 'hillshade', source: 'dem', paint: { 'hillshade-method': 'igor', 'hillshade-exaggeration': 0.75, 'hillshade-illumination-direction': 315, 'hillshade-shadow-color': 'rgba(2,5,12,0.85)', 'hillshade-highlight-color': 'rgba(220,235,255,0.42)', 'hillshade-accent-color': 'rgba(0,0,0,0.25)' } },
        { id: 'lidar', type: 'raster', source: 'lidar', minzoom: 13, paint: { 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 13, 0, 14.5, 0.45], 'raster-brightness-max': 0.8, 'raster-contrast': 0.25 } },
        { id: 'pistes-casing', type: 'line', source: 'pistes', filter: ['==', ['get', 'c'], 'black'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': 'rgba(235,242,255,.75)', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 2, 14, 4, 17, 7] } },
        { id: 'pistes-halo', type: 'line', source: 'pistes', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-opacity': ['case', ['boolean', ['feature-state', 'sel'], false], 0.95, ['boolean', ['feature-state', 'hover'], false], 0.45, 0], 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 5, 14, 9, 17, 13] } },
        { id: 'pistes', type: 'line', source: 'pistes', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': PISTE_COLOUR, 'line-width': ['interpolate', ['linear'], ['zoom'], 11, ['case', ['==', ['get', 'l'], 1], 0.6, 1.3], 14, ['case', ['==', ['get', 'l'], 1], 1.4, 2.6], 17, 4.5], 'line-opacity': ['case', ['boolean', ['feature-state', 'dim'], false], 0.12, 0.92] } },
        { id: 'pistes-hit', type: 'line', source: 'pistes', paint: { 'line-color': '#000', 'line-opacity': 0, 'line-width': 16 } },
        { id: 'lifts-casing', type: 'line', source: 'lifts', paint: { 'line-color': 'rgba(3,6,12,.85)', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 2.2, 16, 5] } },
        { id: 'lifts', type: 'line', source: 'lifts', paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.9, 16, 2] } },
        { id: 'route-casing', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#05080f', 'line-width': 8, 'line-opacity': 0.8 } },
        { id: 'route', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['case', ['==', ['get', 'k'], 1], '#ffffff', '#ffc861'], 'line-width': 4, 'line-dasharray': ['case', ['==', ['get', 'k'], 1], ['literal', [1, 1.5]], ['literal', [1, 0]]] } },
        { id: 'marks', type: 'circle', source: 'marks', paint: { 'circle-radius': ['case', ['==', ['get', 'k'], 'loose'], 5, 6], 'circle-color': ['match', ['get', 'k'], 'loose', '#ffc861', 'start', '#2fc46b', 'end', '#e5333f', '#eaf1fb'], 'circle-stroke-color': '#05080f', 'circle-stroke-width': 2 } },
      ],
      sky: { 'sky-color': '#0a1430', 'horizon-color': '#24375c', 'fog-color': '#0b1220', 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.5, 'fog-ground-blend': 0.75 },
    },
  });
  if (!mini) map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-left');
  map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: '© IGN · © OpenStreetMap' }), 'bottom-right');
  const api = { map, ready: false };
  locate(map, api, container, onClick);
  // keep the canvas the size of its frame (layout can settle after the map is created)
  if (window.ResizeObserver) new ResizeObserver(() => map.resize()).observe(container);
  let hoverId = null, selId = null;
  map.on('load', async () => {
    const [p, l] = await Promise.all([fetch('data/pistes.geojson').then(r => r.json()), fetch('data/lifts.geojson').then(r => r.json())]);
    api.pistes = p; map.getSource('pistes').setData(p); map.getSource('lifts').setData(l);
    api.ready = true; if (onReady) onReady(api);
  });
  map.on('mousemove', 'pistes-hit', e => { const f = e.features[0]; if (hoverId !== null) map.setFeatureState({ source: 'pistes', id: hoverId }, { hover: false }); hoverId = f.id; map.setFeatureState({ source: 'pistes', id: hoverId }, { hover: true }); map.getCanvas().style.cursor = 'pointer'; });
  map.on('mouseleave', 'pistes-hit', () => { if (hoverId !== null) map.setFeatureState({ source: 'pistes', id: hoverId }, { hover: false }); hoverId = null; map.getCanvas().style.cursor = ''; });
  map.on('click', 'pistes-hit', e => { if (onClick) onClick(e.features[0].properties.id); });
  const fidOf = id => api.pistes?.features.findIndex(f => f.properties.id === id);
  api.select = id => { if (selId !== null && selId >= 0) map.setFeatureState({ source: 'pistes', id: selId }, { sel: false }); selId = id ? fidOf(id) : null; if (selId !== null && selId >= 0) map.setFeatureState({ source: 'pistes', id: selId }, { sel: true }); };
  api.bboxOf = id => { const f = api.pistes.features[fidOf(id)]; const c = f.geometry.coordinates.flat(); return [[Math.min(...c.map(p => p[0])), Math.min(...c.map(p => p[1]))], [Math.max(...c.map(p => p[0])), Math.max(...c.map(p => p[1]))]]; };
  api.fit = (b, pad = 60) => map.fitBounds(b, { padding: pad, duration: 700, maxZoom: 15.2 });
  api.focus = (id, pad) => { api.select(id); api.fit(api.bboxOf(id), pad); };
  // dim every run that does not pass the filter
  api.filter = keep => { api.pistes.features.forEach((f, i) => map.setFeatureState({ source: 'pistes', id: i }, { dim: !keep(f.properties) })); };
  api.route = (feats, marks = []) => { map.getSource('route').setData({ type: 'FeatureCollection', features: feats }); map.getSource('marks').setData({ type: 'FeatureCollection', features: marks }); };
  api.marks = marks => map.getSource('marks').setData({ type: 'FeatureCollection', features: marks });
  api.set3d = on => { if (on) { map.setTerrain({ source: 'dem', exaggeration: 1.3 }); map.easeTo({ pitch: 62, duration: 900 }); } else { map.setTerrain(null); map.easeTo({ pitch: 0, bearing: 0, duration: 700 }); } };
  return api;
}
// "Locate me": the phone's position stays in the browser (nothing is sent or stored). A pill under the map names the
// nearest run; when two runs are about as close (GPS is ±10–30 m in the valleys) it says "probably" and names both.
function nearestRuns(pistes, [lon, lat]) {
  const kx = 111320 * Math.cos(lat * Math.PI / 180), ky = 110540; const best = new Map();
  for (const f of pistes.features) {
    const p = f.properties; if (!p.name) continue; let d = Infinity;
    for (const line of f.geometry.coordinates) for (let i = 1; i < line.length; i++) {
      const ax = (line[i - 1][0] - lon) * kx, ay = (line[i - 1][1] - lat) * ky, bx = (line[i][0] - lon) * kx, by = (line[i][1] - lat) * ky;
      const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy; const t = L2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2)) : 0;
      d = Math.min(d, Math.hypot(ax + t * dx, ay + t * dy));
    }
    if (d < (best.get(p.id)?.d ?? Infinity)) best.set(p.id, { ...p, d });
  }
  return [...best.values()].sort((a, b) => a.d - b.d);
}
function locate(map, api, container, onClick) {
  const geo = new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true, timeout: 20000 }, trackUserLocation: true, showAccuracyCircle: true, fitBoundsOptions: { maxZoom: 15 } });
  map.addControl(geo, 'bottom-left');
  const pill = document.createElement('button'); pill.type = 'button'; pill.className = 'here'; pill.hidden = true; container.appendChild(pill);
  const dotOf = c => `<i class="d ${c}"></i>`; const esc = s => String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]); const m = v => `${Math.round(v).toLocaleString(getLang() === 'fr' ? 'fr-FR' : 'en-GB')} m`;
  let target = null;
  pill.onclick = () => { if (target && onClick) onClick(target); };
  const show = (html, id = null) => { pill.innerHTML = html; pill.hidden = false; target = id; pill.classList.toggle('link', !!id); };
  geo.on('geolocate', e => {
    const pos = [e.coords.longitude, e.coords.latitude], acc = e.coords.accuracy || 0;
    if (pos[0] < BOUNDS[0] || pos[0] > BOUNDS[2] || pos[1] < BOUNDS[1] || pos[1] > BOUNDS[3]) return show(L('Vous êtes hors du domaine', 'You are outside the ski area'));
    if (!api.pistes) return;
    const [a, b] = nearestRuns(api.pistes, pos); if (!a) return;
    const near = Math.max(30, Math.min(acc, 80)); const accTxt = acc > 60 ? ` <small>±${m(acc)}</small>` : '';
    if (a.d <= near) {
      const unsure = b && b.d <= near && b.d - a.d < 20;
      return show(unsure ? `${L('Probablement sur', 'Probably on')} ${dotOf(a.c)}<b>${esc(a.name)}</b> ${L('ou', 'or')} ${dotOf(b.c)}${esc(b.name)}${accTxt}` : `${L('Vous êtes sur', 'You are on')} ${dotOf(a.c)}<b>${esc(a.name)}</b>${accTxt}`, a.id);
    }
    show(`${a.d <= 300 ? L('Près de', 'Near') : L('Piste la plus proche :', 'Nearest run:')} ${dotOf(a.c)}<b>${esc(a.name)}</b> <small>${m(a.d)}</small>`, a.id);
  });
  geo.on('trackuserlocationend', () => setTimeout(() => { if (geo._watchState === 'OFF') pill.hidden = true; }, 0));
  geo.on('outofmaxbounds', () => show(L('Vous êtes hors du domaine', 'You are outside the ski area')));
  geo.on('error', () => show(L('Position indisponible (autorisez la localisation)', 'Position unavailable (allow location access)')));
}
export const mapNote = () => L('Carte : relief IGN (RGE ALTI, LiDAR HD), pistes et remontées OpenStreetMap.', 'Map: IGN relief (RGE ALTI, LiDAR HD), runs and lifts from OpenStreetMap.');
