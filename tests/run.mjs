// Offline render test: serves the site, answers IGN requests with fixtures, visits every page (FR and EN)
// and reports console errors. Usage: node tests/run.mjs [root=.] [outdir=shots]   env: VW, VH, LIVE=<url> (test a live site)
import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);
let chromium; try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(require('node:child_process').execSync('npm root -g').toString().trim() + '/playwright')); }
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import * as F from './fixtures.mjs';
const root = path.resolve(process.argv[2] || '.'); const out = process.argv[3] || 'shots'; fs.mkdirSync(out, { recursive: true });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.geojson': 'application/json', '.png': 'image/png' };
const live = process.env.LIVE;
const srv = live ? null : http.createServer((q, r) => { const p = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); if (!fs.existsSync(p)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(r); }).listen(8766);
const base = live || 'http://localhost:8766/index.html';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
// fake GPS fix in the middle of the longest run, to test the "locate me" pill
const longest = JSON.parse(fs.readFileSync(path.join(root, 'data/runs.json'))).runs.filter(r => !r.liaison).sort((a, b) => b.len - a.len)[0];
const lf = JSON.parse(fs.readFileSync(path.join(root, 'data/pistes.geojson'))).features.find(f => f.properties.id === longest.id);
const lline = lf.geometry.coordinates.sort((a, b) => b.length - a.length)[0]; const [glon, glat] = lline[Math.floor(lline.length / 2)];
const ctx = await browser.newContext({ viewport: { width: +(process.env.VW || 1400), height: +(process.env.VH || 900) }, geolocation: { longitude: glon, latitude: glat, accuracy: 15 }, permissions: ['geolocation'] });
const page = await ctx.newPage();
const errors = []; const misses = new Set();
page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', e => errors.push('[pageerror] ' + e.message));
page.on('response', r => { if (r.status() >= 400) errors.push(`[http ${r.status()}] ${r.url().slice(0, 140)}`); });
if (!live) await page.route('**/*', async route => {
  const url = route.request().url();
  if (url.startsWith('http://localhost:8766')) return route.continue();
  if (url.includes('data.geopf.fr/wms-r')) return route.fulfill({ status: 200, contentType: 'image/geotiff', headers: { 'access-control-allow-origin': '*' }, body: F.geotiff(url) });
  if (url.includes('data.geopf.fr/wmts')) return route.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: F.transparentPng });
  misses.add(url.slice(0, 120)); return route.fulfill({ status: 404, body: '' });
});
const run = JSON.parse(fs.readFileSync(path.join(root, 'data/runs.json'))).runs.filter(r => !r.liaison).sort((a, b) => b.len - a.len)[0];
const pages = [['home', ''], ['run', '#/piste/' + run.id], ['rankings', '#/classements'], ['rankings-sun', '#/classements?t=sunny&c=blue'], ['routes', '#/itineraires'], ['resorts', '#/stations?r=saint-sorlin'], ['compare', '#/comparer'], ['finder', '#/trouver'], ['method', '#/methode']];
for (const lang of ['fr', 'en']) {
  for (const [name, hash] of pages) {
    await page.goto(base + hash, { waitUntil: 'load' });
    if (lang === 'en' && name === 'home') { await page.click('button[data-lang="en"]'); }
    await page.waitForTimeout(+(process.env.WAIT || (name === 'home' || name === 'routes' || name === 'run' ? 5000 : 1500)));
    const h1 = await page.$eval('h1', e => e.textContent).catch(() => '(no h1)');
    console.log(lang, name.padEnd(13), h1.slice(0, 70));
    if (lang === 'fr' || name === 'run') await page.screenshot({ path: `${out}/${lang}-${name}.png`, fullPage: true, timeout: 60000 });
  }
}
await page.goto(base, { waitUntil: 'load' }); await page.waitForTimeout(4000);
await page.click('.maplibregl-ctrl-geolocate').catch(e => errors.push('[locate] no button: ' + e.message)); await page.waitForTimeout(2500);
console.log('LOCATE expected', longest.name, '->', await page.$eval('.here', e => (e.hidden ? '(hidden) ' : '') + e.textContent).catch(() => '(no pill)'));
await page.screenshot({ path: `${out}/locate.png` });
if (process.env.PROBE) console.log('PROBE', await page.evaluate(process.env.PROBE));
console.log('ERRORS:\n' + [...new Set(errors)].slice(0, 40).join('\n')); console.log('MISSES:\n' + [...misses].join('\n'));
await browser.close(); srv?.close();
