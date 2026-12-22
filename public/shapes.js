/**
 * Recipes ("constructs"): how any object that is not a plain cabinet gets drawn and counted.
 *
 * The AI never draws. It writes a short recipe made of a few allowed building blocks, with numbers read from the
 * photo or diagram, and this file (plain code, no AI) turns it into solid pieces, checks that they make sense,
 * and counts the work. The same recipe always gives the same pieces, drawing and hours.
 *
 *   template 'stair'    straight or L-shaped flight(s): steps, landing, stringer, railing
 *   template 'railing'  one straight guard: glass panels or balusters
 *   template 'pieces'   anything else, built from boxes, cylinders, spheres, cones, triangles, arches, L-brackets
 *                       and flat outlines, optionally repeated
 *   templates table, bench, shelving, frame, planter   ready-made furniture from a few sizes
 * Every drawn piece has its own unique name, so each one can be selected, hidden or moved on its own.
 *   template 'unknown'  "I'm not sure what this is": drawn as a dashed placeholder and never priced
 *
 * Everything is worked out in mm: x runs left to right, y up from the floor, z out from the wall. The
 * recipe's own `unit` is used for the numbers it holds, so changing the drawing's unit never changes a recipe.
 */
export const MMU = { mm: 1, cm: 10, in: 25.4, ft: 304.8 };
export const MATERIAL_COLORS = { wood: '#d9b98a', painted: '#f1eee8', steel: '#2d3238', glass: '#bcd6ea', stone: '#cfcac2', concrete: '#bdbab3', fabric: '#9aa6b2', generic: '#e3dfd6' };
export const MATERIALS = Object.keys(MATERIAL_COLORS);
/**
 * Ready-made furniture: each is a short list of sizes that code turns into separately named pieces (Leg 1, Top, Shelf 2...).
 * Every key here is a size in the recipe's unit; null or missing means "use a typical size and say so".
 */
export const FURNITURE = {
  table: ['width', 'depth', 'height', 'topThickness', 'legSize'],
  bench: ['width', 'depth', 'height', 'seatThickness', 'legSize', 'backHeight'],
  shelving: ['width', 'height', 'depth', 'board'],
  frame: ['width', 'height', 'depth', 'border'],
  planter: ['width', 'height', 'depth', 'board'],
};
export const TEMPLATES = ['stair', 'railing', 'pieces', ...Object.keys(FURNITURE), 'unknown'];
/** Primitive shapes a custom piece may use, and the plain words people (and the AI) use for each. */
export const PIECE_SHAPES = ['box', 'cylinder', 'sphere', 'cone', 'triangle', 'arch', 'lshape', 'prism'];
const SHAPE_WORDS = {
  box: /^(?:box|cube|square|rect\w*|block|slab|board|plank|beam|bar|stud|panel|sheet|plate|leg|top|shelf|door|rail|post|slat)$/,
  cylinder: /^(?:cylinder|cylindrical|tube|pipe|rod|dowel|round|circle|disc|disk)$/,
  sphere: /^(?:sphere|spherical|ball|orb|globe|dome)$/,
  cone: /^(?:cone|conical|taper\w*|frustum|funnel)$/,
  triangle: /^(?:triangle|triangular|wedge|ramp|gusset|gable)$/,
  arch: /^(?:arch|archway|arc)$/,
  lshape: /^(?:l|l_?shape\w*|angle|bracket|corner)$/,
  prism: /^(?:prism|polygon|outline|extrusion)$/,
};
/** The one shape name a loosely written one stands for, or null. */
export const pieceShapeOf = (word) => { const k = String(word ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_'); return PIECE_SHAPES.find((s) => SHAPE_WORDS[s].test(k)) ?? null; };
/** The name a drawn piece is selected, hidden and moved by (the same text the 3D view tags it with). */
export const solidName = (s) => String(s?.label ?? '').slice(0, 40);
export const MAX_SOLIDS = 160;
const r1 = (n) => Math.round(n * 10) / 10;
const r2 = (n) => Math.round(n * 100) / 100;
const inch = 25.4;
const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);

/** Typical sizes (inches) used, and flagged as guesses, when a recipe leaves a number unknown. */
export const TYPICAL = { run: 10, width: 36, treadThickness: 1.5, riser: 7.25, railHeight: 36, stringerWidth: 4, stringerDepth: 8, glassThickness: 0.5, postSize: 1.5, capSize: 2 };

// ── Building the pieces ─────────────────────────────────────────────────────────────────────────────────────
const box = (label, role, material, x, y, z, w, h, d, extra = {}) => ({ shape: 'box', label, role, material, x, y, z, w, h, d, ...extra });
/** A flat outline (points in the plane's two axes, mm) pushed out `t` along the third axis, starting at `at`. */
function prism(label, role, material, plane, pts, t, at, extra = {}) {
  const A = pts.map((p) => p[0]), B = pts.map((p) => p[1]);
  const a0 = Math.min(...A), a1 = Math.max(...A), b0 = Math.min(...B), b1 = Math.max(...B);
  const frame = { xy: { x: a0, y: b0, z: at, w: a1 - a0, h: b1 - b0, d: t }, zy: { x: at, y: b0, z: a0, w: t, h: b1 - b0, d: a1 - a0 }, xz: { x: a0, y: at, z: b0, w: a1 - a0, h: t, d: b1 - b0 } }[plane];
  return { shape: 'prism', label, role, material, plane, pts, t, at, ...frame, ...extra };
}
const cyl = (label, role, material, axis, x, y, z, w, h, d, extra = {}) => ({ shape: 'cyl', axis, label, role, material, x, y, z, w, h, d, ...extra });
const sphere = (label, role, material, x, y, z, w, h, d, extra = {}) => ({ shape: 'sphere', label, role, material, x, y, z, w, h, d, ...extra });
/** A round piece that narrows from `bottom` to `top` diameter (a cone when top is 0). */
const cone = (label, role, material, axis, x, y, z, w, h, d, top, extra = {}) => ({ ...cyl(label, role, material, axis, x, y, z, w, h, d, extra), shape: 'cone', top });
/** Clip an outline to y >= 0 (a stringer never goes below the floor). */
function clipFloor(pts) {
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length], pin = p[1] >= 0, qin = q[1] >= 0;
    if (pin) out.push(p);
    if (pin !== qin) { const k = (0 - p[1]) / (q[1] - p[1]); out.push([p[0] + (q[0] - p[0]) * k, 0]); }
  }
  return out;
}
/** Flip a piece left-to-right around the middle of the whole recipe (a right-turning stair is a left-turning one in a mirror). */
const mirrorX = (s, c) => {
  const m = { ...s, x: c - s.x - s.w };
  if (s.shape === 'prism' && (s.plane === 'xy' || s.plane === 'xz')) m.pts = s.pts.map(([a, b]) => [c - a, b]);
  if (s.shape === 'prism' && s.plane === 'zy') m.at = c - s.at - s.t;
  return m;
};

