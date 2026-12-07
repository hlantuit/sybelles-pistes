// Router and pages. Hash routes: #/ (map), #/piste/<id>, #/classements, #/itineraires, #/stations, #/comparer, #/trouver, #/methode
import { L, getLang, setLang, fmt, m, len, deg, pct, degPct, dur, monthName, doyDate, colourName, colourPlural, aspectName, liftType, COLOURS } from './i18n.js';
import { D, init, load, runName, resortName, liftName, liftLabel, sunWord, winterSun, summary, slopeFeel, similar, runUrl } from './data.js';
import { createMap, BOUNDS } from './map.js';
import * as C from './charts.js';

const $ = (s, r = document) => r.querySelector(s); const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dot = c => `<i class="dot ${c}"></i>`;
const runA = r => `<a href="${runUrl(r.id)}">${dot(r.colour)}${esc(runName(r))}</a>`;
const bib = (n, cls = '') => `<span class="bib ${n <= 3 ? 'p' + n : ''} ${cls}">${n}</span>`;
const norm = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const RESORT_SHORT = { corbier: 'Le Corbier', toussuire: 'La Toussuire', bottieres: 'Les Bottières', 'saint-jean': "St-Jean-d'Arves", 'saint-sorlin': "St-Sorlin-d'Arves", 'saint-colomban': 'St-Colomban' };
const rs = id => RESORT_SHORT[id] || resortName(id);
const liftIco = `<svg class="lift-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M2 5l20-3"/><path d="M12 3.5V10"/><rect x="7" y="10" width="10" height="7" rx="2"/><path d="M9 17v3M15 17v3"/></svg>`;
const flagIco = `<svg viewBox="0 0 32 32" fill="none"><path d="M9 4v25" stroke="#eaf1fb" stroke-width="2" stroke-linecap="round"/><path d="M10 5h14l-3 5 3 5H10z" fill="#eaf1fb" opacity=".92"/></svg>`;
let mapApi = null; // the home map is kept alive between visits

// ---------- shell ----------
const NAV = [['', () => L('Carte', 'Map')], ['classements', () => L('Classements', 'Rankings')], ['itineraires', () => L('Itinéraires', 'Routes')], ['stations', () => L('Stations', 'Resorts')], ['comparer', () => L('Comparer', 'Compare')], ['trouver', () => L('Trouve-moi une piste', 'Find me a run')], ['methode', () => L('Méthode', 'Method')]];
function shell() {
  $('#nav').innerHTML = NAV.map(([k, t]) => `<a href="#/${k}" data-k="${k}">${t()}</a>`).join('');
  $$('.lang button').forEach(b => b.classList.toggle('on', b.dataset.lang === getLang()));
  $('#brand-sub').textContent = L('Les pistes en chiffres', 'Every run, in numbers');
  $('#xsite').textContent = L('Neige & météo', 'Snow & weather'); $('#xsite').title = L('Prévisions neige et météo aux Sybelles', 'Snow and weather forecast for Les Sybelles');
  $('#foot').innerHTML = L(
    `Données libres : liste officielle des pistes <a href="https://www.sybelles.ski/skier-aux-sybelles/plan-des-pistes/">sybelles.ski</a> (Lumiplan), tracés et remontées <a href="https://www.openstreetmap.org/copyright">© contributeurs OpenStreetMap</a> (ODbL), relief <a href="https://geoservices.ign.fr/">IGN</a> LiDAR HD et RGE ALTI (Licence ouverte), neige Copernicus Sentinel-2. Site indépendant, sans lien avec les stations. Valeurs calculées : elles ne remplacent ni le plan officiel ni le balisage. <a href="https://hlantuit.github.io/corbier-meteo/">Neige &amp; météo au Corbier →</a>`,
    `Data: official run list <a href="https://www.sybelles.ski/skier-aux-sybelles/plan-des-pistes/">sybelles.ski</a> (Lumiplan), lines and lifts <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a> (ODbL), terrain <a href="https://geoservices.ign.fr/">IGN</a> LiDAR HD and RGE ALTI (Etalab Open Licence), snow Copernicus Sentinel-2. Independent site, not affiliated with the resorts. Computed values: they do not replace the official map or the markers on the slopes. <a href="https://hlantuit.github.io/corbier-meteo/">Snow &amp; weather at Le Corbier →</a>`);
}
function setNav(k) { $$('#nav a').forEach(a => a.classList.toggle('on', a.dataset.k === k)); }

