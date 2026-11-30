// Geometry helpers and the IGN RGE ALTI reader shared by the pipeline scripts.
import fs from 'node:fs';
import path from 'node:path';

export const R_EARTH = 6378137;
export const D2R = Math.PI / 180, R2D = 180 / Math.PI;

// Web Mercator (EPSG:3857). Local ground distances = mercator distance × cos(lat).
export const toMerc = (lon, lat) => [lon * D2R * R_EARTH, Math.log(Math.tan(Math.PI / 4 + lat * D2R / 2)) * R_EARTH];
export const fromMerc = (x, y) => [x / R_EARTH * R2D, (2 * Math.atan(Math.exp(y / R_EARTH)) - Math.PI / 2) * R2D];

// Local metric frame (equirectangular around a reference latitude): precise to < 0.1 % over 30 km
export function localFrame(lon0, lat0) {
  const kx = Math.cos(lat0 * D2R) * D2R * 6371008.8, ky = D2R * 6371008.8;
  return { fwd: (lon, lat) => [(lon - lon0) * kx, (lat - lat0) * ky], inv: (x, y) => [lon0 + x / kx, lat0 + y / ky] };
}

export function hav(a, b) { // [lon, lat] pairs, metres
  const dl = (b[1] - a[1]) * D2R, dn = (b[0] - a[0]) * D2R;
  const x = Math.sin(dl / 2) ** 2 + Math.cos(a[1] * D2R) * Math.cos(b[1] * D2R) * Math.sin(dn / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.sqrt(x));
}

// Minimal TIFF reader for IGN's uncompressed float32 GeoTIFF (copied from corbier-meteo/assets/js/map.js)
export function readTiffFloat32(buf) {
  const dv = new DataView(buf.buffer ? buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) : buf);
  const le = dv.getUint16(0) === 0x4949;
  const u16 = o => dv.getUint16(o, le), u32 = o => dv.getUint32(o, le);
  const ifd = u32(4); const n = u16(ifd);
  const tags = {};
  for (let i = 0; i < n; i++) {
    const e = ifd + 2 + i * 12; const tag = u16(e), type = u16(e + 2), count = u32(e + 4);
    if (type !== 3 && type !== 4) continue;
    const sz = type === 3 ? 2 : 4;
    const off = count * sz > 4 ? u32(e + 8) : e + 8;
    const vals = [];
    for (let k = 0; k < Math.min(count, 65536); k++) vals.push(type === 3 ? u16(off + k * 2) : u32(off + k * 4));
    tags[tag] = vals;
  }
  const W = tags[256][0], H = tags[257][0];
  if ((tags[259] || [1])[0] !== 1) throw new Error('compressed TIFF');
  const out = new Float32Array(W * H);
  const rd = o => dv.getFloat32(o, le);
  if (tags[324]) {
    const tw = tags[322][0], th = tags[323][0]; const offs = tags[324]; const across = Math.ceil(W / tw);
    offs.forEach((o, ti) => {
      const tx = (ti % across) * tw, ty = Math.floor(ti / across) * th;
      for (let r = 0; r < th; r++) for (let c = 0; c < tw; c++) { const X = tx + c, Y = ty + r; if (X < W && Y < H) out[Y * W + X] = rd(o + (r * tw + c) * 4); }
    });
  } else {
    const offs = tags[273]; const rps = (tags[278] || [H])[0];
    offs.forEach((o, si) => { const r0 = si * rps; for (let r = 0; r < rps && r0 + r < H; r++) for (let c = 0; c < W; c++) out[(r0 + r) * W + c] = rd(o + (r * W + c) * 4); });
  }
  return { W, H, data: out };
}

const WMS = 'https://data.geopf.fr/wms-r';
const sleep = ms => new Promise(r => setTimeout(r, ms));

export const LIDAR = 'IGNF_LIDAR-HD_MNT_ELEVATION.ELEVATIONGRIDCOVERAGE.LAMB93', RGEALTI = 'ELEVATION.ELEVATIONGRIDCOVERAGE.HIGHRES';
async function fetchTiff(bbox, W, H, cacheFile, layer = RGEALTI) {
  if (fs.existsSync(cacheFile)) return readTiffFloat32(fs.readFileSync(cacheFile));
  const url = `${WMS}?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=${layer}&STYLES=&FORMAT=image/geotiff&CRS=EPSG:3857&BBOX=${bbox.join(',')}&WIDTH=${W}&HEIGHT=${H}`;
  for (let k = 0; k < 5; k++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': 'sybelles-pistes (open data pipeline)' } });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const b = Buffer.from(await r.arrayBuffer());
      const t = readTiffFloat32(b);
      fs.mkdirSync(path.dirname(cacheFile), { recursive: true }); fs.writeFileSync(cacheFile, b);
      return t;
    } catch (e) { console.log('  DEM retry', k + 1, e.message); await sleep(2000 * (k + 1)); }
  }
  throw new Error('DEM failed ' + bbox.join(','));
}