/** Numbers of a stair recipe in mm, with typical values filled in (and listed) where the recipe left them unknown. */
export function stairNumbers(c) {
  const f = MMU[c.unit] ?? inch, guessed = [], get = (name, typical) => { const v = num(c[name]); if (v != null) return v * f; guessed.push(name); return typical * inch; };
  const risers = Math.max(2, Math.round(num(c.risers) ?? 2));
  const rise = num(c.rise) != null ? c.rise * f : null;
  let riser = num(c.riser) != null ? c.riser * f : null;
  if (riser == null) { if (rise != null) riser = rise / risers; else { riser = TYPICAL.riser * inch; guessed.push('riser'); } }
  const width = get('width', TYPICAL.width), run = get('run', TYPICAL.run), t = get('treadThickness', TYPICAL.treadThickness);
  const shape = ['straight', 'l_left', 'l_right'].includes(c.shape) ? c.shape : 'straight';
  const lowerRisers = shape === 'straight' ? risers : Math.min(risers - 1, Math.max(1, Math.round(num(c.lowerRisers) ?? Math.floor(risers / 2))));
  if (shape !== 'straight' && num(c.lowerRisers) == null) guessed.push('lowerRisers');
  const landing = num(c.landing) != null ? c.landing * f : width;
  const stringer = ['steel', 'wood', 'none'].includes(c.stringer) ? c.stringer : 'none';
  const sw = stringer === 'none' ? 0 : num(c.stringerWidth) != null ? c.stringerWidth * f : (guessed.push('stringerWidth'), (stringer === 'steel' ? TYPICAL.stringerWidth : 1.5) * inch);
  const sd = stringer === 'none' ? 0 : num(c.stringerDepth) != null ? c.stringerDepth * f : (guessed.push('stringerDepth'), (stringer === 'steel' ? TYPICAL.stringerDepth : 9.25) * inch);
  const rail = ['glass', 'balusters', 'none'].includes(c.rail) ? c.rail : 'none';
  const topGuard = rail === 'none' || num(c.topGuard) == null ? 0 : c.topGuard * f;
  const railH = rail === 'none' ? 0 : num(c.railHeight) != null ? c.railHeight * f : (guessed.push('railHeight'), TYPICAL.railHeight * inch);
  return { risers, rise, riser, width, run, t, shape, lowerRisers, landing, stringer, sw, sd, rail, railH, topGuard, guessed, treadMaterial: MATERIALS.includes(c.treadMaterial) ? c.treadMaterial : 'wood', wallSide: ['left', 'right', 'none'].includes(c.wallSide) ? c.wallSide : 'none' };
}
const who = (c, key, fallback) => (c.who && ['build', 'supplied'].includes(c.who[key]) ? c.who[key] : fallback);

