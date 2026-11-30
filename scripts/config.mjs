// Pipeline settings: area, resorts, famous comparison runs, model constants.

// Download box. It also catches parts of Alpe d'Huez (south-west) and Albiez-Montrond (east): those are removed by
// their OSM ski-area outlines (landuse=winter_sports) and by KEEP below.
export const BBOX = { s: 45.15, w: 6.12, n: 45.33, e: 6.36 };
export const KEEP = { s: 45.17, e: 6.33 }; // midpoint must be north of s and west of e
export const OTHER_AREAS = /alpe d.huez|albiez/i;
// Left out on purpose: off-piste routes (OSM piste:difficulty=freeride, shown orange) and the Col du Glandon runs,
// which nobody uses (owner's knowledge of the area).
export const EXCLUDE_DIFFICULTY = new Set(['freeride', 'extreme']);
export const EXCLUDE_NAMES = /col du glandon/i;

// Resorts: a run belongs to the resort whose reference point is nearest to the run's bottom half.
// `village` = the front de neige used for "top to village" routes.
export const RESORTS = [
  { id: 'corbier', name: 'Le Corbier', ref: [6.268, 45.239], village: [6.2685, 45.2397] },
  { id: 'toussuire', name: 'La Toussuire', ref: [6.258, 45.255], village: [6.2585, 45.2555] },
  { id: 'bottieres', name: 'Les Bottières', ref: [6.296, 45.266], village: [6.2965, 45.2655] },
  { id: 'saint-jean', name: "Saint-Jean-d'Arves", ref: [6.268, 45.213], village: [6.2675, 45.2135] },
  { id: 'saint-sorlin', name: "Saint-Sorlin-d'Arves", ref: [6.229, 45.219], village: [6.2290, 45.2195] },
  { id: 'saint-colomban', name: 'Saint-Colomban-des-Villards', ref: [6.232, 45.293], village: [6.2320, 45.2935] },
];

// Famous French runs, computed with the same method (OSM + IGN). `match` is a regex on the OSM name.
export const FAMOUS = [
  { id: 'sarenne', name: 'La Sarenne', resort: "L'Alpe d'Huez", match: '^(la )?sarenne$', bbox: [45.07, 6.04, 45.14, 6.16], d: 'advanced' },
  { id: 'tunnel', name: 'Le Tunnel', resort: "L'Alpe d'Huez", match: '^(le )?tunnel$', bbox: [45.10, 6.08, 45.14, 6.15], d: 'advanced' },
  { id: 'face', name: 'La Face de Bellevarde', resort: "Val d'Isère", match: '^(la )?face( de bellevarde)?$', bbox: [45.43, 6.94, 45.47, 7.00], d: 'advanced' },
  { id: 'grand-couloir', name: 'Le Grand Couloir', resort: 'Courchevel', match: 'grand couloir', bbox: [45.36, 6.60, 45.42, 6.67], d: 'advanced' },
];

// French colour order (OSM in France: novice = green, easy = blue, intermediate = red, advanced/expert = black)
export const COLOUR = { novice: 'green', easy: 'blue', intermediate: 'red', advanced: 'black', expert: 'black', freeride: 'off', '': 'unknown' };
export const RANK = { green: 1, blue: 2, red: 3, black: 4, off: 5, unknown: 2 };

// Snapping and sampling
export const SNAP_M = 25;          // run ends within this distance of another run are joined
export const LIFT_SNAP_M = 80;     // lift stations are joined to runs within this distance
export const STEP_M = 5;           // profile sampling step along a run
export const DEM_RES = 2.5;        // mercator metres per pixel for the fine DEM (≈ 1.8 m on the ground)
export const COARSE_RES = 30;      // mercator metres per pixel for the horizon DEM (≈ 21 m)
export const HORIZON_KM = 9;

// Skiing and lift speeds used for times (m/s)
export const SKI_SPEED = { green: 4.5, blue: 6, red: 7, black: 7, off: 5, unknown: 6 }; // relaxed pace incl. short stops
export const LIFT_SPEED = { chair_lift: 2.3, gondola: 5, cable_car: 8, drag_lift: 2.8, 't-bar': 2.8, 'j-bar': 2.5, platter: 2.6, rope_tow: 1.5, magic_carpet: 0.6, mixed_lift: 4 };
export const LIFT_WAIT_S = 180;
