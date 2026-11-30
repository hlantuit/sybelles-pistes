// Language (FR default, EN toggle) and number formatting. Strings live next to the code as L('fr', 'en').
let lang = (() => { try { return localStorage.getItem('sybelles.lang') || 'fr'; } catch { return 'fr'; } })();
if (!['fr', 'en'].includes(lang)) lang = 'fr';
export const getLang = () => lang;
export const setLang = l => { lang = l; try { localStorage.setItem('sybelles.lang', l); } catch { /* private mode */ } document.documentElement.lang = l; };
export const L = (fr, en) => (lang === 'en' ? en : fr);

const nf = {};
export const fmt = (v, d = 0) => {
  if (v === null || v === undefined || Number.isNaN(v)) return '–';
  const k = lang + d; nf[k] ??= new Intl.NumberFormat(lang === 'en' ? 'en-GB' : 'fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
  return nf[k].format(v).replace(/ /g, ' ');
};
export const m = v => `${fmt(v)} m`;
export const km = (v, d = 1) => `${fmt(v / 1000, d)} km`;
export const len = v => (v >= 1000 ? km(v, v >= 10000 ? 1 : 2) : m(Math.round(v / 10) * 10));
export const deg = (v, d = 0) => `${fmt(v, d)}°`;
export const pct = v => `${fmt(v)} %`;
export const degPct = v => `${fmt(Math.tan(v * Math.PI / 180) * 100)} %`;
export const dur = s => { if (!(s >= 0)) return '–'; const mn = Math.round(s / 60); if (mn < 60) return `${mn} min`; return `${Math.floor(mn / 60)} h ${String(mn % 60).padStart(2, '0')}`; };
export const clock = s => { const mm = Math.floor(s / 60), ss = Math.round(s % 60); return `${mm}:${String(ss).padStart(2, '0')}`; };
export const monthName = (mo, short = true) => new Date(2026, mo - 1, 15).toLocaleDateString(lang === 'en' ? 'en-GB' : 'fr-FR', { month: short ? 'short' : 'long' }).replace('.', '');
export const doyDate = d => new Date(Date.UTC(2026, 0, d)).toLocaleDateString(lang === 'en' ? 'en-GB' : 'fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' });

export const COLOURS = ['green', 'blue', 'red', 'black'];
export const colourName = (c, cap) => {
  const n = { green: L('verte', 'green'), blue: L('bleue', 'blue'), red: L('rouge', 'red'), black: L('noire', 'black'), off: L('itinéraire hors-piste', 'off-piste route'), unknown: L('couleur inconnue', 'unknown colour') }[c] || c;
  return cap ? n[0].toUpperCase() + n.slice(1) : n;
};
export const colourPlural = c => ({ green: L('vertes', 'greens'), blue: L('bleues', 'blues'), red: L('rouges', 'reds'), black: L('noires', 'blacks') }[c] || c);
export const COMPASS = {
  fr: { N: 'nord', NE: 'nord-est', E: 'est', SE: 'sud-est', S: 'sud', SW: 'sud-ouest', W: 'ouest', NW: 'nord-ouest' },
  en: { N: 'north', NE: 'north-east', E: 'east', SE: 'south-east', S: 'south', SW: 'south-west', W: 'west', NW: 'north-west' },
};
export const aspectName = a8 => COMPASS[lang][a8] || a8;
export const liftType = t => ({
  chair_lift: L('télésiège', 'chairlift'), gondola: L('télécabine', 'gondola'), cable_car: L('téléphérique', 'cable car'), drag_lift: L('téléski', 'drag lift'),
  platter: L('téléski (perche)', 'button lift'), 't-bar': L('téléski (archets)', 'T-bar'), 'j-bar': L('téléski', 'J-bar'), magic_carpet: L('tapis', 'magic carpet'), rope_tow: L('fil neige', 'rope tow'), mixed_lift: L('télémix', 'mixed lift'),
}[t] || t);