function stairSolids(c) {
  const n = stairNumbers(c), { risers, riser, width: w, run, t, shape, lowerRisers: N1, landing: landD, sw, sd, railH } = n;
  const S = [], L = shape !== 'straight';
  const wTread = who(c, 'treads', 'build'), wStr = who(c, 'stringer', 'supplied'), wRail = who(c, 'rail', 'supplied');
  const N2 = L ? risers - N1 : 0;
  // Lower flight climbs toward the wall (-z) from the front; the upper flight (L) turns left (-x) after the landing.
  const flight1Treads = (L ? N1 : risers) - 1;
  const D = flight1Treads * run + (L ? landD : 0);
  const X0 = L ? (N2 - 1) * run : 0, W = L ? X0 + w : w, zFront = D;
  const yL = N1 * riser - t; // underside of the landing
  let tread = 0;
  for (let k = 1; k <= flight1Treads; k++) S.push(box(`Step ${++tread}`, 'tread', n.treadMaterial, X0, k * riser - t, zFront - k * run, w, t, run, { work: wTread, n: tread }));
  let landZ0 = 0;
  if (L) {
    landZ0 = zFront - flight1Treads * run - landD;
    S.push(box('Landing', 'landing', n.treadMaterial, X0, yL, landZ0, w, t, landD, { work: wTread }));
    for (let j = 1; j <= N2 - 1; j++) S.push(box(`Step ${++tread}`, 'tread', n.treadMaterial, X0 - j * run, (N1 + j) * riser - t, landZ0, run, t, w, { work: wTread, n: tread }));
  }
  // Stringer: under the treads, following the slope; for an L it runs to the landing centre and turns.
  const line1 = (z) => riser * ((zFront - z) / run + 0.5) - t;
  const offsets = n.stringer === 'steel' ? [X0 + w / 2 - sw / 2] : n.stringer === 'wood' ? [X0, X0 + w - sw] : [];
  const sName = n.stringer === 'steel' ? 'Steel stringer' : 'Side stringer';
  if (n.stringer !== 'none') {
    const zStart = zFront - run * 0.5, zEnd = L ? landZ0 + landD / 2 : zFront - flight1Treads * run;
    const top = [[zStart, line1(zStart)]];
    if (L) { const zStar = zFront - (N1 - 0.5) * run; top.push([zStar, yL], [zEnd, yL]); } else top.push([zEnd, line1(zEnd)]);
    const poly = clipFloor([...top, ...top.slice().reverse().map(([z, y]) => [z, y - sd])]);
    offsets.forEach((ox, k) => S.push(prism(`${sName}${offsets.length > 1 ? (k ? ' (right)' : ' (left)') : ''}${L ? ' lower flight' : ''}`, 'stringer', n.stringer === 'steel' ? 'steel' : n.treadMaterial, 'zy', poly, sw, ox, { work: wStr })));
    if (L) {
      const xL0 = X0, xLc = X0 + w / 2, xEnd = xL0 - (N2 - 1) * run;
      const line2 = (x) => N1 * riser + riser * ((xL0 - x) / run + 0.5) - t;
      const xStar = xL0 + 0.5 * run, topU = [[xLc, yL], [xStar, yL], [xL0 - 0.5 * run, line2(xL0 - 0.5 * run)], [xEnd, line2(xEnd)]];
      const polyU = clipFloor([...topU, ...topU.slice().reverse().map(([x, y]) => [x, y - sd])]);
      const zOff = n.stringer === 'steel' ? [landZ0 + w / 2 - sw / 2] : [landZ0, landZ0 + w - sw];
      zOff.forEach((oz, k) => S.push(prism(`${sName}${zOff.length > 1 ? (k ? ' (front)' : ' (back)') : ''} upper flight`, 'stringer', n.stringer === 'steel' ? 'steel' : n.treadMaterial, 'xy', polyU, sw, oz, { work: wStr })));
    }
    if (n.stringer === 'steel') S.push(box('Floor plate', 'plate', 'steel', X0 + w / 2 - 150, 0, zFront - run * 0.5 - 150, 300, 12, 300, { work: wStr }));
  }
  // Railing on every edge that is not against a wall (the back wall z=0, and the left wall for a left-turning L).
  if (n.rail !== 'none') {
    const gt = TYPICAL.glassThickness * inch, stand = 50, cap = TYPICAL.capSize * inch, post = TYPICAL.postSize * inch;
    const edgeZ = (xEdge, outward, zA, zB, base) => {
      // A guard along a flight that climbs in -z: points follow the tread nosing line.
      const yb = (z) => base + riser * ((zFront - z) / run + 1) - t - 20, yt = (z) => yb(z) + t + 20 + railH;
      const len = Math.abs(zB - zA), panels = Math.max(1, Math.round(len / (run * 3))), step = (zB - zA) / panels;
      const at = outward > 0 ? xEdge + stand : xEdge - stand - gt;
      for (let p = 0; p < panels; p++) {
        const z0 = zA + p * step + 12, z1 = zA + (p + 1) * step - 12;
        if (n.rail === 'glass') S.push(prism(`Glass panel ${S.filter((s) => s.role === 'glass').length + 1}`, 'glass', 'glass', 'zy', [[z0, yb(z0)], [z1, yb(z1)], [z1, yt(z1)], [z0, yt(z0)]], gt, at, { work: wRail }));
        else for (const z of [z0, (z0 + z1) / 2, z1]) S.push(box(`Baluster ${S.filter((s) => s.role === 'baluster').length + 1}`, 'baluster', n.treadMaterial, at, yb(z), z - post / 2, post, railH, post, { work: wRail }));
      }
      S.push(prism('Handrail', 'handrail', n.treadMaterial, 'zy', [[zA, yt(zA)], [zB, yt(zB)], [zB, yt(zB) + cap], [zA, yt(zA) + cap]], cap, (outward > 0 ? xEdge + stand : xEdge - stand - gt) + (gt - cap) / 2, { work: wRail }));
    };
    const wallLeft = (L && shape === 'l_left') || n.wallSide === 'left', wallRight = (L && shape === 'l_right') || n.wallSide === 'right';
    const zA1 = zFront - 0.5 * run, zB1 = L ? landZ0 + landD : zFront - flight1Treads * run - 0.5 * run;
    if (!(wallLeft && X0 <= 1)) edgeZ(X0, -1, zA1, zB1, 0);
    edgeZ(X0 + w, 1, zA1, zB1, 0);
    if (L) {
      // Landing, right edge: a level guard 42 in-ish above the landing.
      const hz0 = landZ0, hz1 = landZ0 + landD, yb = yL - 20, yt = yL + t + railH, at = X0 + w + stand;
      if (n.rail === 'glass') S.push(prism('Glass panel (landing)', 'glass', 'glass', 'zy', [[hz0 + 12, yb], [hz1 - 12, yb], [hz1 - 12, yt], [hz0 + 12, yt]], gt, at, { work: wRail }));
      S.push(prism('Handrail (landing)', 'handrail', n.treadMaterial, 'zy', [[hz0, yt], [hz1, yt], [hz1, yt + cap], [hz0, yt + cap]], cap, at + (gt - cap) / 2, { work: wRail }));
      // Upper flight, open (front) edge.
      const zEdge = landZ0 + w + stand, line = (x) => N1 * riser + riser * ((X0 - x) / run + 1) - t - 20, xA = X0, xB = X0 - (N2 - 1) * run;
      const panels = Math.max(1, Math.round(Math.abs(xA - xB) / (run * 3))), step = (xB - xA) / panels;
      for (let p = 0; p < panels; p++) {
        const sg = Math.sign(step), x0 = xA + p * step + 12 * sg, x1 = xA + (p + 1) * step - 12 * sg;
        if (n.rail === 'glass') S.push(prism(`Glass panel ${S.filter((s) => s.role === 'glass').length + 1}`, 'glass', 'glass', 'xy', [[x0, line(x0)], [x1, line(x1)], [x1, line(x1) + t + 20 + railH], [x0, line(x0) + t + 20 + railH]], gt, zEdge, { work: wRail }));
      }
      const hy = (x) => line(x) + t + 20 + railH;
      S.push(prism('Handrail (upper flight)', 'handrail', n.treadMaterial, 'xy', [[xA, hy(xA)], [xB, hy(xB)], [xB, hy(xB) + cap], [xA, hy(xA) + cap]], cap, zEdge + (gt - cap) / 2, { work: wRail }));
    }
  }
  // A level guard that carries on past the top step (the edge of the floor or landing the stair arrives at).
  if (n.rail !== 'none' && n.topGuard > 0) topGuardSolids(S, n, { zStart: L ? landZ0 + landD : zFront - flight1Treads * run - 0.5 * run, xs: L ? [X0 + w] : [X0, X0 + w], floorY: risers * riser, gt: TYPICAL.glassThickness * inch, who: wRail, shape });
  // A straight stair runs along the wall and rises to the right, so the front view reads like an elevation drawing.
  if (!L) S.splice(0, S.length, ...runAlongX(S));
  const bb = bounds(S), out = shape === 'l_right' ? S.map((s) => mirrorX(s, 2 * bb.x + bb.w)) : S;
  return { solids: shift(out), numbers: n };
}

