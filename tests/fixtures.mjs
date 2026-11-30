// Synthetic IGN responses for the offline render test (GeoTIFF writer from corbier-meteo/tests/fixtures.mjs).
const merc2ll = (x, y) => [x / 6378137 * 180 / Math.PI, (2 * Math.atan(Math.exp(y / 6378137)) - Math.PI / 2) * 180 / Math.PI];
// smooth fake mountains around Les Sybelles
const demAt = (lat, lon) => 1500 + 700 * Math.exp(-(((lat - 45.235) / 0.03) ** 2 + ((lon - 6.245) / 0.04) ** 2)) + 300 * Math.sin(lat * 900) * Math.cos(lon * 700);
export function geotiff(url) {
  const u = new URL(url); const [x0, y0, x1, y1] = u.searchParams.get('BBOX').split(',').map(Number); const W = +u.searchParams.get('WIDTH'), H = +u.searchParams.get('HEIGHT');
  const dataOff = 256; const buf = Buffer.alloc(dataOff + W * H * 4);
  buf.write('II', 0); buf.writeUInt16LE(42, 2); buf.writeUInt32LE(8, 4);
  const entries = [[256, 4, 1, W], [257, 4, 1, H], [258, 3, 1, 32], [259, 3, 1, 1], [262, 3, 1, 1], [273, 4, 1, dataOff], [277, 3, 1, 1], [278, 4, 1, H], [339, 3, 1, 3]];
  buf.writeUInt16LE(entries.length, 8);
  entries.forEach(([tag, type, cnt, val], i) => { const e = 10 + i * 12; buf.writeUInt16LE(tag, e); buf.writeUInt16LE(type, e + 2); buf.writeUInt32LE(cnt, e + 4); if (type === 3) buf.writeUInt16LE(val, e + 8); else buf.writeUInt32LE(val, e + 8); });
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) { const [lon, lat] = merc2ll(x0 + (c + 0.5) / W * (x1 - x0), y1 - (r + 0.5) / H * (y1 - y0)); buf.writeFloatLE(demAt(lat, lon), dataOff + (r * W + c) * 4); }
  return buf;
}
export const transparentPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