// ---------- router ----------
async function route() {
  const h = decodeURIComponent(location.hash.replace(/^#\/?/, '')); const [page, arg] = [h.split('/')[0].split('?')[0], h.split('/').slice(1).join('/')];
  const q = new URLSearchParams(h.split('?')[1] || '');
  shell(); setNav(page === 'piste' ? '' : page); $('.tip')?.setAttribute('hidden', '');
  document.title = L('Sybelles — les pistes en chiffres', 'Sybelles — every run in numbers');
  const views = { '': home, piste: () => runPage(arg), classements: () => rankings(q), itineraires: routesPage, stations: () => stations(q), comparer: () => compare(q), trouver: finder, methode: method };
  const v = views[page] || home;
  if (v !== home) { if (mapApi) { mapApi.map.remove(); mapApi = null; } window.scrollTo(0, 0); }
  try { await v(); } catch (e) { console.warn(e); app.innerHTML = `<div class="wrap empty">${L('Page introuvable.', 'Page not found.')} <a href="#/">${L('Retour à la carte', 'Back to the map')}</a></div>`; }
}

// ---------- home: map + key figures ----------
const filt = { colours: new Set(['green', 'blue', 'red', 'black']), resort: '' };
function home() {
  if (mapApi) { mapApi.map.remove(); mapApi = null; }
  const named = D.named; const km = named.reduce((t, r) => t + r.len, 0);
  const top = Math.max(...named.map(r => r.zmax)); const bottom = Math.min(...named.map(r => r.zmin));
  const longest = [...named].sort((a, b) => b.len - a.len), steep = [...named].filter(r => r.colour !== 'off').sort((a, b) => b.slope.s100 - a.slope.s100), sunny = [...named].filter(r => r.len >= 300).sort((a, b) => winterSun(b) - winterSun(a));
  const podium = (arr, val) => `<ol class="results">${arr.slice(0, 3).map((r, i) => `<li>${bib(i + 1)}<div class="who">${runA(r)}<small>${rs(r.resort)}</small></div><div class="val">${val(r)}</div><div class="gap"></div></li>`).join('')}</ol>`;
  app.innerHTML = `
  <section class="hero"><div class="map-wrap"><div id="map"></div><div class="map-loading" id="map-loading">${L('Chargement du relief…', 'Loading terrain…')}</div>
    <div class="mapbar">
      <div class="search"><input type="search" id="q" placeholder="${L('Chercher une piste ou une remontée…', 'Search a run or a lift…')}" autocomplete="off" aria-label="${L('Chercher', 'Search')}"><div class="suggest" hidden></div></div>
      <div class="chips" id="chips">${['green', 'blue', 'red', 'black'].map(c => `<button data-c="${c}" class="${filt.colours.has(c) ? 'on' : ''}" title="${colourName(c, true)}">${dot(c)}<span class="sr-only">${colourName(c)}</span></button>`).join('')}</div>
      <select id="resort" aria-label="${L('Station', 'Resort')}"><option value="">${L('Toutes les stations', 'All resorts')}</option>${D.resorts.map(r => `<option value="${r.id}" ${filt.resort === r.id ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select>
      <button class="btn" id="b3d" aria-pressed="false">3D</button>
    </div>
    <div class="legend"><span>${dot('green')}${L('verte', 'green')}</span><span>${dot('blue')}${L('bleue', 'blue')}</span><span>${dot('red')}${L('rouge', 'red')}</span><span>${dot('black')}${L('noire', 'black')}</span><span><i class="lift"></i>${L('remontée', 'lift')}</span></div>
    <div class="mapcard" id="mapcard" hidden></div>
  </div></section>
  <section class="wrap section">
    <div class="kicker">${L('Les Sybelles en chiffres', 'Les Sybelles in numbers')}</div>
    <div class="head"><h1>${L('Toutes les pistes, mesurées une à une', 'Every run, measured one by one')}</h1></div>
    <p class="lead">${L('Longueur, dénivelé, pente, soleil, neige : chaque piste des six stations, calculée à partir du relief LiDAR de l’IGN et de la carte OpenStreetMap. Touchez une piste sur la carte pour ouvrir sa fiche.', 'Length, drop, slope, sun, snow: every run of the six resorts, computed from the IGN LiDAR terrain and the OpenStreetMap map. Tap a run on the map to open its card.')}</p>
    <div class="board" style="margin-top:18px">
      <div><span>${L('Pistes du plan officiel', 'Runs on the official map')}</span><b>${fmt(named.length)}</b><em>${L('noms et couleurs officiels', 'official names and colours')}</em></div>
      <div><span>${L('Longueur totale', 'Total length')}</span><b>${fmt(km / 1000)}<small>km</small></b><em>${L('mesurée sur les tracés', 'measured along the lines')}</em></div>
      <div><span>${L('Point le plus haut', 'Highest point')}</span><b>${fmt(top)}<small>m</small></b><em>${L('départ de piste', 'top of a run')}</em></div>
      <div><span>${L('Point le plus bas', 'Lowest point')}</span><b>${fmt(bottom)}<small>m</small></b><em>${L('arrivée de piste', 'bottom of a run')}</em></div>
      <div><span>${L('Remontées', 'Lifts')}</span><b>${fmt(D.lifts.length)}</b><em>${L('dans OSM', 'in OSM')}</em></div>
      <div><span>${L('Stations', 'Resorts')}</span><b>6</b><em>${L('reliées skis aux pieds', 'linked on skis')}</em></div>
    </div>
  </section>
  <section class="wrap section">
    <div class="head"><div><div class="kicker blue">${L('Podiums', 'Podiums')}</div><h2>${L('Les records du domaine', 'Ski-area records')}</h2></div><a class="btn" href="#/classements">${L('Tous les classements', 'All rankings')} →</a></div>
    <div class="grid g3">
      <div class="card"><h3>${L('Les plus longues', 'Longest')}</h3>${podium(longest, r => len(r.len))}</div>
      <div class="card"><h3>${L('Les plus raides', 'Steepest')}</h3>${podium(steep, r => deg(r.slope.s100))}<p class="note">${L('Pente moyenne du passage de 100 m le plus raide.', 'Mean slope of the steepest 100 m.')}</p></div>
      <div class="card"><h3>${L('Les plus ensoleillées', 'Sunniest')}</h3>${podium(sunny, r => `${fmt(winterSun(r), 1)} h`)}<p class="note">${L('Heures de soleil par jour clair, de décembre à février.', 'Hours of sun on a clear day, December to February.')}</p></div>
    </div>
  </section>
  <section class="wrap section">
    <div class="head"><div><div class="kicker">${L('Six stations', 'Six resorts')}</div><h2>${L('Un domaine, six villages', 'One ski area, six villages')}</h2></div><a class="btn" href="#/stations">${L('Détail par station', 'Resort details')} →</a></div>
    <div class="grid g3">${D.resorts.map(r => `<a class="card" href="#/stations?r=${r.id}" style="color:inherit;text-decoration:none"><h3>${esc(r.name)}</h3><div class="muted num" style="font-size:13px">${fmt(r.runs)} ${L('pistes', 'runs')} · ${fmt(r.km, 1)} km · ${fmt(r.bottom)}–${fmt(r.top)} m</div><div style="margin-top:10px" data-bar="${r.id}"></div></a>`).join('')}</div>
  </section>`;
  D.resorts.forEach(r => C.colourBar($(`[data-bar="${r.id}"]`), r.byColour, r.km));
  // map
  mapApi = createMap($('#map'), { onClick: showCard, onReady: api => { api.map.once('idle', () => { const el = $('#map-loading'); if (el) el.style.opacity = 0; }); setTimeout(() => { const el = $('#map-loading'); if (el) el.style.opacity = 0; }, 6000); applyFilter(); } });
  $$('#chips button').forEach(b => b.onclick = () => { const c = b.dataset.c; filt.colours.has(c) ? filt.colours.delete(c) : filt.colours.add(c); b.classList.toggle('on'); applyFilter(); });
  $('#resort').onchange = e => { filt.resort = e.target.value; applyFilter(); const r = D.resortById.get(filt.resort); if (r && mapApi) { const rr = D.named.filter(x => x.resort === r.id); mapApi.map.flyTo({ center: r.village, zoom: 13.2 }); } };
  let on3d = false; $('#b3d').onclick = () => { on3d = !on3d; $('#b3d').setAttribute('aria-pressed', on3d); $('#b3d').classList.toggle('primary', on3d); mapApi.set3d(on3d); };
  searchBox($('#q'), $('.suggest'), r => { showCard(r.id); });
}
function applyFilter() { if (!mapApi?.ready) return; mapApi.filter(p => { const r = D.byId.get(p.id); return r && filt.colours.has(r.colour === 'unknown' ? 'blue' : r.colour) && (!filt.resort || r.resort === filt.resort); }); }
function showCard(id) {
  const r = D.byId.get(id); if (!r || !mapApi) return; mapApi.focus(id, { top: 80, bottom: innerWidth < 640 ? 260 : 60, left: 60, right: innerWidth < 640 ? 40 : 420 });
  const c = $('#mapcard'); c.hidden = false;
  c.innerHTML = `<button class="x" aria-label="${L('Fermer', 'Close')}">×</button><h3>${dot(r.colour)}${esc(runName(r))}</h3><div class="muted" style="font-size:13px">${rs(r.resort)}${r.sector ? ' · ' + L('secteur', 'sector') + ' ' + esc(r.sector) : ''}</div>
    <div class="mini"><div><b class="t">${len(r.len)}</b><span>${L('longueur', 'length')}</span></div><div><b class="t">${fmt(r.drop)} m</b><span>${L('dénivelé', 'drop')}</span></div><div><b class="t">${deg(r.slope.s100)}</b><span>${L('max 100 m', 'steepest 100 m')}</span></div></div>
    <p style="margin:0 0 10px;font-size:14px;color:var(--ink-2)">${summary(r)}</p><a class="btn primary" href="${runUrl(r.id)}">${L('Voir la fiche', 'Open the card')} →</a>`;
  $('.x', c).onclick = () => { c.hidden = true; mapApi.select(null); };
}
function searchBox(input, box, pick) {
  let items = [], k = -1;
  const draw = () => { box.hidden = !items.length; box.innerHTML = items.map((x, i) => `<a href="${x.href}" class="${i === k ? 'on' : ''}" data-i="${i}">${x.ico}${esc(x.name)}<small>${x.sub}</small></a>`).join(''); $$('a', box).forEach(a => a.onclick = e => { const it = items[+a.dataset.i]; if (it.run && pick) { e.preventDefault(); pick(it.run); box.hidden = true; input.value = runName(it.run); } }); };
  input.oninput = () => {
    const s = norm(input.value.trim()); k = -1; if (s.length < 2) { items = []; return draw(); }
    const runs = D.named.filter(r => norm(r.name).includes(s)).sort((a, b) => norm(a.name).indexOf(s) - norm(b.name).indexOf(s)).slice(0, 8).map(r => ({ run: r, name: r.name, href: runUrl(r.id), ico: dot(r.colour), sub: rs(r.resort) }));
    const lifts = D.lifts.filter(l => l.name && norm(l.name).includes(s)).slice(0, 3).map(l => ({ name: l.name, href: '#/stations?r=' + l.resort, ico: liftIco, sub: liftType(l.type) }));
    items = [...runs, ...lifts]; draw();
  };
  input.onkeydown = e => { if (!items.length) return; if (e.key === 'ArrowDown') { k = (k + 1) % items.length; draw(); e.preventDefault(); } else if (e.key === 'ArrowUp') { k = (k - 1 + items.length) % items.length; draw(); e.preventDefault(); } else if (e.key === 'Enter') { const it = items[Math.max(0, k)]; if (it.run && pick) { pick(it.run); box.hidden = true; } else location.hash = it.href; } else if (e.key === 'Escape') { items = []; draw(); } };
  input.onblur = () => setTimeout(() => { box.hidden = true; }, 200);
}

// ---------- run page ----------
const pctRank = (r, f) => { const pool = D.named.filter(x => x.colour === r.colour && x.len >= 150); return Math.round(pool.filter(x => f(x) < f(r)).length / Math.max(1, pool.length - 1) * 100); };
async function runPage(id) {
  const r = D.byId.get(id); if (!r) throw new Error('no run ' + id);
  document.title = `${runName(r)} — Sybelles`;
  const [profiles, famous] = await Promise.all([load('profiles.json'), load('famous.json')]);
  const P = profiles[r.id];
  const cs = D.colourStats[r.colour];
  const rng = D.meta.colourRange?.[r.colour];
  const sw = sunWord(r);
  const steeperThan = r.colour in D.colourStats && !r.liaison ? pctRank(r, x => x.slope.s100) : null;
  const pillsHtml = [
    `<span class="pill">${dot(r.colour)}${r.liaison ? L('liaison', 'link') : colourName(r.colour, true)}</span>`,
    `<span class="pill">${esc(resortName(r.resort))}</span>`,
    r.sector ? `<span class="pill">${L('secteur', 'sector')} ${esc(r.sector)}</span>` : '',
    r.flag > 0 ? `<span class="pill hard">${L('plus dure que sa couleur', 'harder than its colour')}</span>` : r.flag < 0 ? `<span class="pill easy">${L('plus facile que sa couleur', 'easier than its colour')}</span>` : '',
    r.lit ? `<span class="pill">${L('éclairée', 'floodlit')}</span>` : '', r.colour === 'off' ? `<span class="pill warn">${L('non damée, non sécurisée', 'not groomed, not patrolled')}</span>` : '',
    r.looseEnd ? `<span class="pill warn" title="${L('La fin de cette piste ne rejoint rien sur OSM (lacune probable de la carte)', 'This run’s end joins nothing on OSM (probably a map gap)')}">${L('connexion incertaine (OSM)', 'uncertain connection (OSM)')}</span>` : '',
  ].join('');
  const linkList = (arr, kind) => arr.length ? `<ul class="links">${arr.map(([lid, d]) => `<li>${liftIco}<span>${esc(liftLabel(lid))}</span><small>${d < 30 ? L('directement', 'directly') : L(`${len(d)} de piste`, `${len(d)} of skiing`)}</small></li>`).join('')}</ul>` : `<p class="note">${kind}</p>`;
  const runList = ids => ids.map(i => D.byId.get(i)).filter(Boolean).map(x => `<li>${dot(x.colour)}<a href="${runUrl(x.id)}">${esc(runName(x))}</a><small>${len(x.len)}</small></li>`).join('');
  app.innerHTML = `<div class="wrap">
  <div class="runhead"><div class="flag ${r.colour}" style="--c:var(--${r.colour === 'unknown' ? 'ink-3' : r.colour})">${flagIco}</div>
    <div style="flex:1;min-width:240px"><div class="kicker">${L('Fiche piste', 'Run card')}</div><h1>${esc(runName(r))}</h1><div class="meta">${pillsHtml}</div></div>
    <div class="startfinish"><div><i>START</i><br>${fmt(r.top)} m</div><span class="faint">→</span><div><i>${L('ARRIVÉE', 'FINISH')}</i><br>${fmt(r.bottom)} m</div></div></div>
  <p class="summary">${summary(r)}</p>
  <section class="section"><div class="board">
    <div><span>${L('Longueur', 'Length')}</span><b>${r.len >= 1000 ? fmt(r.len / 1000, 2) + '<small>km</small>' : fmt(r.len) + '<small>m</small>'}</b><em>${L('le long de la pente', 'along the slope')} ${len(r.len3d)}</em></div>
    <div><span>${L('Dénivelé', 'Vertical drop')}</span><b>${fmt(r.drop)}<small>m</small></b><em>${fmt(r.top)} → ${fmt(r.bottom)} m</em></div>
    <div><span>${L('Pente moyenne', 'Mean slope')}</span><b>${deg(r.slope.mean)}</b><em>${degPct(r.slope.mean)} · ${L('médiane', 'median')} ${deg(r.slope.median)}</em></div>
    <div><span>${L('Le plus raide (100 m)', 'Steepest 100 m')}</span><b>${deg(r.slope.s100)}</b><em>${degPct(r.slope.s100)} · 50 m : ${deg(r.slope.s50)}</em></div>
    <div><span>${L('Durée', 'Time')}</span><b class="t">${dur(r.time.relax)}</b><em>${L('tranquille', 'relaxed')} · ${L('sportif', 'sporty')} ${dur(r.time.sport)}</em></div>
    <div><span>${L('Indice de difficulté', 'Difficulty index')}</span><b>${fmt(r.score, 1)}<small>/10</small></b><em>${L('calculé sur la pente', 'computed from slope')}</em></div>
  </div></section>
  <section class="grid g21">
    <div class="card"><h3>${L('Profil de la piste', 'Run profile')}</h3><div class="chart" id="c-prof"></div><div class="scale" id="c-scale"></div>
      <p class="note">${L('Couleur = pente sur 50 m, mesurée dans le sens de la descente. INT 1–3 : points intermédiaires à 25, 50 et 75 % de la longueur ; cercle : début du passage de 100 m le plus raide.', 'Colour = slope over 50 m, measured in the direction of travel. INT 1–3: split points at 25, 50 and 75 % of the length; circle: start of the steepest 100 m.')}
      ${r.walls.length ? L(` ${r.walls.length} mur${r.walls.length > 1 ? 's' : ''} (≥ 25° sur au moins 30 m).`, ` ${r.walls.length} steep pitch${r.walls.length > 1 ? 'es' : ''} (≥ 25° over at least 30 m).`) : ''}
      ${r.flats.length ? L(` ${r.flats.length} replat${r.flats.length > 1 ? 's' : ''} de plus de 60 m (moins de 2,5°) : gardez de la vitesse.`, ` ${r.flats.length} flat stretch${r.flats.length > 1 ? 'es' : ''} over 60 m (under 2.5°): keep your speed.`) : ''}</p></div>
    <div class="card"><h3>${L('Difficulté', 'Difficulty')}</h3>
      <div class="scorebar">${rng ? `<i class="rng" style="left:${rng[0] * 10}%;width:${(rng[1] - rng[0]) * 10}%"></i>` : ''}<i class="mk" style="left:${r.score * 10}%"><b class="t">${fmt(r.score, 1)}</b></i><div class="ticks"><span>0</span><span>5</span><span>10</span></div></div>
      <p style="margin:0;font-size:14px">${r.liaison ? '' : steeperThan !== null ? L(`Son passage le plus raide dépasse celui de <b>${steeperThan} %</b> des ${colourPlural(r.colour)} du domaine.`, `Its steepest pitch is steeper than that of <b>${steeperThan} %</b> of the area’s ${colourPlural(r.colour)}.`) : ''}</p>
      <dl class="kv" style="margin-top:12px">
        <dt>${L('Part au-dessus de 15°', 'Share above 15°')}</dt><dd>${pct(r.share[15])}</dd><dt>${L('au-dessus de 25°', 'above 25°')}</dt><dd>${pct(r.share[25])}</dd><dt>${L('au-dessus de 30°', 'above 30°')}</dt><dd>${pct(r.share[30])}</dd><dt>${L('au-dessus de 35°', 'above 35°')}</dt><dd>${pct(r.share[35])}</dd>
        <dt>${L('Régularité', 'Evenness')}</dt><dd>${r.regularity < 3 ? L('très régulière', 'very even') : r.regularity < 5 ? L('assez régulière', 'fairly even') : L('variée', 'varied')} <span class="faint">(σ ${fmt(r.regularity, 1)}°)</span></dd>
        <dt>${L('Sinuosité', 'Winding')}</dt><dd>× ${fmt(r.sinuosity, 2)}</dd>
      </dl>
      <p class="note">${L('Bande claire : plage habituelle d’une ', 'Light band: usual range for a ')}${colourName(r.colour)}. ${L('L’indice ne voit que la pente : ni largeur, ni bosses, ni glace, ni affluence.', 'The index only sees slope: not width, moguls, ice or crowds.')} ${slopeFeel(r.slope.s100)[0].toUpperCase() + slopeFeel(r.slope.s100).slice(1)} ${L('au plus raide.', 'at its steepest.')}</p></div>
  </section>
  <section class="grid g3 section">
    <div class="card"><h3>${L('Répartition des pentes', 'Slope distribution')}</h3><div class="chart" id="c-hist"></div><p class="note">${L('Part de la longueur par classe de 5°. Pointillé : la ', 'Share of the length per 5° class. Dotted: the typical ')}${colourName(r.colour)} ${L('typique du domaine.', 'of the area.')}</p></div>
    <div class="card"><h3>${L('Soleil', 'Sun')}</h3><div style="display:flex;gap:14px;align-items:center"><div id="c-comp"></div><div style="font-size:14px"><b>${L('Orientée', 'Faces')} ${aspectName(r.aspect8)}</b><br><span class="muted">${sw.t}</span><br><span class="muted">${L('matin', 'morning')} ${r.sun.am} % · ${L('après-midi', 'afternoon')} ${r.sun.pm} %</span></div></div><div class="chart" id="c-sun" style="margin-top:8px"></div><p class="note">${L('Part de la piste au soleil direct par ciel clair, le 15 du mois (heure locale), ombre des crêtes comprise.', 'Share of the run in direct sun on a clear day, the 15th of each month (local time), ridge shadows included.')}</p></div>
    <div class="card"><h3>${L('Neige', 'Snow')}</h3><div class="snowdots" aria-label="${r.snow.idx}/5">${[1, 2, 3, 4, 5].map(i => `<i class="${i <= r.snow.idx ? 'on' : ''}"></i>`).join('')}</div>
      <p style="font-size:14px">${[L('Enneigement fragile', 'Fragile snow cover'), L('Enneigement plutôt fragile', 'Rather fragile snow cover'), L('Enneigement moyen', 'Average snow cover'), L('Enneigement plutôt sûr', 'Rather reliable snow cover'), L('Enneigement très sûr', 'Very reliable snow cover')][r.snow.idx - 1]}.
      ${L(`Le bas de la piste (${fmt(r.snow.zLow)} m) se comporte comme un terrain plat à <b>${fmt(r.snow.effZ)} m</b> une fois son exposition au soleil prise en compte.`, `The lower part (${fmt(r.snow.zLow)} m) behaves like flat ground at <b>${fmt(r.snow.effZ)} m</b> once its sun exposure is accounted for.`)}</p>
      ${r.melt ? `<p style="font-size:14px">${L('Au printemps, la neige y disparaît d’habitude vers le', 'In spring the snow usually disappears around')} <b>${doyDate(r.melt.doy)}</b> <span class="muted">(${doyDate(r.melt.min)} – ${doyDate(r.melt.max)}, ${r.melt.n} ${L('printemps', 'springs')})</span>.</p>` : ''}
      <p class="note">${L('Indice indicatif (altitude et soleil d’hiver) ; la neige de culture et le damage changent beaucoup la réalité. Fonte : images Sentinel-2.', 'Indicative index (elevation and winter sun); snowmaking and grooming change a lot in reality. Melt-out: Sentinel-2 images.')}</p></div>
  </section>
  <section class="grid g2 section">
    <div class="card"><h3>${L('Sur la carte', 'On the map')}</h3><div class="minimap" id="mini"></div></div>
    <div class="card"><h3>${L('Comment y aller, et après ?', 'How to get there, and then?')}</h3>
      <div class="caps" style="margin:6px 0 2px">${L('Pour rejoindre le départ', 'To reach the start')}</div>${linkList(r.access, L('Aucune remontée trouvée en amont (lacune possible de la carte).', 'No lift found upstream (possible map gap).'))}
      <div class="caps" style="margin:12px 0 2px">${L('En bas de la piste', 'At the bottom')}</div>${linkList(r.below, L('Pas de remontée à proximité de l’arrivée.', 'No lift near the finish.'))}
      ${r.next.length ? `<div class="caps" style="margin:12px 0 2px">${L('Pistes qui suivent', 'Runs that follow')}</div><ul class="links">${runList(r.next)}</ul>` : ''}
      ${r.prev.length ? `<div class="caps" style="margin:12px 0 2px">${L('Pistes qui y mènent', 'Runs that lead here')}</div><ul class="links">${runList(r.prev)}</ul>` : ''}</div>
  </section>
  ${r.liaison ? '' : `<section class="grid g2 section">
    <div class="card"><h3>${L('Pistes qui lui ressemblent', 'Similar runs')}</h3><ol class="results">${similar(r).map((x, i) => `<li>${bib(i + 1)}<div class="who">${runA(x)}<small>${rs(x.resort)} · ${len(x.len)} · ${fmt(x.drop)} m</small></div><div class="val">${deg(x.slope.s100)}</div><div class="gap"></div></li>`).join('')}</ol><p class="note">${L('Selon longueur, dénivelé, pente et soleil. Valeur : le plus raide sur 100 m.', 'By length, drop, slope and sun. Value: steepest 100 m.')}</p></div>
    <div class="card"><h3>${L('Face aux pistes mythiques', 'Against legendary runs')}</h3><div class="caps">${L('Dénivelé (m)', 'Vertical drop (m)')}</div><div class="chart" id="c-fam1"></div><div class="caps" style="margin-top:10px">${L('Le plus raide sur 100 m (°)', 'Steepest 100 m (°)')}</div><div class="chart" id="c-fam2"></div><p class="note">${L('Mêmes calculs (OSM + relief IGN) pour les pistes célèbres ; certaines y sont incomplètes.', 'Same computation (OSM + IGN terrain) for the famous runs; some are incomplete in OSM.')}</p></div>
  </section>`}
  <p class="note">${L('Source : ', 'Source: ')}${r.official === 'line' ? L('tracé du plan officiel des Sybelles (Lumiplan), absent d’OpenStreetMap', 'line from the official Sybelles map (Lumiplan), missing from OpenStreetMap') + (r.osm.length ? ' · ' : '') : ''}${r.osm.slice(0, 8).map(o => `<a href="https://www.openstreetmap.org/way/${o}">OSM ${o}</a>`).join(' · ')} — ${L('une erreur ? corrigez la carte OpenStreetMap, le site suivra.', 'a mistake? fix the OpenStreetMap map and the site will follow.')}</p>
  </div>`;
  if (P) { C.profile($('#c-prof'), P, { walls: r.walls, s100at: r.slope.s100at }); C.slopeScale($('#c-scale')); }
  const ref = r.colour in D.colourStats ? (() => { const pool = D.named.filter(x => x.colour === r.colour && x.len >= 150); return r.hist.map((_, i) => pool.reduce((t, x) => t + x.hist[i], 0) / pool.length); })() : null;
  C.slopeHist($('#c-hist'), r.hist, ref);
  C.compass($('#c-comp'), r.aspect, r.aspectStrength); C.sunGrid($('#c-sun'), r.sun.grid, D.meta.months, D.meta.hours);
  if (!r.liaison) {
    const fam = famous.filter(f => f.len >= 500);
    C.bars($('#c-fam1'), [{ label: runName(r), v: r.drop, hl: true }, ...fam.map(f => ({ label: `${f.name} (${f.resort})`, v: f.drop }))]);
    C.bars($('#c-fam2'), [{ label: runName(r), v: r.slope.s100, hl: true }, ...fam.map(f => ({ label: `${f.name} (${f.resort})`, v: f.slope.s100 }))], { unit: '°' });
  }
  const mini = createMap($('#mini'), { mini: true, onClick: x => { location.hash = runUrl(x); }, onReady: api => { api.focus(r.id, 40); api.filter(p => p.id === r.id || true); } });
  mapApi = mini;
}

// ---------- rankings ----------
const RANKINGS = [
  { k: 'longest', t: () => L('Les plus longues', 'Longest'), v: r => r.len, f: r => len(r.len), gap: (a, b) => `−${len(a - b)}` },
  { k: 'drop', t: () => L('Le plus de dénivelé', 'Biggest drop'), v: r => r.drop, f: r => `${fmt(r.drop)} m`, gap: (a, b) => `−${fmt(a - b)} m` },
  { k: 'steep', t: () => L('Les plus raides', 'Steepest'), v: r => r.slope.s100, f: r => deg(r.slope.s100, 1), gap: (a, b) => `−${fmt(a - b, 1)}°`, note: () => L('Passage de 100 m le plus raide.', 'Steepest 100 m section.') },
  { k: 'beginner', t: () => L('Pour débuter', 'For beginners'), pool: r => ['green', 'blue'].includes(r.colour) && r.len >= 300 && r.flats.length <= 1, v: r => -r.score - r.slope.s100 / 10, f: r => `${fmt(r.score, 1)}/10`, gap: () => '', note: () => L('Vertes et bleues de plus de 300 m, les plus douces d’abord, sans trop de replats. Valeur : indice de difficulté.', 'Greens and blues over 300 m, gentlest first, without many flat stretches. Value: difficulty index.') },
  { k: 'sunny', t: () => L('Les plus ensoleillées', 'Sunniest'), pool: r => r.len >= 300, v: r => winterSun(r), f: r => `${fmt(winterSun(r), 1)} h`, gap: (a, b) => `−${fmt(a - b, 1)} h`, note: () => L('Heures de soleil par jour clair, décembre à février.', 'Hours of sun on a clear day, December to February.') },
  { k: 'shady', t: () => L('Les plus à l’ombre', 'Shadiest'), pool: r => r.len >= 300, v: r => -winterSun(r), f: r => `${fmt(winterSun(r), 1)} h`, gap: () => '', note: () => L('Bonne neige froide, mais il fait frais.', 'Good cold snow, but chilly.') },
  { k: 'snow', t: () => L('Neige la plus sûre', 'Most reliable snow'), pool: r => r.len >= 300, v: r => r.snow.effZ, f: r => `${'●'.repeat(r.snow.idx)} · ${L('arrivée', 'bottom')} ${fmt(r.bottom)} m`, gap: () => '', note: () => L('Pistes de plus de 300 m. Classement selon l’altitude du bas de la piste, corrigée de l’ensoleillement : une piste à l’ombre garde sa neige comme si elle était plus haut. Valeur : indice de neige (1–5) et altitude réelle d’arrivée.', 'Runs over 300 m. Ranked by the elevation of the lower part, corrected for sun: a shaded run keeps its snow as if it were higher. Value: snow index (1–5) and real bottom elevation.') },
  { k: 'even', t: () => L('Les plus régulières', 'Most even'), pool: r => r.len >= 800, v: r => -r.regularity, f: r => `σ ${fmt(r.regularity, 1)}°`, gap: () => '', note: () => L('Plus de 800 m, la pente varie le moins : idéal pour enchaîner les virages.', 'Over 800 m, slope varies least: ideal for linking turns.') },
  { k: 'melt', t: () => L('Fondent le plus tard', 'Latest melt-out'), pool: r => !!r.melt, v: r => r.melt.doy, f: r => doyDate(r.melt.doy), gap: () => '', note: () => L('Date habituelle de disparition de la neige au printemps (Sentinel-2).', 'Usual date when the snow disappears in spring (Sentinel-2).') },
];
function rankings(q) {
  const k = q.get('t') || 'longest'; const col = q.get('c') || ''; const res = q.get('r') || '';
  const R = RANKINGS.find(x => x.k === k) || RANKINGS[0];
  const pool = D.named.filter(r => r.colour !== 'unknown' && (k === 'steep' || r.colour !== 'off') && (!R.pool || R.pool(r)) && (!col || r.colour === col) && (!res || r.resort === res) && r.len >= 100);
  const list = pool.sort((a, b) => R.v(b) - R.v(a)).slice(0, 25);
  const url = o => '#/classements?' + new URLSearchParams({ t: k, c: col, r: res, ...o });
  // surprises: hardest and easiest of each colour
  const surprise = COLOURS.map(c => { const p = D.named.filter(r => r.colour === c && r.len >= 250).sort((a, b) => b.score - a.score); return { c, hard: p[0], easy: p.at(-1) }; });
  app.innerHTML = `<div class="wrap section"><div class="kicker">${L('Classements', 'Rankings')}</div><h1>${L('Le classement des pistes', 'The run standings')}</h1>
  <p class="lead">${L('Comme un tableau de résultats : qui est la plus longue, la plus raide, la plus ensoleillée ? Filtrez par couleur ou par station.', 'Like a results board: which run is the longest, the steepest, the sunniest? Filter by colour or resort.')}</p>
  <div class="tabs" style="margin-top:16px">${RANKINGS.filter(x => x.k !== 'melt' || D.named.some(r => r.melt)).map(x => `<button data-k="${x.k}" class="${x.k === k ? 'on' : ''}">${x.t()}</button>`).join('')}</div>
  <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:12px"><div class="seg" id="fc"><button data-c="" class="${!col ? 'on' : ''}">${L('Toutes', 'All')}</button>${COLOURS.map(c => `<button data-c="${c}" class="${col === c ? 'on' : ''}">${dot(c)} ${colourName(c, true)}</button>`).join('')}</div>
  <select id="fr"><option value="">${L('Toutes les stations', 'All resorts')}</option>${D.resorts.map(r => `<option value="${r.id}" ${res === r.id ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select></div>
  <div class="card"><ol class="results">${list.map((r, i) => `<li>${bib(i + 1)}<div class="who">${runA(r)}<small>${rs(r.resort)}${r.sector ? ' · ' + esc(r.sector) : ''}</small></div><div class="val">${R.f(r)}</div><div class="gap">${i ? R.gap(R.v(list[0]), R.v(r)) : ''}</div></li>`).join('') || `<li class="empty">${L('Aucune piste.', 'No run.')}</li>`}</ol>${R.note ? `<p class="note">${R.note()}</p>` : ''}</div>
  </div>
  <section class="wrap section"><div class="kicker blue">${L('Surprises', 'Surprises')}</div><h2>${L('Plus dures, ou plus faciles, que leur couleur', 'Harder, or easier, than their colour')}</h2>
  <p class="lead">${L('L’indice de difficulté ne regarde que la pente. Voici les pistes qui sortent du lot dans chaque couleur.', 'The difficulty index only looks at slope. These runs stand out within each colour.')}</p>
  <div class="grid g4" style="margin-top:14px">${surprise.map(s => `<div class="card"><div class="caps">${dot(s.c)} ${colourPlural(s.c)}</div>
    ${s.hard ? `<p style="margin:10px 0 4px">${L(`La ${colourName(s.c)} la plus dure`, `The hardest ${colourName(s.c)}`)}</p><div style="font-weight:800">${runA(s.hard)}</div><div class="muted num" style="font-size:13px">${rs(s.hard.resort)} · ${fmt(s.hard.score, 1)}/10 · ${deg(s.hard.slope.s100)}</div>` : ''}
    ${s.easy && s.easy !== s.hard ? `<p style="margin:12px 0 4px">${L(`La ${colourName(s.c)} la plus facile`, `The easiest ${colourName(s.c)}`)}</p><div style="font-weight:800">${runA(s.easy)}</div><div class="muted num" style="font-size:13px">${rs(s.easy.resort)} · ${fmt(s.easy.score, 1)}/10 · ${deg(s.easy.slope.s100)}</div>` : ''}</div>`).join('')}</div></section>`;
  $$('.tabs button').forEach(b => b.onclick = () => { location.hash = url({ t: b.dataset.k }); });
  $$('#fc button').forEach(b => b.onclick = () => { location.hash = url({ c: b.dataset.c }); });
  $('#fr').onchange = e => { location.hash = url({ r: e.target.value }); };
}

// ---------- routes ----------
let G = null;
const stepIco = s => (s.kind === 'lift' ? liftIco : dot(D.byId.get(s.ref)?.colour || 'unknown'));
function routeFeatures(rt) {
  return rt.edges.map(i => ({ type: 'Feature', properties: { k: G.edges[i][2] }, geometry: { type: 'LineString', coordinates: G.geom[i] } }));
}
function routeProfile(rt) { let d = 0; const P = [[0, G.nodes[G.edges[rt.edges[0]][0]][2], 0]]; rt.edges.forEach(i => { const e = G.edges[i]; d += e[4]; const z0 = G.nodes[e[0]][2], z1 = G.nodes[e[1]][2]; P.push([d, z1, e[2] === 0 && e[4] > 0 ? Math.max(0, Math.atan((z0 - z1) / e[4]) * 180 / Math.PI) : 0]); }); return P; }
const capName = c => [null, L('verte', 'green'), L('bleue ou plus facile', 'blue or easier'), L('rouge ou plus facile', 'red or easier'), L('toutes couleurs', 'any colour')][c];
function stepsHtml(rt, max = 60) {
  const st = rt.steps; const cut = st.length > max;
  return `<ol class="splits">${st.slice(0, max).map(s => `<li class="${s.kind}"><span class="ico">${stepIco(s)}</span><span>${s.kind === 'lift' ? esc(liftLabel(s.ref)) : (() => { const r = D.byId.get(s.ref); return r ? `<a href="${runUrl(r.id)}">${esc(runName(r))}</a>` : ''; })()}</span><small>${s.kind === 'lift' ? '↑ ' + fmt(s.zTo) + ' m' : len(s.len) + ' · ' + fmt(s.zTo) + ' m'}</small></li>`).join('')}${cut ? `<li><span></span><span class="faint">… ${st.length - max} ${L('étapes de plus', 'more steps')}</span><small></small></li>` : ''}</ol>`;
}
function routeCard(id, kick, title, rt, desc) {
  if (!rt || !rt.edges?.length) return '';
  return `<div class="card routecard" id="rc-${id}"><div class="kicker ${kick}">${title[0]}</div><h3>${title[1]}</h3><p class="muted" style="margin:4px 0 0;font-size:14px">${desc}</p>
  <div class="board"><div><span>${L('Ski', 'Skiing')}</span><b>${fmt(rt.ski / 1000, 1)}<small>km</small></b></div><div><span>${L('Dénivelé', 'Drop')}</span><b>${fmt(rt.drop)}<small>m</small></b></div><div><span>${rt.lifts ? L('Durée', 'Time') : L('Durée', 'Time')}</span><b class="t">${dur(rt.time)}</b></div>${rt.lifts ? `<div><span>${L('Remontées', 'Lifts')}</span><b>${rt.lifts}</b></div>` : ''}</div>
  <div class="chart" data-prof="${id}"></div>
  ${rt.maybeLonger ? `<p class="warnline">⚠ ${L('La fin ne rejoint rien sur OpenStreetMap : la descente est peut-être plus longue (lacune de la carte, pas un cul-de-sac).', 'The end joins nothing on OpenStreetMap: the descent may well be longer (a map gap, not a dead end).')}</p>` : ''}
  <details style="margin-top:8px"><summary class="caps" style="cursor:pointer">${L('Étapes', 'Steps')} (${rt.steps.length})</summary>${stepsHtml(rt)}</details>
  <button class="btn" data-show="${id}" style="margin-top:10px">${L('Voir sur la carte', 'Show on the map')} ↑</button></div>`;
}
async function routesPage() {
  const [routes, graph] = await Promise.all([load('routes.json'), load('graph.json')]); G = graph;
  const R = {}; const reg = (id, rt) => { R[id] = rt; return id; };
  const vr = routes.villages.filter(v => !v.missing);
  const cards = [
    routeCard(reg('longest', routes.longest), '', [L('Record', 'Record'), L('La plus longue descente sans remontée', 'The longest descent without a lift')], routes.longest, L('Le plus long enchaînement de pistes qu’on puisse skier sans jamais reprendre une remontée.', 'The longest chain of runs you can ski without ever taking a lift.')),
    routeCard(reg('drop', routes.mostDrop), '', [L('Record', 'Record'), L('Le plus grand dénivelé d’une traite', 'The biggest drop in one go')], routes.mostDrop, L(`De ${fmt(routes.mostDrop.top)} m à ${fmt(routes.mostDrop.bottom)} m sans remonter.`, `From ${fmt(routes.mostDrop.top)} m down to ${fmt(routes.mostDrop.bottom)} m without a lift.`)),
    ...routes.byColour.map((rt, i) => routeCard(reg('cap' + (i + 1), rt), 'blue', [L('Par niveau', 'By level'), L(`La plus longue descente — ${capName(i + 1)}`, `The longest descent — ${capName(i + 1)}`)], rt, L('Sans jamais passer sur une piste plus difficile.', 'Never on a harder run.'))),
    routeCard(reg('tour', routes.tour), '', [L('Grand tour', 'Grand tour'), L('Le tour des Sybelles', 'The Sybelles tour')], routes.tour, routes.tour ? L(`Départ et retour au Corbier en passant par ${routes.tour.order.slice(1, -1).map(rs).join(', ')}, par des pistes rouges ou plus faciles, au plus court.`, `Start and finish at Le Corbier via ${routes.tour.order.slice(1, -1).map(rs).join(', ')}, on red or easier runs, the quickest way.`) : ''),
    routeCard(reg('toureasy', routes.tourEasy), 'blue', [L('Grand tour', 'Grand tour'), L('Le tour en bleu', 'The blue tour')], routes.tourEasy, routes.tourEasy ? L(`Le même principe sur des bleues et des vertes : ${routes.tourEasy.order.map(rs).join(' → ')}.`, `Same idea on blues and greens: ${routes.tourEasy.order.map(rs).join(' → ')}.`) : ''),
  ].join('');
  const vcards = vr.map(v => [routeCard(reg('vl-' + v.resort, v.longest), '', [rs(v.resort), L('La plus longue descente jusqu’au village', 'The longest descent to the village')], v.longest, L(`Arrivée au front de neige (${fmt(v.at[2])} m).`, `Finish at the front de neige (${fmt(v.at[2])} m).`)),
    v.easiest ? routeCard(reg('ve-' + v.resort, v.easiest), 'blue', [rs(v.resort), L('Redescendre au village le plus facilement', 'The easiest way back to the village')], v.easiest, L(`Du haut de ${liftLabel(v.easiest.fromLift)}, ${capName(v.easiest.cap)}.`, `From the top of ${liftLabel(v.easiest.fromLift)}, ${capName(v.easiest.cap)}.`)) : ''].join('')).join('');
  const missingTour = D.resorts.filter(r => routes.tour && !routes.tour.order.includes(r.id));
  app.innerHTML = `<div class="wrap section"><div class="kicker">${L('Itinéraires', 'Routes')}</div><h1>${L('Les grandes descentes du domaine', 'The great descents of the area')}</h1>
  <p class="lead">${L('Le domaine vu comme un réseau : les pistes descendent, les remontées montent. Voici les records, les tours et un calculateur d’itinéraire.', 'The ski area as a network: runs go down, lifts go up. Here are the records, the tours and a route planner.')}</p></div>
  <div class="wrap"><div class="minimap" id="rmap" style="height:min(56vh,520px)"></div><p class="note" id="rmap-note">${L('Choisissez un itinéraire ci-dessous. Trait plein : piste ; pointillé : remontée. Points jaunes : fins de piste qui ne rejoignent rien sur OSM.', 'Pick a route below. Solid: run; dotted: lift. Yellow dots: run ends that join nothing on OSM.')}</p></div>
  <section class="wrap section"><div class="kicker blue">${L('Calculateur', 'Planner')}</div><h2>${L('D’une station à l’autre', 'From one resort to another')}</h2>
    <div class="card" style="margin-top:12px"><div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
      <label>${L('De', 'From')} <select id="pf">${D.resorts.map(r => `<option value="${r.id}">${esc(r.name)}</option>`).join('')}</select></label>
      <label>${L('à', 'to')} <select id="pt">${D.resorts.map((r, i) => `<option value="${r.id}" ${i === 4 ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select></label>
      <div class="seg" id="pc">${[1, 2, 3, 4].map(c => `<button data-c="${c}" class="${c === 2 ? 'on' : ''}">${[null, dot('green'), dot('blue'), dot('red'), dot('black')][c]} ${[null, L('vertes', 'greens'), L('≤ bleues', '≤ blues'), L('≤ rouges', '≤ reds'), L('toutes', 'all')][c]}</button>`).join('')}</div>
      <button class="btn primary" id="pgo">${L('Calculer', 'Plan')}</button></div><div id="pres" style="margin-top:12px"></div></div></section>
  <section class="wrap section"><div class="head"><div><div class="kicker">${L('Records', 'Records')}</div><h2>${L('Records et tours', 'Records and tours')}</h2></div></div><div class="grid g2">${cards}</div>
  ${missingTour.length ? `<p class="note">${L('Non atteintes par le tour : ', 'Not reached by the tour: ')}${missingTour.map(r => esc(r.name)).join(', ')} ${L('— sur OSM, les liaisons manquent ou ne se rejoignent pas (vérifier la carte).', '— on OSM the links are missing or do not join (map to check).')}</p>` : ''}</section>
  <section class="wrap section"><div class="kicker blue">${L('Retour au village', 'Back to the village')}</div><h2>${L('Du sommet au front de neige', 'From the top to the village')}</h2><div class="grid g2" style="margin-top:12px">${vcards}</div></section>`;
  const q = await load('quality.json');
  const looseMarks = q.loose.filter(l => l.end).map(l => ({ type: 'Feature', properties: { k: 'loose' }, geometry: { type: 'Point', coordinates: l.at } }));
  const map = createMap($('#rmap'), { mini: true, onClick: x => { location.hash = runUrl(x); }, onReady: api => { api.marks(looseMarks); show('longest', false); } });
  mapApi = map;
  const show = (id, scroll = true) => {
    const rt = R[id]; if (!rt || !map.ready) return; const f = routeFeatures(rt); const all = f.flatMap(x => x.geometry.coordinates);
    const ends = [{ type: 'Feature', properties: { k: 'start' }, geometry: { type: 'Point', coordinates: all[0] } }, { type: 'Feature', properties: { k: 'end' }, geometry: { type: 'Point', coordinates: all.at(-1) } }];
    map.route(f, [...looseMarks, ...ends]); map.fit([[Math.min(...all.map(p => p[0])), Math.min(...all.map(p => p[1]))], [Math.max(...all.map(p => p[0])), Math.max(...all.map(p => p[1]))]], 40);
    $$('.routecard').forEach(c => c.style.outline = c.id === 'rc-' + id ? '1px solid rgba(255,200,97,.5)' : '');
    if (scroll) $('#rmap').scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  Object.entries(R).forEach(([id, rt]) => { const el = $(`[data-prof="${id}"]`); if (el && rt?.edges?.length) C.profile(el, routeProfile(rt), { splits: false, h: 200 }); });
  $$('[data-show]').forEach(b => b.onclick = () => show(b.dataset.show));
  let cap = 2; $$('#pc button').forEach(b => b.onclick = () => { cap = +b.dataset.c; $$('#pc button').forEach(x => x.classList.toggle('on', x === b)); });
  $('#pgo').onclick = () => {
    const from = routes.villages.find(v => v.resort === $('#pf').value), to = routes.villages.find(v => v.resort === $('#pt').value);
    const out = $('#pres'); if (!from?.at || !to?.at) { out.innerHTML = `<p class="note">${L('Village introuvable dans le réseau OSM.', 'Village not found in the OSM network.')}</p>`; return; }
    const ni = ll => G.nodes.findIndex(n => n[0] === ll[0] && n[1] === ll[1] && n[2] === ll[2]);
    const rt = plan(ni(from.at), ni(to.at), cap);
    if (!rt) { out.innerHTML = `<p class="warnline">${L('Pas d’itinéraire trouvé à ce niveau. Essayez une couleur plus difficile — ou c’est une lacune de la carte OSM.', 'No route found at this level. Try a harder colour — or it is a gap in the OSM map.')}</p>`; return; }
    R.plan = rt;
    out.innerHTML = `<div class="board"><div><span>${L('Ski', 'Skiing')}</span><b>${fmt(rt.ski / 1000, 1)}<small>km</small></b></div><div><span>${L('Remontées', 'Lifts')}</span><b>${rt.lifts}</b></div><div><span>${L('Durée estimée', 'Estimated time')}</span><b class="t">${dur(rt.time)}</b></div></div><div style="margin-top:10px">${stepsHtml(rt, 80)}</div><p class="note">${L('Durée : ski à allure tranquille, remontées avec 3 min d’attente. Aucune information d’ouverture : vérifiez sur place.', 'Time: relaxed skiing, lifts with a 3-min wait. No opening information: check on site.')}</p>`;
    show('plan');
  };
}
function plan(src, dst, cap) {
  if (src < 0 || dst < 0) return null;
  const out = new Map(); G.edges.forEach((e, i) => { if (e[2] === 0 && e[6] > cap) return; (out.get(e[0]) || out.set(e[0], []).get(e[0])).push(i); });
  const dist = new Map([[src, 0]]), prev = new Map(); const q = [[0, src]]; const seen = new Set();
  while (q.length) { q.sort((a, b) => a[0] - b[0]); const [d, u] = q.shift(); if (seen.has(u)) continue; seen.add(u); if (u === dst) break; for (const i of out.get(u) || []) { const e = G.edges[i]; const nd = d + e[5]; if (nd < (dist.get(e[1]) ?? Infinity)) { dist.set(e[1], nd); prev.set(e[1], i); q.push([nd, e[1]]); } } }
  if (!dist.has(dst)) return null;
  const edges = []; let v = dst; while (v !== src) { const i = prev.get(v); edges.unshift(i); v = G.edges[i][0]; }
  const steps = []; let ski = 0, time = 0, lifts = 0;
  edges.forEach(i => { const e = G.edges[i]; time += e[5]; if (e[2] === 0) ski += e[4]; if (e[2] === 1) lifts++; if (e[2] === 2) return; const last = steps.at(-1); if (last && last.ref === e[3]) { last.len += e[4]; last.zTo = G.nodes[e[1]][2]; } else steps.push({ kind: e[2] === 1 ? 'lift' : 'run', ref: e[3], len: e[4], zTo: G.nodes[e[1]][2] }); });
  return { edges, steps, ski, time, lifts };
}

// ---------- resorts ----------
function stations(q) {
  const sel = q.get('r') || 'corbier'; const r = D.resortById.get(sel) || D.resorts[0];
  const rr = D.named.filter(x => x.resort === r.id);
  const best = (f, fmtv, filter = () => true) => { const x = rr.filter(filter).sort((a, b) => f(b) - f(a))[0]; return x ? `${runA(x)} <span class="muted num">${fmtv(x)}</span>` : '–'; };
  const sortK = q.get('s') || 'len';
  const cols = [['name', L('Piste', 'Run')], ['len', L('Longueur', 'Length')], ['drop', L('Dénivelé', 'Drop')], ['top', L('Départ', 'Top')], ['mean', L('Pente moy.', 'Mean slope')], ['s100', L('Max 100 m', 'Max 100 m')], ['score', L('Indice', 'Index')], ['sun', L('Soleil', 'Sun')], ['snow', L('Neige', 'Snow')]];
  const val = (x, k) => ({ name: x.name, len: x.len, drop: x.drop, top: x.top, mean: x.slope.mean, s100: x.slope.s100, score: x.score, sun: winterSun(x), snow: x.snow.idx }[k]);
  const sorted = [...rr].sort((a, b) => (sortK === 'name' ? a.name.localeCompare(b.name) : val(b, sortK) - val(a, sortK)));
  const ls = D.lifts.filter(l => l.resort === r.id);
  app.innerHTML = `<div class="wrap section"><div class="kicker">${L('Stations', 'Resorts')}</div><h1>${esc(r.name)}</h1>
  <div class="tabs" style="margin-top:14px">${D.resorts.map(x => `<button data-r="${x.id}" class="${x.id === r.id ? 'on' : ''}">${esc(rs(x.id))}</button>`).join('')}</div>
  <div class="board"><div><span>${L('Pistes', 'Runs')}</span><b>${r.runs}</b></div><div><span>${L('Longueur', 'Length')}</span><b>${fmt(r.km, 1)}<small>km</small></b></div><div><span>${L('Altitudes', 'Elevations')}</span><b>${fmt(r.bottom)}–${fmt(r.top)}<small>m</small></b></div><div><span>${L('Remontées', 'Lifts')}</span><b>${r.lifts}</b></div>
    ${['green', 'blue', 'red', 'black'].map(c => `<div><span>${dot(c)} ${colourPlural(c)}</span><b>${r.byColour[c]?.n || 0}</b><em>${fmt(r.byColour[c]?.km || 0, 1)} km</em></div>`).join('')}</div>
  <div style="margin-top:12px" id="rbar"></div>
  <div class="grid g4 section">
    <div class="card"><div class="caps">${L('La plus longue', 'Longest')}</div><div style="margin-top:6px">${best(x => x.len, x => len(x.len))}</div></div>
    <div class="card"><div class="caps">${L('La plus raide', 'Steepest')}</div><div style="margin-top:6px">${best(x => x.slope.s100, x => deg(x.slope.s100), x => x.colour !== 'off')}</div></div>
    <div class="card"><div class="caps">${L('La plus ensoleillée', 'Sunniest')}</div><div style="margin-top:6px">${best(x => winterSun(x), x => fmt(winterSun(x), 1) + ' h', x => x.len >= 300)}</div></div>
    <div class="card"><div class="caps">${L('Pour débuter', 'For beginners')}</div><div style="margin-top:6px">${best(x => -x.score, x => fmt(x.score, 1) + '/10', x => ['green', 'blue'].includes(x.colour) && x.len >= 300)}</div></div>
  </div>
  <div class="card"><h3>${L('Toutes les pistes', 'All runs')}</h3><div class="tablewrap"><table class="data"><thead><tr>${cols.map(([k, t]) => `<th data-s="${k}">${t}${k === sortK ? ' ↓' : ''}</th>`).join('')}</tr></thead><tbody>
  ${sorted.map(x => `<tr><td>${runA(x)}</td><td>${len(x.len)}</td><td>${fmt(x.drop)} m</td><td>${fmt(x.top)} m</td><td>${deg(x.slope.mean)}</td><td>${deg(x.slope.s100)}</td><td>${fmt(x.score, 1)}</td><td>${fmt(winterSun(x), 1)} h</td><td>${'●'.repeat(x.snow.idx)}<span class="faint">${'●'.repeat(5 - x.snow.idx)}</span></td></tr>`).join('')}</tbody></table></div></div>
  <div class="card" style="margin-top:16px"><h3>${L('Remontées', 'Lifts')}</h3><div class="tablewrap"><table class="data"><thead><tr><th>${L('Nom', 'Name')}</th><th>${L('Type', 'Type')}</th><th>${L('Longueur', 'Length')}</th><th>${L('Dénivelé', 'Rise')}</th><th>${L('Haut', 'Top')}</th><th>${L('Durée', 'Ride')}</th></tr></thead><tbody>
  ${ls.sort((a, b) => b.zt - a.zt).map(l => `<tr><td>${liftIco} ${esc(l.name || '–')}</td><td>${liftType(l.type)}</td><td>${len(l.len)}</td><td>${fmt(l.zt - l.zb)} m</td><td>${fmt(l.zt)} m</td><td>${dur(l.time)}${l.dur ? '' : ' ≈'}</td></tr>`).join('')}</tbody></table></div><p class="note">${L('≈ : durée estimée (vitesse type), sinon durée indiquée sur OSM.', '≈: estimated ride time (typical speed), otherwise the OSM value.')}</p></div></div>`;
  C.colourBar($('#rbar'), r.byColour, r.km);
  $$('.tabs button').forEach(b => b.onclick = () => { location.hash = '#/stations?r=' + b.dataset.r; });
  $$('th[data-s]').forEach(th => th.onclick = () => { location.hash = `#/stations?r=${r.id}&s=${th.dataset.s}`; });
}

// ---------- compare ----------
async function compare(q) {
  const [profiles, famous] = await Promise.all([load('profiles.json'), load('famous.json')]);
  let ids = (q.get('ids') || '').split(',').filter(i => D.byId.has(i) || famous.some(f => 'f:' + f.id === i));
  if (!ids.length) { const l = [...D.named].sort((a, b) => b.len - a.len); ids = [l[0].id, D.named.filter(r => r.colour === 'red').sort((a, b) => b.drop - a.drop)[0].id]; }
  const items = ids.map(i => (i.startsWith('f:') ? (() => { const f = famous.find(x => 'f:' + x.id === i); return { id: i, name: `${f.name} (${f.resort})`, colour: 'black', r: f, P: f.profile, famous: true }; })() : { id: i, name: runName(D.byId.get(i)), colour: D.byId.get(i).colour, r: D.byId.get(i), P: profiles[i] }));
  const setIds = a => { location.hash = '#/comparer?ids=' + a.join(','); };
  const rows = [[L('Longueur', 'Length'), x => len(x.len)], [L('Dénivelé', 'Drop'), x => `${fmt(x.drop)} m`], [L('Départ', 'Top'), x => `${fmt(x.top)} m`], [L('Arrivée', 'Bottom'), x => `${fmt(x.bottom)} m`], [L('Pente moyenne', 'Mean slope'), x => deg(x.slope.mean)], [L('Max 100 m', 'Max 100 m'), x => deg(x.slope.s100)], [L('Max 50 m', 'Max 50 m'), x => deg(x.slope.s50)], [L('> 30°', '> 30°'), x => pct(x.share[30])], [L('Indice', 'Index'), x => `${fmt(x.score, 1)}/10`], [L('Soleil (déc.–fév.)', 'Sun (Dec–Feb)'), x => (x.sun ? `${fmt(winterSun(x), 1)} h` : '–')], [L('Orientation', 'Aspect'), x => aspectName(x.aspect8)]];
  app.innerHTML = `<div class="wrap section"><div class="kicker">${L('Comparer', 'Compare')}</div><h1>${L('Face à face', 'Head to head')}</h1>
  <p class="lead">${L('Jusqu’à quatre pistes côte à côte, y compris des pistes célèbres d’autres stations.', 'Up to four runs side by side, including famous runs from other resorts.')}</p>
  <div class="card" style="margin-top:14px"><div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">${items.map((it, i) => `<span class="pill" style="border-color:${C.PALETTE[i]}">${dot(it.colour)}${esc(it.name)} <button data-rm="${i}" style="border:0;background:none;color:var(--ink-3);cursor:pointer">×</button></span>`).join('')}
    ${items.length < 4 ? `<div class="search" style="position:relative;flex:1 1 220px;max-width:320px"><input type="search" id="cq" placeholder="${L('Ajouter une piste…', 'Add a run…')}" style="width:100%"><div class="suggest" hidden></div></div>
    <select id="cf"><option value="">${L('+ piste célèbre', '+ famous run')}</option>${famous.map(f => `<option value="f:${f.id}">${esc(f.name)} (${esc(f.resort)})</option>`).join('')}</select>` : ''}</div>
  <div class="chart" id="c-ov" style="margin-top:14px"></div><div class="scale">${items.map((it, i) => `<span><i style="background:${C.PALETTE[i]}"></i>${esc(it.name)}</span>`).join('')}</div><p class="note">${L('Distance depuis le départ et dénivelé sous le départ.', 'Distance from the start and drop below the start.')}</p></div>
  <div class="card" style="margin-top:16px"><div class="tablewrap"><table class="data"><thead><tr><th></th>${items.map((it, i) => `<th style="color:${C.PALETTE[i]}">${esc(it.name)}</th>`).join('')}</tr></thead><tbody>${rows.map(([t, f]) => `<tr><td>${t}</td>${items.map(it => `<td>${f(it.r)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></div></div>`;
  C.overlay($('#c-ov'), items.filter(i => i.P).map((it, i) => ({ P: it.P, colour: C.PALETTE[items.indexOf(it)], dash: it.famous })));
  $$('[data-rm]').forEach(b => b.onclick = () => setIds(ids.filter((_, i) => i !== +b.dataset.rm)));
  if ($('#cq')) searchBox($('#cq'), $('#cq').nextElementSibling, r => setIds([...ids, r.id]));
  if ($('#cf')) $('#cf').onchange = e => { if (e.target.value) setIds([...ids, e.target.value]); };
}

// ---------- finder ----------
const FQ = { level: 'easy', sun: 'any', time: 'any', length: 'any', shape: 'any', resort: '' };
function finder() {
  const qs = [
    ['level', L('Votre niveau', 'Your level'), [['first', L('Premiers jours', 'First days')], ['easy', L('À l’aise sur les bleues', 'Happy on blues')], ['good', L('À l’aise sur les rouges', 'Happy on reds')], ['expert', L('Rien ne me fait peur', 'Bring it on')]]],
    ['sun', L('Soleil ou ombre ?', 'Sun or shade?'), [['any', L('Peu importe', 'Either')], ['sun', L('Soleil', 'Sun')], ['shade', L('Ombre (neige froide)', 'Shade (cold snow)')]]],
    ['time', L('Quand ?', 'When?'), [['any', L('Peu importe', 'Any time')], ['am', L('Le matin', 'Morning')], ['pm', L('L’après-midi', 'Afternoon')]]],
    ['length', L('Longueur', 'Length'), [['any', L('Peu importe', 'Either')], ['long', L('Longue', 'Long')], ['short', L('Courte', 'Short')]]],
    ['shape', L('Style', 'Style'), [['any', L('Peu importe', 'Either')], ['even', L('Régulière, pour enchaîner', 'Even, to link turns')], ['varied', L('Variée, avec du relief', 'Varied, with some pitches')]]],
  ];
  const range = { first: [0, 2.6], easy: [1.5, 4.8], good: [3.5, 7], expert: [5.5, 10] }[FQ.level];
  const cols = { first: ['green', 'blue'], easy: ['green', 'blue'], good: ['blue', 'red'], expert: ['red', 'black'] }[FQ.level];
  const scored = D.named.filter(r => r.len >= 200 && cols.includes(r.colour) && (!FQ.resort || r.resort === FQ.resort)).map(r => {
    let s = 0; const why = [];
    const mid = (range[0] + range[1]) / 2; s -= Math.abs(r.score - mid) * 1.2; if (r.score >= range[0] && r.score <= range[1]) why.push(L('à votre niveau', 'at your level')); else s -= 3;
    if (FQ.level === 'first' && r.flats.length) s -= 1.5 * r.flats.length;
    const ws = winterSun(r);
    if (FQ.sun === 'sun') { s += ws / 1.5; if (ws > 5) why.push(L('très ensoleillée', 'very sunny')); }
    if (FQ.sun === 'shade') { s += (8 - ws) / 1.5; if (ws < 3) why.push(L('à l’ombre', 'shaded')); }
    if (FQ.time === 'am') { s += r.sun.am / 25; if (r.sun.am > 60) why.push(L('soleil du matin', 'morning sun')); }
    if (FQ.time === 'pm') { s += r.sun.pm / 25; if (r.sun.pm > 60) why.push(L('soleil de l’après-midi', 'afternoon sun')); }
    if (FQ.length === 'long') { s += Math.log(r.len / 500) * 2; if (r.len > 1800) why.push(L('longue', 'long')); }
    if (FQ.length === 'short') s -= Math.log(r.len / 500) * 2;
    if (FQ.shape === 'even') { s -= r.regularity / 2; if (r.regularity < 3.5) why.push(L('régulière', 'even')); }
    if (FQ.shape === 'varied') { s += r.regularity / 2 + r.walls.length * 0.5; if (r.walls.length) why.push(L('quelques passages raides', 'a few steep pitches')); }
    return { r, s, why };
  }).sort((a, b) => b.s - a.s).slice(0, 8);
  app.innerHTML = `<div class="wrap section"><div class="kicker">${L('Trouve-moi une piste', 'Find me a run')}</div><h1>${L('Quelle piste pour vous ?', 'Which run for you?')}</h1>
  <p class="lead">${L('Répondez à quelques questions, on cherche parmi toutes les pistes du domaine.', 'Answer a few questions and we search every run of the area.')}</p>
  <div class="grid g12" style="margin-top:16px"><div class="card">
  ${qs.map(([k, t, opts]) => `<div class="q"><div>${t}</div><div class="seg" data-q="${k}">${opts.map(([v, lab]) => `<button data-v="${v}" class="${FQ[k] === v ? 'on' : ''}">${lab}</button>`).join('')}</div></div>`).join('')}
  <div class="q"><div>${L('Station', 'Resort')}</div><select id="fres"><option value="">${L('Toutes', 'All')}</option>${D.resorts.map(r => `<option value="${r.id}" ${FQ.resort === r.id ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select></div>
  <div class="q" style="margin-top:20px"><div>${L('Ou : une piste comme…', 'Or: a run like…')}</div><div class="search" style="position:relative"><input type="search" id="like" placeholder="${L('le nom d’une piste que vous aimez', 'a run you like')}" style="width:100%"><div class="suggest" hidden></div></div></div></div>
  <div class="card" id="fout"><h3>${L('Nos suggestions', 'Our picks')}</h3><ol class="results">${scored.map((x, i) => `<li>${bib(i + 1)}<div class="who">${runA(x.r)}<small>${rs(x.r.resort)} · ${len(x.r.len)} · ${fmt(x.r.score, 1)}/10</small><div class="why">${x.why.join(' · ') || summary(x.r)}</div></div><div class="val"></div><div class="gap"></div></li>`).join('') || `<li class="empty">${L('Aucune piste ne correspond.', 'No run matches.')}</li>`}</ol></div></div></div>`;
  $$('[data-q]').forEach(g => $$('button', g).forEach(b => b.onclick = () => { FQ[g.dataset.q] = b.dataset.v; finder(); }));
  $('#fres').onchange = e => { FQ.resort = e.target.value; finder(); };
  searchBox($('#like'), $('#like').nextElementSibling, r => {
    $('#fout').innerHTML = `<h3>${L('Comme', 'Like')} ${esc(runName(r))}</h3><ol class="results">${similar(r, D.named, 8).map((x, i) => `<li>${bib(i + 1)}<div class="who">${runA(x)}<small>${rs(x.resort)} · ${len(x.len)} · ${fmt(x.drop)} m · ${deg(x.slope.s100)}</small><div class="why">${summary(x)}</div></div><div class="val"></div><div class="gap"></div></li>`).join('')}</ol>`;
  });
}

// ---------- method ----------
async function method() {
  const q = await load('quality.json');
  const ex = [[8, L('piste de débutant, tapis', 'nursery slope')], [12, L('verte typique', 'typical green')], [17, L('bleue typique', 'typical blue')], [24, L('rouge typique', 'typical red')], [27, L('noire typique', 'typical black')], [35, L('très raide pour une piste', 'very steep for a run')]];
  app.innerHTML = `<div class="wrap section prose"><div class="kicker">${L('Méthode', 'Method')}</div><h1>${L('D’où viennent les chiffres', 'Where the numbers come from')}</h1>
  <h3>${L('Degrés ou pourcentage ?', 'Degrees or percent?')}</h3>
  <p>${L('Les pentes sont données en degrés, avec le pourcentage entre parenthèses (100 % = 45°). Repères mesurés sur le domaine :', 'Slopes are given in degrees, with the percentage alongside (100 % = 45°). Benchmarks measured on the area:')}</p>
  <table class="data" style="max-width:520px"><tbody>${ex.map(([d, t]) => `<tr><td>${t}</td><td>${deg(d)}</td><td>${degPct(d)}</td></tr>`).join('')}</tbody></table>
  <h3>${L('Les pistes', 'The runs')}</h3>
  <p>${L('La référence est le plan officiel des pistes de <a href="https://www.sybelles.ski/skier-aux-sybelles/plan-des-pistes/">sybelles.ski</a> (carte interactive Lumiplan) : seules les pistes qui y figurent sont gardées, avec leur nom et leur couleur officiels. Les tracés viennent d’OpenStreetMap ; une piste officielle absente d’OSM est dessinée d’après le tracé GPS du plan officiel quand il existe.', 'The reference is the official run map of <a href="https://www.sybelles.ski/skier-aux-sybelles/plan-des-pistes/">sybelles.ski</a> (Lumiplan interactive map): only runs that appear on it are kept, with their official name and colour. Lines come from OpenStreetMap; an official run missing from OSM is drawn from the official map’s GPS line when there is one.')}</p>
  <p>${L('Tracés, couleurs et noms viennent d’OpenStreetMap (OSM). Les tronçons portant le même nom et la même couleur qui se touchent forment une piste ; quand une piste a des variantes, les chiffres suivent le plus long chemin de haut en bas. Les extrémités distantes de moins de 25 m sont raccordées ; les remontées sont reliées aux pistes à moins de 80 m de leurs gares. Une piste absente d’OSM n’apparaît pas ici, mais cela ne veut pas dire qu’elle n’existe pas. Les itinéraires hors-piste et les pistes du col du Glandon (inutilisées) sont volontairement exclus.', 'Lines, colours and names come from OpenStreetMap (OSM). Touching pieces with the same name and colour form a run; when a run has variants, the numbers follow the longest top-to-bottom path. Ends less than 25 m apart are joined; lifts are linked to runs within 80 m of their stations. A run missing from OSM does not appear here, which does not mean it does not exist. Off-piste routes and the Col du Glandon runs (unused) are left out on purpose.')}</p>
  <h3>${L('Le relief', 'The terrain')}</h3>
  <p>${L('Altitudes : modèle numérique de terrain LiDAR HD de l’IGN (relevé laser, 50 cm), complété par le RGE ALTI là où il manque, échantillonné tous les ~1,8 m puis tous les 5 m le long de chaque piste. La pente est celle de la piste dans le sens de la descente, sur ±10 m : une route taillée dans un versant raide reste douce, comme pour le skieur.', 'Elevations: IGN LiDAR HD terrain model (laser survey, 50 cm), with the RGE ALTI where it is missing, sampled every ~1.8 m and then every 5 m along each run. The slope is the run’s own slope in the direction of travel, over ±10 m: a road cut into a steep hillside stays gentle, as it is for the skier.')}</p>
  <h3>${L('L’indice de difficulté', 'The difficulty index')}</h3>
  <p>${L('Une note de 0 à 10 qui combine le passage de 100 m le plus raide (65 %) et le 90e centile de la pente (35 %), calée sur le domaine : verte typique ≈ 2, bleue ≈ 4, rouge ≈ 6, noire ≈ 7,5. Une piste est signalée « plus dure » ou « plus facile » que sa couleur quand elle sort de la plage habituelle. La largeur, les bosses, la glace, la visibilité et l’affluence ne sont pas prises en compte.', 'A 0–10 score combining the steepest 100 m (65 %) and the 90th percentile of slope (35 %), calibrated on the area: typical green ≈ 2, blue ≈ 4, red ≈ 6, black ≈ 7.5. A run is flagged “harder” or “easier” than its colour when it leaves the usual range. Width, moguls, ice, visibility and crowds are not taken into account.')}</p>
  <h3>${L('Le soleil', 'The sun')}</h3>
  <p>${L('Pour un point tous les 25 m, l’horizon est calculé dans 72 directions jusqu’à 9 km (relief à ~21 m, courbure terrestre incluse). Le soleil éclaire la piste s’il est au-dessus de cet horizon et du plan de la pente. Calcul par ciel clair, le 15 de chaque mois, toutes les 15 minutes, heure locale.', 'For a point every 25 m, the horizon is computed in 72 directions out to 9 km (terrain at ~21 m, earth curvature included). The run is in the sun when the sun is above that horizon and above the slope’s own plane. Clear sky, 15th of each month, every 15 minutes, local time.')}</p>
  <h3>${L('La neige', 'Snow')}</h3>
  <p>${L('L’indice 1–5 prend l’altitude du cinquième le plus bas de la piste, décalée selon le soleil d’hiver reçu (une pente plein sud fond comme un terrain plat 250 à 300 m plus bas ; une pente nord se comporte comme un terrain plus haut). Indicatif : la neige de culture et le damage ne sont pas modélisés. La date de fonte vient des images Sentinel-2 (classification « neige » à 20 m) des printemps 2019 à 2026 : c’est la date médiane où moins de la moitié de la piste reste blanche — souvent après la fermeture.', 'The 1–5 index takes the elevation of the lowest fifth of the run, shifted by the winter sun it gets (a south slope melts like flat ground 250–300 m lower; a north slope behaves like higher ground). Indicative: snowmaking and grooming are not modelled. The melt-out date comes from Sentinel-2 images (20 m “snow” class) of springs 2019–2026: the median date when less than half of the run is still white — often after closing.')}</p>
  <h3>${L('Itinéraires', 'Routes')}</h3>
  <p>${L('Le domaine est un graphe : chaque tronçon de piste va du point haut au point bas, chaque remontée du bas vers le haut. Durées : ski à allure tranquille (verte 16 km/h, bleue 22, rouge et noire 25), remontées à leur durée OSM ou à une vitesse type, plus 3 minutes d’attente. Aucune information d’ouverture ou de fermeture n’est utilisée.', 'The area is a graph: each piece of run goes from its high end to its low end, each lift from bottom to top. Times: relaxed skiing (green 16 km/h, blue 22, red and black 25), lifts at their OSM duration or a typical speed, plus a 3-minute wait. No opening or closing information is used.')}</p>
  <h3>${L('Qualité de la carte OSM', 'OSM map quality')}</h3>
  <p>${L(`Carte OSM du ${q.osmTimestamp?.slice(0, 10)} : ${q.runs} pistes nommées, ${q.liaisons} liaisons sans nom, ${q.splitRuns} pistes découpées en plusieurs tronçons. Extrémités qui ne rejoignent rien (à vérifier, ce ne sont pas forcément des culs-de-sac) :`, `OSM map of ${q.osmTimestamp?.slice(0, 10)}: ${q.runs} named runs, ${q.liaisons} unnamed links, ${q.splitRuns} runs split into several pieces. Ends that join nothing (to check, not necessarily dead ends):`)}</p>
  <ul>${q.loose.map(l => `<li>${dot(l.colour)} ${esc(l.name || L('sans nom', 'unnamed'))} — ${l.end ? L('fin', 'end') : L('début', 'start')} · <a href="https://www.openstreetmap.org/edit?way=${l.osm}">${L('modifier sur OSM', 'edit on OSM')}</a></li>`).join('')}</ul>
  ${q.official ? `<h3>${L('Écarts avec le plan officiel', 'Differences with the official map')}</h3>
  <p>${L('Sur le plan officiel mais sans tracé (ni OSM, ni GPS officiel) : ', 'On the official map but with no line (neither OSM nor official GPS): ')}${q.official.missing.map(x => `${dot(x.colour)} ${esc(x.name)}`).join(', ') || '–'}.</p>
  <p>${L('Ajoutées d’après le tracé officiel : ', 'Added from the official line: ')}${q.official.added.map(x => `${dot(x.colour)} ${esc(x.name)}`).join(', ') || '–'}.</p>
  <p>${L('Pistes OSM écartées car absentes du plan officiel : ', 'OSM runs left out because they are not on the official map: ')}${q.official.dropped.filter(x => x.name).map(x => `${dot(x.colour)} ${esc(x.name)}`).join(', ') || '–'}.</p>` : ''}
  ${q.mixedNames.length ? `<p>${L('Noms portés par plusieurs couleurs (traités comme des pistes distinctes) : ', 'Names carried by several colours (treated as separate runs): ')}${q.mixedNames.map(([n, c]) => `${esc(n)} (${c.map(x => colourName(x)).join('/')})`).join(', ')}.</p>` : ''}
  <h3>${L('Mettre à jour', 'Updating')}</h3>
  <p>${L('Le code et les données sont publics. Une action GitHub mensuelle relance <code>node scripts/fetch-osm.mjs</code> puis <code>node scripts/build.mjs</code> ; toute correction faite sur OpenStreetMap apparaît ici le mois suivant.', 'The code and data are public. A monthly GitHub Action reruns <code>node scripts/fetch-osm.mjs</code> then <code>node scripts/build.mjs</code>; any fix made on OpenStreetMap shows up here the following month.')}</p>
  <p class="note">${L('Calculé le', 'Built on')} ${D.meta.built?.slice(0, 10)}. ${esc(D.meta.dem)}.</p></div>`;
}

// ---------- start ----------
$$('.lang button').forEach(b => b.onclick = () => { setLang(b.dataset.lang); route(); });
setLang(getLang());
window.addEventListener('hashchange', route);
init().then(route).catch(e => { console.error(e); app.innerHTML = `<div class="wrap empty">${L('Les données n’ont pas pu être chargées.', 'The data could not be loaded.')}</div>`; });