/** Level glass (or balusters) and a handrail carrying on past the top step, in the direction the stair climbs (-z). */
function topGuardSolids(S, n, { zStart, xs, floorY, gt, who: work }) {
  const cap = TYPICAL.capSize * inch, stand = 50, post = TYPICAL.postSize * inch, z1 = zStart - n.topGuard, yb = floorY - 20, yt = floorY + n.railH;
  xs.forEach((xEdge, k) => {
    const outward = xs.length === 1 || k === 1 ? 1 : -1, at = outward > 0 ? xEdge + stand : xEdge - stand - gt;
    if (n.rail === 'glass') {
      const panels = Math.max(1, Math.round(n.topGuard / (n.run * 3))), step = (z1 - zStart) / panels;
      for (let p = 0; p < panels; p++) S.push(prism(`Glass panel (top guard ${S.filter((q) => q.label.startsWith('Glass panel (top guard')).length + 1})`, 'glass', 'glass', 'zy', [[zStart + p * step - 12, yb], [zStart + (p + 1) * step + 12, yb], [zStart + (p + 1) * step + 12, yt], [zStart + p * step - 12, yt]], gt, at, { work }));
    } else for (let z = zStart; z >= z1; z -= 4 * post) S.push(box(`Baluster (top guard)`, 'baluster', n.treadMaterial, at, floorY, z - post / 2, post, n.railH, post, { work }));
    S.push(prism('Handrail (top guard)', 'handrail', n.treadMaterial, 'zy', [[zStart, yt], [z1, yt], [z1, yt + cap], [zStart, yt + cap]], cap, at + (gt - cap) / 2, { work }));
  });
}
/** Turn a stair built to climb toward the back (-z) so it climbs along the wall to the right (+x) instead. */
function runAlongX(S) {
  const b = bounds(S), Z = b.z + b.d;
  return S.map((s) => {
    const m = { ...s, x: Z - s.z - s.d, z: s.x, w: s.d, d: s.w };
    if (s.shape === 'cyl') m.axis = { x: 'z', z: 'x' }[s.axis] ?? s.axis;
    if (s.shape === 'prism') {
      if (s.plane === 'zy') { m.plane = 'xy'; m.pts = s.pts.map(([a, y]) => [Z - a, y]); m.at = s.x; }
      else if (s.plane === 'xy') { m.plane = 'zy'; m.at = Z - s.at - s.t; }
      else { m.pts = s.pts.map(([a, c]) => [Z - c, a]); }
    }
    return m;
  });
}

/** One piece slid by (dx, dy, dz) mm. A flat outline moves its points and its push-out position with it. */
export function moveSolid(s, dx, dy, dz) {
  const m = { ...s, x: s.x + dx, y: s.y + dy, z: s.z + dz };
  if (s.shape === 'prism') {
    m.pts = s.pts.map(([a, b]) => (s.plane === 'zy' ? [a + dz, b + dy] : s.plane === 'xy' ? [a + dx, b + dy] : [a + dx, b + dz]));
    m.at = s.at + (s.plane === 'xy' ? dz : s.plane === 'zy' ? dx : dy);
  }
  return m;
}
/** Every solid moved so the whole recipe starts at (0,0,0): the recipe's own box, whatever the numbers were. */
function shift(solids) {
  if (!solids.length) return solids;
  const b = bounds(solids);
  return solids.map((s) => moveSolid(s, -b.x, -b.y, -b.z));
}
/**
 * What the person has done to individual pieces of a recipe: some hidden (removed from the picture), some slid
 * away from where the recipe put them (shifts, in the part's unit). Used for every view so they all agree.
 */
export function arrangeSolids(solids, { hidden = [], shifts = [], unit = 'in' } = {}) {
  if (!hidden?.length && !shifts?.length) return solids;
  const f = MMU[unit] ?? inch, gone = new Set(hidden), moved = new Map((shifts ?? []).map((m) => [m.name, m]));
  return solids.filter((s) => !gone.has(solidName(s))).map((s) => { const m = moved.get(solidName(s)); return m ? moveSolid(s, (m.x ?? 0) * f, (m.y ?? 0) * f, (m.z ?? 0) * f) : s; });
}
/** Give every piece its own name: two pieces called "Leg" become "Leg 1" and "Leg 2", so each can be picked and moved alone. */
function uniqueLabels(solids) {
  const total = new Map(), seen = new Map();
  for (const s of solids) total.set(s.label, (total.get(s.label) ?? 0) + 1);
  return solids.map((s) => { if (total.get(s.label) < 2) return s; const k = (seen.get(s.label) ?? 0) + 1; seen.set(s.label, k); return { ...s, label: `${s.label} ${k}` }; });
}
export function bounds(solids) {
  if (!solids.length) return { x: 0, y: 0, z: 0, w: 0, h: 0, d: 0 };
  const x0 = Math.min(...solids.map((s) => s.x)), y0 = Math.min(...solids.map((s) => s.y)), z0 = Math.min(...solids.map((s) => s.z));
  return { x: x0, y: y0, z: z0, w: Math.max(...solids.map((s) => s.x + s.w)) - x0, h: Math.max(...solids.map((s) => s.y + s.h)) - y0, d: Math.max(...solids.map((s) => s.z + s.d)) - z0 };
}

function railingSolids(c) {
  const f = MMU[c.unit] ?? inch, guessed = [];
  const len = num(c.length) != null ? c.length * f : (guessed.push('length'), 1200), h = num(c.height) != null ? c.height * f : (guessed.push('height'), TYPICAL.railHeight * inch);
  const type = c.type === 'balusters' ? 'balusters' : 'glass', post = TYPICAL.postSize * inch, cap = TYPICAL.capSize * inch, gt = TYPICAL.glassThickness * inch;
  const wRail = who(c, 'rail', 'supplied'), S = [];
  const posts = Math.max(2, Math.round(len / 1200) + 1), pitch = (len - post) / (posts - 1);
  for (let i = 0; i < posts; i++) S.push(box(`Post ${i + 1}`, 'post', type === 'glass' ? 'steel' : 'wood', i * pitch, 0, 0, post, h - cap, post, { work: wRail }));
  for (let i = 0; i < posts - 1; i++) {
    const x0 = i * pitch + post + 6, x1 = (i + 1) * pitch - 6;
    if (type === 'glass') S.push(box(`Glass panel ${i + 1}`, 'glass', 'glass', x0, 100, (post - gt) / 2, x1 - x0, h - cap - 100, gt, { work: wRail }));
    else for (let b = 1; b <= 3; b++) S.push(box(`Baluster ${i * 3 + b}`, 'baluster', 'wood', x0 + ((x1 - x0) * b) / 4 - post / 4, 80, post / 4, post / 2, h - cap - 80, post / 2, { work: wRail }));
  }
  S.push(box('Handrail', 'handrail', 'wood', 0, h - cap, (post - cap) / 2, len, cap, cap, { work: wRail }));
  return { solids: S, numbers: { guessed } };
}