// A DEM made of square Web-Mercator tiles of `size` px at `res` mercator metres/px, fetched on demand.
// Tile (i, j) covers x ∈ [i·S, (i+1)·S), y ∈ [j·S, (j+1)·S) with S = size·res. Samples are bilinear.
// layers: first one wins, later ones fill its gaps (LiDAR HD first, RGE ALTI where LiDAR is missing)
export function tiledDem({ res, size = 1000, cacheDir, layers = [RGEALTI] }) {
  const S = size * res; const tiles = new Map();
  const key = (i, j) => `${i}_${j}`;
  const need = new Set();
  return {
    res, S,
    // remember every tile touched by a point (call before load())
    want(lon, lat, pad = 0) {
      const [x, y] = toMerc(lon, lat);
      for (const dx of [-pad, 0, pad]) for (const dy of [-pad, 0, pad]) need.add(key(Math.floor((x + dx) / S), Math.floor((y + dy) / S)));
    },
    count: () => need.size,
    async load(log = () => {}) {
      let k = 0;
      for (const kk of need) {
        if (tiles.has(kk)) continue;
        const [i, j] = kk.split('_').map(Number);
        const bbox = [i * S, j * S, (i + 1) * S, (j + 1) * S];
        let t = null;
        for (const layer of layers) {
          const tag = layer === RGEALTI ? '' : 'lidar_';
          const u = await fetchTiff(bbox, size, size, path.join(cacheDir, `${tag}${res}_${kk}.tif`), layer).catch(e => { log('  ' + e.message); return null; });
          if (!u) continue;
          // Clean nodata (IGN uses very negative values outside its coverage)
          let gaps = 0; for (let q = 0; q < u.data.length; q++) if (!(u.data[q] > -100 && u.data[q] < 6000)) { u.data[q] = NaN; gaps++; }
          if (!t) t = u; else for (let q = 0; q < t.data.length; q++) if (Number.isNaN(t.data[q])) t.data[q] = u.data[q];
          if (!t || !gaps) break;
          let still = 0; for (let q = 0; q < t.data.length; q++) if (Number.isNaN(t.data[q])) still++; if (!still) break;
        }
        if (!t) throw new Error('no DEM for tile ' + kk);
        tiles.set(kk, t); k++;
        if (k % 10 === 0) log(`  DEM ${res} m: ${k}/${need.size}`);
      }
    },
    // elevation at mercator (x, y), bilinear, pixel centres at (i + .5)·res
    atMerc(x, y) {
      const i = Math.floor(x / S), j = Math.floor(y / S); const t = tiles.get(key(i, j));
      if (!t) return NaN;
      const px = (x - i * S) / res - 0.5, py = ((j + 1) * S - y) / res - 0.5; // row 0 = north edge
      const x0 = Math.max(0, Math.min(size - 2, Math.floor(px))), y0 = Math.max(0, Math.min(size - 2, Math.floor(py)));
      const fx = Math.max(0, Math.min(1, px - x0)), fy = Math.max(0, Math.min(1, py - y0));
      const d = t.data, a = d[y0 * size + x0], b = d[y0 * size + x0 + 1], c = d[(y0 + 1) * size + x0], e = d[(y0 + 1) * size + x0 + 1];
      return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + e * fx) * fy;
    },
    at(lon, lat) { const [x, y] = toMerc(lon, lat); return this.atMerc(x, y); },
  };
}

// Solar position (NOAA simplified), returns { el, az } in degrees, az from north clockwise
export function sunPos(date, lon, lat) {
  const jd = date.getTime() / 864e5 + 2440587.5; const n = jd - 2451545.0;
  const L = (280.46 + 0.9856474 * n) % 360, g = ((357.528 + 0.9856003 * n) % 360) * D2R;
  const lam = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * D2R; const eps = (23.439 - 0.0000004 * n) * D2R;
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam)), dec = Math.asin(Math.sin(eps) * Math.sin(lam));
  const gmst = (18.697374558 + 24.06570982441908 * n) % 24; const lst = (gmst * 15 + lon) * D2R; const H = lst - ra;
  const phi = lat * D2R;
  const el = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H));
  const az = Math.atan2(-Math.sin(H), Math.tan(dec) * Math.cos(phi) - Math.sin(phi) * Math.cos(H));
  return { el: el * R2D, az: ((az * R2D) + 360) % 360 };
}

export const writeJSON = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(o)); console.log('wrote', f, (fs.statSync(f).size / 1024).toFixed(0), 'kB'); };
