// Plain, journal-like D3 charts on the dark surface. No dual axes, no gradients for decoration.
import { L, fmt, monthName, deg, len } from './i18n.js';

const d3 = window.d3;
// slope classes (degrees): sequential, cool to warm
export const SLOPE_BINS = [[0, '#3f5f8f'], [10, '#5f9bd8'], [15, '#8fc3b4'], [20, '#e4cd78'], [25, '#efa058'], [30, '#e2653f'], [35, '#c2365a']];
export const slopeColour = s => { let c = SLOPE_BINS[0][1]; for (const [lo, col] of SLOPE_BINS) if (s >= lo) c = col; return c; };
export const PALETTE = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];

function frame(el, { w = 760, h = 260, m = { t: 14, r: 14, b: 30, l: 46 } } = {}) {
  el.innerHTML = '';
  const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${w} ${h}`).attr('role', 'img');
  return { svg, w, h, m, iw: w - m.l - m.r, ih: h - m.t - m.b, g: svg.append('g').attr('transform', `translate(${m.l},${m.t})`) };
}
function tip() { let t = document.querySelector('.tip'); if (!t) { t = document.createElement('div'); t.className = 'tip'; t.hidden = true; document.body.appendChild(t); } return t; }
function showTip(ev, html) { const t = tip(); t.innerHTML = html; t.hidden = false; const x = ev.pageX + 14, y = ev.pageY - 10; t.style.left = Math.min(x, window.scrollX + innerWidth - t.offsetWidth - 10) + 'px'; t.style.top = y + 'px'; }
const hideTip = () => { tip().hidden = true; };

// Elevation profile coloured by slope (50 m window). Optional markers: walls, steepest 100 m, split points.
export function profile(el, P, { walls = [], s100at = null, splits = true, h = 270 } = {}) {
  const narrow = el.clientWidth < 560;
  const F = frame(el, { w: narrow ? 520 : 760, h: narrow ? 300 : h, m: { t: 18, r: 12, b: 32, l: 46 } });
  const x = d3.scaleLinear().domain([0, P.at(-1)[0]]).range([0, F.iw]);
  const zmin = d3.min(P, p => p[1]), zmax = d3.max(P, p => p[1]); const pad = Math.max(20, (zmax - zmin) * 0.12);
  const y = d3.scaleLinear().domain([zmin - pad, zmax + pad * 0.6]).nice().range([F.ih, 0]);
  F.g.append('g').attr('class', 'gridline').call(d3.axisLeft(y).ticks(5).tickSize(-F.iw).tickFormat(''));
  // walls: light bands
  walls.forEach(([a, b]) => F.g.append('rect').attr('x', x(a)).attr('width', Math.max(2, x(b) - x(a))).attr('y', 0).attr('height', F.ih).attr('fill', 'rgba(226,101,63,0.10)'));
  // area, then the line coloured by slope segment
  F.g.append('path').datum(P).attr('fill', 'rgba(127,212,255,0.06)').attr('d', d3.area().x(p => x(p[0])).y0(F.ih).y1(p => y(p[1])));
  for (let i = 1; i < P.length; i++) F.g.append('line').attr('x1', x(P[i - 1][0])).attr('x2', x(P[i][0])).attr('y1', y(P[i - 1][1])).attr('y2', y(P[i][1])).attr('stroke', slopeColour(P[i][2])).attr('stroke-width', 3.2).attr('stroke-linecap', 'round');
  // split points like race intermediate times: 25 / 50 / 75 % of the length
  if (splits && P.at(-1)[0] > 600) [0.25, 0.5, 0.75].forEach((f, k) => {
    const d = P.at(-1)[0] * f; const p = P.reduce((b, q) => (Math.abs(q[0] - d) < Math.abs(b[0] - d) ? q : b));
    F.g.append('line').attr('x1', x(p[0])).attr('x2', x(p[0])).attr('y1', y(p[1]) - 4).attr('y2', y(p[1]) - 16).attr('stroke', '#93a3b8').attr('stroke-width', 1);
    F.g.append('text').attr('x', x(p[0])).attr('y', y(p[1]) - 20).attr('text-anchor', 'middle').style('font-size', '9.5px').style('letter-spacing', '.12em').style('font-weight', 700).text(`INT ${k + 1}`);
  });
  if (s100at !== null) { const p = P.reduce((b, q) => (Math.abs(q[0] - s100at) < Math.abs(b[0] - s100at) ? q : b)); F.g.append('circle').attr('cx', x(p[0])).attr('cy', y(p[1])).attr('r', 5).attr('fill', 'none').attr('stroke', '#eaf1fb').attr('stroke-width', 1.5); }
  F.g.append('g').attr('class', 'axis').attr('transform', `translate(0,${F.ih})`).call(d3.axisBottom(x).ticks(narrow ? 4 : 7).tickFormat(v => (P.at(-1)[0] >= 2000 ? fmt(v / 1000, 1) + ' km' : fmt(v) + ' m')));
  F.g.append('g').attr('class', 'axis').call(d3.axisLeft(y).ticks(5).tickFormat(v => fmt(v)));
  F.g.append('text').attr('x', -40).attr('y', -6).style('font-size', '10px').text(L('altitude (m)', 'elevation (m)'));
  // hover
  const cur = F.g.append('g').style('display', 'none'); cur.append('line').attr('y1', 0).attr('y2', F.ih).attr('stroke', '#93a3b8').attr('stroke-dasharray', '2 3'); cur.append('circle').attr('r', 4).attr('fill', '#eaf1fb');
  F.g.append('rect').attr('width', F.iw).attr('height', F.ih).attr('fill', 'transparent')
    .on('mousemove touchmove', ev => { const [mx] = d3.pointer(ev); const d = x.invert(mx); const p = P.reduce((b, q) => (Math.abs(q[0] - d) < Math.abs(b[0] - d) ? q : b)); cur.style('display', null).attr('transform', `translate(${x(p[0])},0)`); cur.select('circle').attr('cy', y(p[1]));
      showTip(ev, `${len(p[0])} · ${fmt(p[1])} m<br>${L('pente', 'slope')} <b>${deg(p[2])}</b> (${fmt(Math.tan(p[2] * Math.PI / 180) * 100)} %)`); })
    .on('mouseleave touchend', () => { cur.style('display', 'none'); hideTip(); });
}
export function slopeScale(el) {
  el.innerHTML = SLOPE_BINS.map(([lo, c], i) => `<span><i style="background:${c}"></i>${i === SLOPE_BINS.length - 1 ? '≥ ' + lo : lo + '–' + SLOPE_BINS[i + 1][0]}°</span>`).join('') + `<span><i style="background:rgba(226,101,63,.25)"></i>${L('mur (≥ 25° sur 30 m)', 'steep pitch (≥ 25° over 30 m)')}</span>`;
}

// Histogram of slope (share of length per 5° class), with the colour's typical run as a reference outline
export function slopeHist(el, hist, ref) {
  const F = frame(el, { w: 420, h: 220, m: { t: 10, r: 8, b: 30, l: 36 } });
  const labels = hist.map((_, i) => (i === hist.length - 1 ? `${i * 5}+` : `${i * 5}`));
  const x = d3.scaleBand().domain(labels).range([0, F.iw]).padding(0.18);
  const y = d3.scaleLinear().domain([0, Math.max(10, d3.max(hist), ref ? d3.max(ref) : 0)]).nice().range([F.ih, 0]);
  F.g.append('g').attr('class', 'gridline').call(d3.axisLeft(y).ticks(4).tickSize(-F.iw).tickFormat(''));
  F.g.selectAll('rect.b').data(hist).join('rect').attr('x', (_, i) => x(labels[i])).attr('width', x.bandwidth()).attr('y', v => y(v)).attr('height', v => F.ih - y(v)).attr('fill', (_, i) => slopeColour(i * 5)).attr('rx', 2)
    .on('mousemove', (ev, v) => { const i = hist.indexOf(v); showTip(ev, `${labels[i]}° : <b>${fmt(v)} %</b> ${L('de la piste', 'of the run')}`); }).on('mouseleave', hideTip);
  if (ref) F.g.append('path').datum(ref).attr('fill', 'none').attr('stroke', '#eaf1fb').attr('stroke-width', 1.2).attr('stroke-dasharray', '3 3').attr('d', d3.line().curve(d3.curveStepAfter).x((_, i) => x(labels[i]) - x.step() * x.padding() / 2).y(v => y(v)));
  F.g.append('g').attr('class', 'axis').attr('transform', `translate(0,${F.ih})`).call(d3.axisBottom(x).tickFormat(v => v + '°'));
  F.g.append('g').attr('class', 'axis').call(d3.axisLeft(y).ticks(4).tickFormat(v => v + ' %'));
}

// Sun by month × hour: share of the run in direct sun (clear sky)
export function sunGrid(el, grid, months, hours) {
  const F = frame(el, { w: 460, h: 190, m: { t: 8, r: 8, b: 28, l: 44 } });
  const x = d3.scaleBand().domain(hours).range([0, F.iw]).padding(0.06), y = d3.scaleBand().domain(months).range([0, F.ih]).padding(0.08);
  const col = d3.scaleLinear().domain([0, 50, 100]).range(['#121c2e', '#7a5a24', '#ffc861']);
  months.forEach((mo, i) => hours.forEach((h, j) => F.g.append('rect').attr('x', x(h)).attr('y', y(mo)).attr('width', x.bandwidth()).attr('height', y.bandwidth()).attr('rx', 3).attr('fill', col(grid[i][j]))
    .on('mousemove', ev => showTip(ev, `${monthName(mo, false)}, ${h} h–${h + 1} h : <b>${grid[i][j]} %</b> ${L('de la piste au soleil', 'of the run in the sun')}`)).on('mouseleave', hideTip)));
  F.g.append('g').attr('class', 'axis').attr('transform', `translate(0,${F.ih})`).call(d3.axisBottom(x).tickFormat(h => h + ' h')).select('.domain').remove();
  F.g.append('g').attr('class', 'axis').call(d3.axisLeft(y).tickFormat(mo => monthName(mo))).select('.domain').remove();
}

// Compass: which way the run faces (arrow points downhill)
export function compass(el, aspect, strength) {
  const s = 120, c = s / 2, r = 46; const a = aspect * Math.PI / 180;
  const lab = L(['N', 'E', 'S', 'O'], ['N', 'E', 'S', 'W']);
  el.innerHTML = `<svg viewBox="0 0 ${s} ${s}" class="compass" aria-hidden="true">
    <circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="#2b3b55"/>
    <path d="M${c} ${c - r}v6M${c + r} ${c}h-6M${c} ${c + r}v-6M${c - r} ${c}h6" stroke="#5e6e85"/>
    ${lab.map((t, i) => `<text x="${c + Math.sin(i * Math.PI / 2) * (r + 9)}" y="${c - Math.cos(i * Math.PI / 2) * (r + 9) + 4}" text-anchor="middle" fill="#93a3b8" font-size="10" font-weight="700">${t}</text>`).join('')}
    <line x1="${c}" y1="${c}" x2="${c + Math.sin(a) * r * (0.45 + 0.5 * strength)}" y2="${c - Math.cos(a) * r * (0.45 + 0.5 * strength)}" stroke="#ffc861" stroke-width="3" stroke-linecap="round"/>
    <circle cx="${c}" cy="${c}" r="3" fill="#eaf1fb"/></svg>`;
}

// Several profiles on one chart, x = distance from the start, y = drop below the start
export function overlay(el, series) {
  const narrow = el.clientWidth < 560;
  const F = frame(el, { w: narrow ? 520 : 760, h: narrow ? 300 : 280, m: { t: 12, r: 12, b: 32, l: 52 } });
  const x = d3.scaleLinear().domain([0, d3.max(series, s => s.P.at(-1)[0])]).range([0, F.iw]);
  const y = d3.scaleLinear().domain([d3.min(series, s => d3.min(s.P, p => p[1] - s.P[0][1])), 0]).nice().range([F.ih, 0]);
  F.g.append('g').attr('class', 'gridline').call(d3.axisLeft(y).ticks(5).tickSize(-F.iw).tickFormat(''));
  series.forEach((s, i) => F.g.append('path').datum(s.P).attr('fill', 'none').attr('stroke', s.colour || PALETTE[i]).attr('stroke-width', 2.2).attr('stroke-dasharray', s.dash ? '5 4' : null).attr('d', d3.line().x(p => x(p[0])).y(p => y(p[1] - s.P[0][1]))));
  F.g.append('g').attr('class', 'axis').attr('transform', `translate(0,${F.ih})`).call(d3.axisBottom(x).ticks(6).tickFormat(v => fmt(v / 1000, 1) + ' km'));
  F.g.append('g').attr('class', 'axis').call(d3.axisLeft(y).ticks(5).tickFormat(v => fmt(v) + ' m'));
}

// Horizontal bars for one statistic across a few items (comparison with famous runs)
export function bars(el, items, { unit = '', d = 0, max } = {}) {
  const F = frame(el, { w: 460, h: 26 * items.length + 24, m: { t: 4, r: 56, b: 20, l: 150 } });
  const x = d3.scaleLinear().domain([0, max || d3.max(items, i => i.v)]).nice().range([0, F.iw]);
  const y = d3.scaleBand().domain(items.map((_, i) => i)).range([0, F.ih]).padding(0.28);
  items.forEach((it, i) => {
    F.g.append('rect').attr('x', 0).attr('y', y(i)).attr('height', y.bandwidth()).attr('width', Math.max(1, x(it.v))).attr('rx', 3).attr('fill', it.hl ? '#ffc861' : '#3b5578');
    F.g.append('text').attr('x', -8).attr('y', y(i) + y.bandwidth() / 2 + 4).attr('text-anchor', 'end').style('font-weight', it.hl ? 800 : 500).style('fill', it.hl ? '#eaf1fb' : null).text(it.label.length > 24 ? it.label.slice(0, 23) + '…' : it.label);
    F.g.append('text').attr('x', x(it.v) + 6).attr('y', y(i) + y.bandwidth() / 2 + 4).style('font-weight', 700).text(fmt(it.v, d) + unit);
  });
}

// Stacked bar: km per colour
export function colourBar(el, byColour, total) {
  const order = ['green', 'blue', 'red', 'black', 'off'];
  el.innerHTML = `<div style="display:flex;height:10px;border-radius:999px;overflow:hidden;background:rgba(255,255,255,.05)">${order.filter(c => byColour[c]).map(c => `<i title="${c}" style="width:${byColour[c].km / total * 100}%;background:var(--${c});${c === 'black' ? 'box-shadow:inset 0 0 0 1px rgba(235,242,255,.6)' : ''}"></i>`).join('')}</div>`;
}