/** Free-form pieces: boxes, cylinders and flat outlines, each optionally repeated. */
function piecesSolids(c) {
  const f = MMU[c.unit] ?? inch, S = [], guessed = [];
  for (const [i, p] of (c.pieces ?? []).entries()) {
    const label = String(p.label ?? `Piece ${i + 1}`).slice(0, 80), material = MATERIALS.includes(p.material) ? p.material : 'generic', work = ['build', 'supplied'].includes(p.work) ? p.work : 'build';
    const rep = p.repeat && num(p.repeat.n) ? Math.min(200, Math.round(p.repeat.n)) : 1, dx = (p.repeat?.dx ?? 0) * f, dy = (p.repeat?.dy ?? 0) * f, dz = (p.repeat?.dz ?? 0) * f;
    for (let k = 0; k < rep; k++) {
      const name = rep > 1 ? `${label} ${k + 1}` : label, ox = (p.x ?? 0) * f + k * dx, oy = (p.y ?? 0) * f + k * dy, oz = (p.z ?? 0) * f + k * dz;
      if (p.shape === 'box') S.push(box(name, 'piece', material, ox, oy, oz, (p.w ?? 0) * f, (p.h ?? 0) * f, (p.d ?? 0) * f, { work, group: label }));
      else if (p.shape === 'cylinder') {
        const dia = (p.diameter ?? 0) * f, len = (p.length ?? 0) * f, axis = ['x', 'y', 'z'].includes(p.axis) ? p.axis : 'y';
        const dims = axis === 'y' ? [dia, len, dia] : axis === 'x' ? [len, dia, dia] : [dia, dia, len];
        S.push(cyl(name, 'piece', material, axis, ox, oy, oz, ...dims, { work, group: label }));
      } else if (p.shape === 'sphere') {
        const dia = (p.diameter ?? 0) * f;
        S.push(sphere(name, 'piece', material, ox, oy, oz, dia, dia, dia, { work, group: label }));
      } else if (p.shape === 'cone') {
        const dia = (p.diameter ?? 0) * f, len = (p.length ?? 0) * f, top = Math.min(dia, (p.topDiameter ?? 0) * f), axis = ['x', 'y', 'z'].includes(p.axis) ? p.axis : 'y';
        const dims = axis === 'y' ? [dia, len, dia] : axis === 'x' ? [len, dia, dia] : [dia, dia, len];
        S.push(cone(name, 'piece', material, axis, ox, oy, oz, ...dims, top, { work, group: label }));
      } else if (['triangle', 'arch', 'lshape'].includes(p.shape)) {
        // Flat shapes standing in the front (xy) plane, pushed out by their depth.
        const w = (p.w ?? 0) * f, h = (p.h ?? 0) * f, d = (p.d ?? 0) * f;
        let pts;
        if (p.shape === 'triangle') pts = p.peak === 'left' ? [[0, 0], [w, 0], [0, h]] : p.peak === 'center' ? [[0, 0], [w, 0], [w / 2, h]] : [[0, 0], [w, 0], [w, h]];
        else if (p.shape === 'arch') {
          const r = Math.min(w / 2, h), cy = h - r;
          // The arc runs from the right edge, over the top, round to the left edge.
          pts = [[0, 0], [w, 0], [w, cy], ...Array.from({ length: 11 }, (_, k) => { const a = (k + 1) * Math.PI / 12; return [w / 2 + r * Math.cos(a), cy + r * Math.sin(a)]; }), [0, cy]];
        } else { const t = Math.min(p.leg != null ? p.leg * f : Math.min(w, h) * 0.15, w * 0.9, h * 0.9); pts = [[0, 0], [w, 0], [w, t], [t, t], [t, h], [0, h]]; }
        if (w > 0 && h > 0 && d > 0) S.push(prism(name, 'piece', material, 'xy', pts.map(([a, b]) => [a + ox, b + oy]), d, oz, { work, group: label }));
      } else if (p.shape === 'prism') {
        const plane = ['xy', 'zy', 'xz'].includes(p.plane) ? p.plane : 'xy', pts = (p.points ?? []).map(([a, b]) => [a * f + (plane === 'zy' ? oz : ox), b * f + (plane === 'xz' ? oz : oy)]);
        if (pts.length >= 3) S.push(prism(name, 'piece', material, plane, pts, (p.thickness ?? 0) * f, (p.at ?? 0) * f + (plane === 'xy' ? oz : plane === 'zy' ? ox : oy), { work, group: label }));
      }
      if (S.length > MAX_SOLIDS + 40) break;
    }
    if (S.length > MAX_SOLIDS + 40) break;
  }
  return { solids: shift(S), numbers: { guessed } };
}

/** Typical sizes (inches) for each piece of furniture, used and flagged when the recipe leaves one out. */
const FURNITURE_TYPICAL = {
  table: { width: 60, depth: 30, height: 30, topThickness: 1.5, legSize: 3 },
  bench: { width: 48, depth: 16, height: 18, seatThickness: 1.5, legSize: 2.5, backHeight: 0 },
  shelving: { width: 36, height: 72, depth: 12, board: 0.75 },
  frame: { width: 36, height: 48, depth: 1.5, border: 3 },
  planter: { width: 36, height: 16, depth: 16, board: 0.75 },
};
/** A table, bench, bookcase, frame or planter as separately named boards and legs. */
function furnitureSolids(c) {
  const f = MMU[c.unit] ?? inch, guessed = [], typical = FURNITURE_TYPICAL[c.template];
  const get = (k) => { const v = num(c[k]); if (v != null) return v * f; if (k === 'backHeight') return 0; guessed.push(k); return typical[k] * inch; };
  const material = MATERIALS.includes(c.material) ? c.material : 'wood', work = ['build', 'supplied'].includes(c.work) ? c.work : 'build', S = [];
  const add = (label, x, y, z, w, h, d, group = label) => S.push(box(label, 'piece', material, x, y, z, Math.max(1, w), Math.max(1, h), Math.max(1, d), { work, group }));
  if (c.template === 'table') {
    const W = get('width'), D = get('depth'), H = get('height'), t = Math.min(get('topThickness'), H / 3), leg = Math.min(get('legSize'), W / 4, D / 4);
    if (c.shape === 'round') {
      S.push(cyl('Top', 'piece', material, 'y', 0, H - t, 0, W, t, W, { work, group: 'Top' }));
      const off = W * 0.5 - W * 0.18 - leg / 2;
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz], k) => add(`Leg ${k + 1}`, W / 2 + sx * off * 0.72 - leg / 2, 0, W / 2 + sz * off * 0.72 - leg / 2, leg, H - t, leg, 'Leg'));
    } else {
      add('Top', 0, H - t, 0, W, t, D);
      [[0, 0], [W - leg, 0], [0, D - leg], [W - leg, D - leg]].forEach(([x, z], k) => add(`Leg ${k + 1}`, x, 0, z, leg, H - t, leg, 'Leg'));
      const apron = Math.min(3 * inch, (H - t) / 4), ay = H - t - apron;
      add('Front apron', leg, ay, 0, W - 2 * leg, apron, leg / 2, 'Apron');
      add('Back apron', leg, ay, D - leg / 2, W - 2 * leg, apron, leg / 2, 'Apron');
      add('Left apron', 0, ay, leg, leg / 2, apron, D - 2 * leg, 'Apron');
      add('Right apron', W - leg / 2, ay, leg, leg / 2, apron, D - 2 * leg, 'Apron');
    }
  } else if (c.template === 'bench') {
    const W = get('width'), D = get('depth'), H = get('height'), t = Math.min(get('seatThickness'), H / 3), leg = Math.min(get('legSize'), W / 4, D / 2), back = get('backHeight');
    add('Seat', 0, H - t, 0, W, t, D);
    [[0, 0], [W - leg, 0], [0, D - leg], [W - leg, D - leg]].forEach(([x, z], k) => add(`Leg ${k + 1}`, x, 0, z, leg, H - t, leg, 'Leg'));
    add('Front stretcher', leg, Math.max(40, (H - t) * 0.3), 0, W - 2 * leg, leg / 2, leg / 2, 'Stretcher');
    add('Back stretcher', leg, Math.max(40, (H - t) * 0.3), D - leg / 2, W - 2 * leg, leg / 2, leg / 2, 'Stretcher');
    if (back > 0) { add('Back rail', 0, H, D - leg, W, Math.min(back, 6 * inch), leg / 2); add('Back post 1', 0, H - t, D - leg, leg, back + t, leg, 'Back post'); add('Back post 2', W - leg, H - t, D - leg, leg, back + t, leg, 'Back post'); }
  } else if (c.template === 'shelving') {
    const W = get('width'), H = get('height'), D = get('depth'), t = Math.min(get('board'), W / 6, H / 8);
    const n = Number.isInteger(c.shelves) ? Math.max(0, Math.min(20, c.shelves)) : (guessed.push('shelves'), Math.max(1, Math.round(H / (14 * inch)) - 1));
    add('Left side', 0, 0, 0, t, H, D, 'Side');
    add('Right side', W - t, 0, 0, t, H, D, 'Side');
    add('Bottom', t, 0, 0, W - 2 * t, t, D);
    add('Top', t, H - t, 0, W - 2 * t, t, D);
    for (let k = 1; k <= n; k++) add(`Shelf ${k}`, t, t + ((H - 2 * t) * k) / (n + 1) - t / 2, 0, W - 2 * t, t, D, 'Shelf');
    if (c.back !== false) add('Back panel', t, t, D - Math.min(6, t / 2), W - 2 * t, H - 2 * t, Math.min(6, t / 2));
  } else if (c.template === 'frame') {
    const W = get('width'), H = get('height'), D = get('depth'), b = Math.min(get('border'), W / 3, H / 3);
    add('Top rail', 0, H - b, 0, W, b, D, 'Rail');
    add('Bottom rail', 0, 0, 0, W, b, D, 'Rail');
    add('Left stile', 0, b, 0, b, H - 2 * b, D, 'Stile');
    add('Right stile', W - b, b, 0, b, H - 2 * b, D, 'Stile');
  } else if (c.template === 'planter') {
    const W = get('width'), H = get('height'), D = get('depth'), t = Math.min(get('board'), W / 4, D / 4);
    add('Bottom', 0, 0, 0, W, t, D);
    add('Front', 0, t, 0, W, H - t, t, 'Side');
    add('Back', 0, t, D - t, W, H - t, t, 'Side');
    add('Left side', 0, t, t, t, H - t, D - 2 * t, 'Side');
    add('Right side', W - t, t, t, t, H - t, D - 2 * t, 'Side');
  }
  return { solids: shift(S), numbers: { guessed } };
}

/** The pieces of a recipe, its overall box and the numbers it settled on. Unknown things become a dashed placeholder. */
export function expandConstruct(c, { width = null, height = null, depth = null, unit = 'in' } = {}) {
  if (!c || typeof c !== 'object') return { solids: [], bbox: bounds([]), numbers: {}, template: null };
  let r;
  if (c.template === 'stair') r = stairSolids(c);
  else if (c.template === 'railing') r = railingSolids(c);
  else if (c.template === 'pieces') r = piecesSolids(c);
  else if (FURNITURE[c.template]) r = furnitureSolids(c);
  else {
    const u = MMU[unit] ?? inch, w = (width ?? 36) * u, h = (height ?? 36) * u, d = (depth ?? 24) * u;
    return { solids: [box(String(c.description ?? 'Unknown object').slice(0, 80), 'placeholder', 'generic', 0, 0, 0, w, h, d, { work: 'supplied', guess: true })], bbox: { x: 0, y: 0, z: 0, w, h, d }, numbers: { guessed: ['size'] }, template: 'unknown' };
  }
  const solids = uniqueLabels(r.solids);
  return { solids, bbox: bounds(solids), numbers: r.numbers, template: c.template };
}

// ── Checking a recipe (the main defence against a wrong one) ────────────────────────────────────────────────
const inches = (mm) => `${r1(mm / inch)} in`;
const touches = (a, b, tol) => a.x - tol <= b.x + b.w && b.x - tol <= a.x + a.w && a.y - tol <= b.y + b.h && b.y - tol <= a.y + a.h && a.z - tol <= b.z + b.d && b.z - tol <= a.z + a.d;

/**
 * Plain-English problems with a recipe. level 'error' means the drawing is probably wrong (the AI gets one
 * automatic second try with the exact problem), 'note' means worth a look. Nothing here uses AI.
 */
export function constructChecks(c, { width = null, height = null, depth = null, unit = 'in', label = 'This object' } = {}) {
  const issues = [], add = (level, code, text) => issues.push({ level, code, text });
  if (!c) return issues;
  const x = expandConstruct(c, { width, height, depth, unit });
  if (c.template === 'unknown') { add('note', 'unknown', `${label}: I’m not sure what this is. What is it, and do we build it?`); return issues; }
  if (!x.solids.length) { add('error', 'empty', `${label}: the recipe has no pieces.`); return issues; }
  if (x.solids.length > MAX_SOLIDS) add('error', 'too-many', `${label}: the recipe has ${x.solids.length} pieces, more than ${MAX_SOLIDS}. Use fewer, repeated pieces.`);
  for (const s of x.solids) if (!(s.w > 0 && s.h > 0 && s.d > 0) || [s.w, s.h, s.d].some((v) => v > 40000)) { add('error', 'size', `${label}: “${s.label}” has a missing or impossible size.`); break; }
  const stairs = c.template === 'stair', f = MMU[c.unit] ?? inch;
  if (stairs) {
    const n = x.numbers.guessed ? stairNumbers(c) : null;
    if (n) {
      if (n.rise != null && Math.abs(n.risers * n.riser - n.rise) > 0.5 * inch && num(c.riser) != null) add('note', 'rise', `${label}: ${n.risers} steps at ${inches(n.riser)} make ${inches(n.risers * n.riser)}, but the total rise is ${inches(n.rise)}. Which is right?`);
      if (n.riser > 8.25 * inch) add('note', 'riser-tall', `${label}: each step rises ${inches(n.riser)}, which is tall for a stair (usually 7¾ in or less).`);
      if (n.riser < 4 * inch) add('note', 'riser-low', `${label}: each step rises only ${inches(n.riser)}. Is that right?`);
      if (n.run < 8.25 * inch && num(c.run) != null) add('note', 'run-short', `${label}: each step is only ${inches(n.run)} deep, which is shallow (usually 8¼ in or more).`);
      if (c.openRisers !== false && n.riser - n.t > 4 * inch + 1) add('note', 'gap', `${label}: the gap between open steps is ${inches(n.riser - n.t)}. Open risers usually need a gap under 4 in.`);
      if (n.rail !== 'none' && (n.railH < 30 * inch || n.railH > 48 * inch)) add('note', 'rail-height', `${label}: the railing is ${inches(n.railH)} high. Guards are usually 36 to 42 in.`);
      if (n.shape !== 'straight' && n.risers - n.lowerRisers < 1) add('error', 'flights', `${label}: the turn leaves no steps in the second flight.`);
      // The recipe's own pieces against the overall size the diagram states.
      const tol = Math.max(1 * inch, 0.03);
      const check = (name, have, want) => { if (want != null && Math.abs(have - want) > tol + want * 0.02) add('note', 'size-' + name, `${label}: the steps add up to ${inches(have)} ${name}, but the drawing says ${inches(want)}. Which is right?`); };
      // A straight stair runs along the wall; people (and the AI) often write its run as the "depth", so either way round counts.
      const ext = treadsExtent(x.solids);
      let wantW = width != null ? width * (MMU[unit] ?? inch) : null, wantD = depth != null ? depth * (MMU[unit] ?? inch) : null;
      if (n.shape === 'straight' && wantW != null && wantD != null && Math.abs(ext.w - wantD) + Math.abs(ext.d - wantW) < Math.abs(ext.w - wantW) + Math.abs(ext.d - wantD)) [wantW, wantD] = [wantD, wantW];
      check('wide', ext.w, wantW);
      check('deep', ext.d, wantD);
    }
  }
  // A piece nothing holds up: every piece must touch another piece, the floor, or the back wall.
  if (!stairs) {
    // Glass, rails and standoff-mounted pieces sit a little off what holds them, so they get a wider reach.
    const reach = (s) => (['glass', 'handrail'].includes(s.role) ? 70 : 13);
    const floating = x.solids.filter((s, i) => s.y > 13 && s.z > 13 && !x.solids.some((o, k) => k !== i && touches(s, o, reach(s))));
    if (floating.length) add(c.template === 'pieces' ? 'error' : 'note', 'floating', `${label}: ${floating[0].label}${floating.length > 1 ? ` and ${floating.length - 1} more` : ''} ${floating.length > 1 ? 'are' : 'is'} not touching anything. Is it mounted on the wall, or does it sit on something?`);
  }
  // Pieces poking far outside the box the part claims to fill.
  if (c.template === 'pieces') {
    const b = x.bbox, tol = 25.4;
    for (const [k, want, have] of [['wide', width, b.w], ['high', height, b.h], ['deep', depth, b.d]]) {
      const w = want != null ? want * (MMU[unit] ?? inch) : null;
      if (w != null && have > w + tol + w * 0.03) { add('error', 'outside', `${label}: the pieces are ${inches(have)} ${k}, but the object is ${inches(w)} ${k}.`); break; }
    }
  }
  return issues;
}
const treadsExtent = (solids) => bounds(solids.filter((s) => ['tread', 'landing'].includes(s.role)));

// ── Counting the work ───────────────────────────────────────────────────────────────────────────────────────
const sqft = (mm2) => mm2 / 304.8 ** 2;
const faceArea = (s) => Math.max(s.w * s.h, s.w * s.d, s.h * s.d);
/**
 * Worker-hours (two people added together, low–high), the pieces built here, and the pieces only fitted.
 * One rate table for every recipe, so a new kind of object gets sensible hours without any special code.
 */
export function constructScope(c, dims = {}) {
  const x = expandConstruct(c, dims), tasks = [], built = [], supplied = [], notes = [];
  if (!c || c.template === 'unknown' || !x.solids.length) return { tasks, built, supplied, notes, solids: x.solids, family: null, bbox: x.bbox };
  const by = (pred) => x.solids.filter(pred), builtS = by((s) => s.work !== 'supplied'), suppS = by((s) => s.work === 'supplied');
  const add = (task, low, high) => { if (high > 0) tasks.push({ task, low: r1(low), high: r1(high) }); };
  const count = (list, role) => list.filter((s) => s.role === role).length;
  if (c.template === 'stair') {
    const n = stairNumbers(c), treads = builtS.filter((s) => ['tread', 'landing'].includes(s.role));
    const eq = treads.reduce((a, s) => a + Math.max(1, sqft(s.w * s.d) / sqft(36 * inch * 10 * inch)), 0);
    add('Template and measure the staircase on site', 3, 4);
    add('Make, shape and finish the treads and landing', 1.5 * eq, 2.25 * eq);
    add('Fit treads to the stringer and level them', 0.5 * (count(x.solids, 'tread') + count(x.solids, 'landing')), 0.75 * (count(x.solids, 'tread') + count(x.solids, 'landing')));
    const str = x.solids.filter((s) => s.role === 'stringer');
    if (str.length) {
      const own = str[0].work === 'build';
      add(own ? 'Make and weld the stringer' : 'Set, level and anchor the stringer', own ? 20 : 6, own ? 32 : 10);
    }
    const panels = count(x.solids, 'glass'), balusters = count(x.solids, 'baluster'), railMm = x.solids.filter((s) => s.role === 'handrail').reduce((a, s) => a + Math.max(s.w, s.d), 0), railFt = railMm / 304.8;
    if (panels) add(x.solids.find((s) => s.role === 'glass').work === 'build' ? 'Cut and fit the glass panels' : 'Fit the glass panels and standoffs', 1.25 * panels, 2 * panels);
    if (balusters) add('Cut and fit the balusters', 0.4 * balusters, 0.6 * balusters);
    if (railFt) add('Make and fit the handrail', 0.25 * railFt, 0.4 * railFt + 1);
    add('Final adjust, touch-up and clean', 2, 3);
    built.push(`${count(builtS, 'tread')} steps${count(builtS, 'landing') ? ' and a landing' : ''} in ${n.treadMaterial === 'wood' ? 'wood' : n.treadMaterial}, ${r1(n.width / inch)} in wide, ${r1(n.t / inch)} in thick, ${r1(n.run / inch)} in deep (${n.risers} risers at ${r1(n.riser / inch)} in)`);
    if (builtS.some((s) => s.role === 'handrail')) built.push(`handrail, about ${Math.round(railFt)} ft`);
    if (builtS.some((s) => s.role === 'stringer')) built.push('stringer');
    if (builtS.some((s) => s.role === 'glass')) built.push(`${panels} glass panels`);
    if (str.length && str[0].work !== 'build') supplied.push(`${str[0].material === 'steel' ? 'steel stringer and base plate' : 'stringer'}`);
    if (panels && x.solids.find((s) => s.role === 'glass').work !== 'build') supplied.push(`${panels} glass panels with standoffs`);
    if (balusters && x.solids.find((s) => s.role === 'baluster').work !== 'build') supplied.push(`${balusters} balusters`);
    if (!builtS.some((s) => s.role === 'handrail') && railFt) supplied.push('handrail');
    return { tasks, built, supplied, notes: n.guessed.length ? [`Typical values used where the diagram gave none: ${n.guessed.join(', ')}.`] : [], solids: x.solids, family: 'stairs', bbox: x.bbox };
  }
  // Any other recipe: one table by material and who does the work.
  const woodish = (s) => ['wood', 'painted'].includes(s.material);
  const area = (list) => list.reduce((a, s) => a + sqft(faceArea(s)), 0);
  const bw = builtS.filter(woodish), bo = builtS.filter((s) => !woodish(s));
  add('Site check and templating', 1.5, 2.5);
  if (bw.length) add('Cut, build and sand the wood pieces', 0.4 * bw.length + 0.10 * area(bw), 0.6 * bw.length + 0.16 * area(bw));
  if (bw.some((s) => s.material === 'painted')) add('Fill, sand and paint', 0.5 + 0.06 * area(bw), 0.75 + 0.09 * area(bw));
  if (bo.length) add('Make the other pieces (metal, glass, stone, fabric)', 0.5 * bo.length + 0.08 * area(bo), 0.9 * bo.length + 0.14 * area(bo));
  if (builtS.length) add('Fit and fix the pieces in place', 0.25 * builtS.length, 0.4 * builtS.length);
  if (suppS.length) add('Fit supplied pieces', 0.4 * suppS.length, 0.7 * suppS.length);
  add('Final adjust, touch-up and clean', 1, 1.5);
  const groups = (list) => [...new Set(list.map((s) => s.group ?? s.label))];
  built.push(...groups(builtS).map((g) => { const n = builtS.filter((s) => (s.group ?? s.label) === g).length; return `${n > 1 ? n + ' × ' : ''}${g}`; }));
  supplied.push(...groups(suppS).map((g) => { const n = suppS.filter((s) => (s.group ?? s.label) === g).length; return `${n > 1 ? n + ' × ' : ''}${g}`; }));
  return { tasks, built, supplied, notes, solids: x.solids, family: 'custom build', bbox: x.bbox };
}

/** One plain sentence about what a recipe is, for lists and hover labels. */
export function describeConstruct(c) {
  if (!c) return '';
  if (c.template === 'stair') { const n = stairNumbers(c); return `${{ straight: 'Straight', l_left: 'L-shaped (left turn)', l_right: 'L-shaped (right turn)' }[n.shape]} staircase, ${n.risers} risers`; }
  if (c.template === 'railing') return `${c.type === 'balusters' ? 'Baluster' : 'Glass'} railing`;
  if (c.template === 'pieces') return `Built from ${(c.pieces ?? []).length} kinds of piece`;
  if (FURNITURE[c.template]) return { table: 'Table', bench: 'Bench', shelving: 'Open shelving unit', frame: 'Frame', planter: 'Planter box' }[c.template];
  return 'Unknown object';
}

// ── Drawing helpers (shared by the flat views and the 3D view) ──────────────────────────────────────────────
/** Pieces of a recipe, ordered for painting from a view: far pieces first. */
export const paintOrder = (solids, view) => [...solids].sort((a, b) => (view === 'top' ? a.y + a.h / 2 - (b.y + b.h / 2) : b.z + b.d / 2 - (a.z + a.d / 2) || a.y - b.y));
/** The outline of a piece as seen from the front ('front': x,y) or above ('top': x,z), in mm. */
export function outline(s, view) {
  if (s.shape === 'prism') {
    const p = s.pts;
    if (view === 'front') {
      if (s.plane === 'xy') return p;
      if (s.plane === 'zy') return [[s.x, s.y], [s.x + s.w, s.y], [s.x + s.w, s.y + s.h], [s.x, s.y + s.h]];
      return [[s.x, s.y], [s.x + s.w, s.y], [s.x + s.w, s.y + s.h], [s.x, s.y + s.h]];
    }
    if (s.plane === 'xz') return p;
    return [[s.x, s.z], [s.x + s.w, s.z], [s.x + s.w, s.z + s.d], [s.x, s.z + s.d]];
  }
  return view === 'front' ? [[s.x, s.y], [s.x + s.w, s.y], [s.x + s.w, s.y + s.h], [s.x, s.y + s.h]] : [[s.x, s.z], [s.x + s.w, s.z], [s.x + s.w, s.z + s.d], [s.x, s.z + s.d]];
}
export const roundTo = r2;

/** Is this issue one that constructChecks (or reading a recipe) writes? Those are recalculated on every review, never carried over. */
export const isConstructIssue = (text) => /: (?:\d+ steps at .* make .* but the total rise|the steps add up to|each step rises|each step is only|the gap between open steps|the railing is .* high|I’m not sure what this is|the recipe has|the turn leaves no steps|the pieces are .* but the object is|I could not (?:work out|read|tell))|has a missing or impossible size\.$|(?:is|are) not touching anything\. Is it mounted/.test(text);
