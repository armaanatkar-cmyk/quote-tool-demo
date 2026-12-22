import { layoutReview } from './measured-layout.mjs';
import { expandConstruct, solidName } from '../public/shapes.js';

// Problems that mean the new picture is worse than the one on screen. A size question is not one of these.
const HARD_PROBLEM = /overlap in the drawing|looks like it floats|goes past the overall width|goes above the overall height|isn’t in the drawing|piled higher than/;
const hardCount = (layout) => {
  try { return layoutReview(layout).layout.issues.filter((issue) => HARD_PROBLEM.test(issue)).length; }
  catch { return 0; }
};
const kept = (reply) => ({ reply, layout: null, changed: false });

function sentenceOf(text) {
  return String(text ?? '').split('\n').filter((line) => !/^Selected pieces:/.test(line) && !/^The attached photos/.test(line)).join(' ').trim();
}
function chipsOf(text, selected = []) {
  const fromLine = [...String(text ?? '').matchAll(/^Selected pieces: ([^\n]+)/gm)].flatMap((match) => match[1].replace(/\.\s*$/, '').split(','));
  return [...new Set([...(selected ?? []), ...fromLine].map((name) => String(name).trim()).filter(Boolean))];
}
function partNames(layout, chips) {
  const labels = new Set(layout.parts.map((part) => part.label));
  const out = [];
  for (const chip of chips) {
    if (labels.has(chip)) out.push(chip);
    else {
      const head = chip.split(' · ')[0];
      if (labels.has(head)) out.push(head);
    }
  }
  return [...new Set(out)];
}
function hasMeasurement(sentence) {
  return /\d(?:[.,]\d+)?\s*(?:cm|mm|m\b|in\b|inch|ft|feet|foot|"|”)/i.test(sentence);
}
const COMPONENT_WORD = /\b(?:handles?|knobs?|hinges?|slides?|sides?|walls?|partitions?|panels?|doors?|drawers?|pull-?outs?|shelves?)\b/i;
const DRAWN_PART = /\b(?:handles?|knobs?|hinges?|slides?|(?:left|right)\s+(?:side|wall|panel|partition|part)|walls?|sides?|panels?|partitions?|shelves?)\b/i;

function componentMentioned(name, sentence) {
  const n = name.toLowerCase();
  const says = (pattern) => pattern.test(sentence);
  if (says(/\bwalls?\b/) && (/\b(?:side|wall|back|panel|partition|divider|top|bottom)\b/.test(n) || /^(?:pull-out|drawer)(?: \d+)?$/.test(n))) return true;
  if (says(/\bsides?\b/) && /\bside\b/.test(n)) return true;
  if (says(/\bbottoms?\b/) && /\bbottom\b/.test(n)) return true;
  if (says(/\btops?\b/) && /\btop\b/.test(n)) return true;
  if (says(/\bbacks?\b/) && /\bback\b/.test(n)) return true;
  if (says(/\bpanels?\b/) && /\bpanel\b/.test(n)) return true;
  if (says(/\b(?:handles?|knobs?)\b/) && /\b(?:handle|knob)\b/.test(n)) return true;
  if (says(/\bslides?\b/) && /\bslide\b/.test(n)) return true;
  if (says(/\bhinges?\b/) && /\bhinge\b/.test(n)) return true;
  if (says(/\bshel(?:f|ves)\b/) && /\bshelf\b/.test(n)) return true;
  if (says(/\bdoors?\b/) && /\bdoor\b/.test(n)) return true;
  if (says(/\bdrawers?\b/) && /\bdrawer\b/.test(n)) return true;
  if (says(/\bpull-?outs?\b/) && /^(?:pull-out|drawer)(?: \d+)?$/.test(n)) return true;
  return false;
}

function setHidden(part, name, restore) {
  const hidden = new Set(part.hidden ?? []);
  if (restore) hidden.delete(name);
  else hidden.add(name);
  if (hidden.size) part.hidden = [...hidden];
  else delete part.hidden;
}

/** A selected name such as "Right tall bay · pull-out left side" is one drawn part, applied here. */
export function applyComponentRequest(layout, text, selected = []) {
  const sentence = sentenceOf(text);
  if (!sentence || hasMeasurement(sentence)) return null;
  const chips = chipsOf(text, selected);
  const hide = /\b(?:remove|delete|hide|take off)\b/i.test(sentence);
  const restore = /\b(?:put|restore)\b/i.test(sentence) && /\bback\b/i.test(sentence);
  if (!hide && !restore) return null;
  const named = layout.parts.filter((part) => sentence.toLowerCase().includes(part.label.toLowerCase()));
  if (hide && named.length && !COMPONENT_WORD.test(sentence) && !/\b(?:it|them|this|that|these|those)\b/i.test(sentence)) {
    const drop = new Set(named.map((part) => part.label));
    const parts = layout.parts.filter((part) => !drop.has(part.label));
    if (!parts.length || parts.length === layout.parts.length) return null;
    const next = structuredClone(layout);
    next.parts = parts;
    next.issues = [];
    return { reply: `Removed ${[...drop].join(', ')}.`, layout: next, changed: true };
  }
  if (hide && /\bshelves?\b/i.test(sentence) && !/\b(?:add|right of|left of|beside|next to)\b/i.test(sentence)) {
    const targets = [...new Set([...named.map((part) => part.label), ...partNames(layout, chips)])];
    if (!targets.length) return { reply: 'I kept the drawing as it was.', layout: null, changed: false };
    const next = structuredClone(layout);
    let changed = false;
    for (const part of next.parts) {
      if (!targets.includes(part.label) || part.shelves === 0) continue;
      part.shelves = 0;
      changed = true;
    }
    return { reply: changed ? 'Removed the shelves.' : 'The shelves are already off.', layout: changed ? next : null, changed };
  }
  const doorWord = sentence.match(/\b(left|right)\s+door\b/i);
  const pronoun = /\b(?:it|them|this|that|these|those)\b/i.test(sentence);
  const componentChips = chips.filter((chip) => chip.includes(' · ') && partNames(layout, [chip]).length);
  if (doorWord && !pronoun) {
    const targets = [...new Set([...named.map((part) => part.label), ...partNames(layout, chips)])];
    if (!targets.length) return { reply: 'I kept the drawing as it was.', layout: null, changed: false };
    const name = `${doorWord[1].toLowerCase()} door`;
    return hideOrShow(layout, targets, [name], restore, name);
  }
  const mentioned = componentChips.filter((chip) => pronoun || componentMentioned(chip.slice(chip.split(' · ')[0].length + 3), sentence));
  if (!mentioned.length) return null;
  const next = structuredClone(layout);
  let changed = false;
  const names = [];
  for (const chip of mentioned) {
    const partLabel = chip.split(' · ')[0];
    const name = chip.slice(partLabel.length + 3);
    const part = next.parts.find((item) => item.label === partLabel);
    if (!part || !name) continue;
    const before = JSON.stringify(part.hidden ?? null) + JSON.stringify(part.sides ?? null) + String(part.handles);
    const targets = /\bwalls?\b/i.test(sentence) && /^(?:pull-out|drawer)(?: \d+)?$/.test(name) ? [`${name} left side`, `${name} right side`, `${name} back`] : [name];
    for (const target of targets) applyOneComponent(part, target, restore);
    if (JSON.stringify(part.hidden ?? null) + JSON.stringify(part.sides ?? null) + String(part.handles) !== before) changed = true;
    names.push(chip);
  }
  if (!names.length) return null;
  const reply = changed
    ? (restore ? `Put ${names.join(', ')} back.` : `Removed ${names.join(', ')}.`)
    : (restore ? 'That is already on the drawing.' : 'That is already off the drawing.');
  return { reply, layout: changed ? next : null, changed };
}

function hideOrShow(layout, targets, names, restore, spoken) {
  const next = structuredClone(layout);
  let changed = false;
  for (const part of next.parts) {
    if (!targets.includes(part.label)) continue;
    for (const name of names) {
      const had = (part.hidden ?? []).includes(name);
      setHidden(part, name, restore);
      if (had === restore) changed = true;
    }
  }
  return { reply: changed ? (restore ? `Put the ${spoken} back.` : `Removed the ${spoken}.`) : 'I kept the drawing as it was.', layout: changed ? next : null, changed };
}

function applyOneComponent(part, name, restore) {
  const side = name.match(/^(?:pull-out|drawer) (left|right) side$/);
  if (side) {
    const which = side[1];
    const sides = { ...(part.sides ?? {}) };
    if (restore) delete sides[which];
    else sides[which] = false;
    if (Object.keys(sides).length) part.sides = sides;
    else delete part.sides;
  }
  if (/handle|knob/.test(name) && !/pull-out|drawer|door|panel/.test(name)) {
    if (restore) delete part.handles;
    else part.handles = false;
  }
  setHidden(part, name, restore);
}

/**
 * Pieces of ANY drawn object (a staircase, railing, furniture template, or a custom recipe) are generated from its
 * construct, so they are not separate parts and "remove" has nothing to delete. Each part keeps a list of hidden piece
 * names that every view honours; selecting a piece ("Open-Riser Floating Staircase · Handrail (top guard)") and
 * saying "remove" (or just "remove it") adds exactly that piece to the list. "Put it back" takes it off the list.
 */
const piecesOf = (part) => {
  if (!part?.construct || part.construct.template === 'unknown') return [];
  try { return expandConstruct(part.construct, { width: part.width, height: part.height, depth: part.depth, unit: part.unit }).solids.map((solid) => solidName(solid)); }
  catch { return []; }
};
const nameWords = (name) => name.toLowerCase().replace(/\(.*?\)/g, ' $&').split(/[^a-z]+/).filter((word) => word.length >= 4 && !['guard', 'piece', 'part'].includes(word));
export function applyPieceRequest(layout, text, selected = []) {
  const sentence = sentenceOf(text);
  if (!sentence || hasMeasurement(sentence)) return null;
  const hide = /\b(?:remove|delete|hide|take off|get rid of)\b/i.test(sentence);
  const restore = /\b(?:put|restore|add)\b/i.test(sentence) && /\b(?:back|again)\b/i.test(sentence);
  if (!hide && !restore) return null;
  const pronoun = /^(?:please\s+)?(?:remove|delete|hide|take off|get rid of|put back|restore)(?:\s+(?:this|it|that|these|them|the selected(?: piece)?))?\s*[.!]?$/i.test(sentence) || /\b(?:it|them|this|that|these|those)\b/i.test(sentence);
  const next = structuredClone(layout);
  const done = [], already = [];
  for (const chip of chipsOf(text, selected).filter((item) => item.includes(' · '))) {
    const partLabel = chip.split(' · ')[0];
    const name = chip.slice(partLabel.length + 3).slice(0, 40);
    const part = next.parts.find((item) => item.label === partLabel);
    const names = piecesOf(part);
    if (!names.includes(name)) continue;
    const mentioned = nameWords(name).some((word) => sentence.toLowerCase().includes(word.replace(/s$/, '')));
    if (!pronoun && !mentioned) continue;
    const hidden = new Set(part.hidden ?? []);
    if (hide && hidden.has(name) || restore && !hidden.has(name)) { already.push(chip); continue; }
    if (hide) hidden.add(name); else hidden.delete(name);
    if (hide && names.every((item) => hidden.has(item))) {
      // Nothing of the object would be left.
      if (next.parts.length < 2) return { reply: `That is the last piece of ${partLabel}. Say “remove ${partLabel}” to take the whole thing off.`, layout: null, changed: false };
      next.parts = next.parts.filter((item) => item !== part);
      done.push(`${partLabel}`);
      continue;
    }
    if (hidden.size) part.hidden = [...hidden]; else delete part.hidden;
    done.push(chip);
  }
  if (!done.length && !already.length) return null;
  if (!done.length) return { reply: hide ? 'That is already off the drawing.' : 'That is already on the drawing.', layout: null, changed: false };
  next.issues = [];
  const spoken = done.map((chip) => chip.includes(' · ') ? chip.split(' · ').slice(1).join(' · ') : chip);
  return { reply: `${restore ? 'Put back' : 'Removed'} ${spoken.join(', ')}.`, layout: next, changed: true };
}

/** "Remove the top guard" / "remove the railing" typed with nothing selected: the stair's rail settings. */
export function applyStairRailRequest(layout, text, selected = []) {
  const sentence = sentenceOf(text);
  if (!sentence || hasMeasurement(sentence) || chipsOf(text, selected).some((chip) => chip.includes(' · '))) return null;
  const hide = /\b(?:remove|delete|hide|take off|get rid of)\b/i.test(sentence);
  const restore = /\b(?:put|restore|add)\b/i.test(sentence) && /\b(?:back|again)\b/i.test(sentence);
  if (!hide && !restore) return null;
  const stairs = layout.parts.filter((part) => part.construct?.template === 'stair');
  if (stairs.length !== 1) return null;
  const topOnly = /\btop guard\b/i.test(sentence);
  if (!topOnly && !/\b(?:railing|balustrade|glass (?:railing|panels?))\b/i.test(sentence)) return null;
  const next = structuredClone(layout);
  const construct = next.parts.find((part) => part.label === stairs[0].label).construct;
  let changed = false;
  if (topOnly) {
    const now = Number(construct.topGuard) > 0;
    if (hide && now) { construct.topGuard = null; changed = true; }
    if (restore && !now) { construct.topGuard = { mm: 1000, cm: 100, ft: 3 }[construct.unit] ?? 40; if (!construct.rail || construct.rail === 'none') construct.rail = 'glass'; changed = true; }
  } else {
    const now = construct.rail && construct.rail !== 'none';
    if (hide && now) { construct.rail = 'none'; construct.topGuard = null; changed = true; }
    if (restore && !now) { construct.rail = 'glass'; changed = true; }
  }
  const what = topOnly ? 'the top guard' : 'the railing';
  if (!changed) return { reply: `${restore ? 'The' : 'The'} ${what.replace('the ', '')} is already ${restore ? 'on' : 'off'} the drawing.`, layout: null, changed: false };
  next.issues = [];
  return { reply: `${restore ? 'Put back' : 'Removed'} ${what}.`, layout: next, changed: true };
}

/** Remove or restore a drawn part. Anything else returns null so a real layout change can go to the model. */
export function applyKnownEdit(layout, text, selected = []) {
  return applyPieceRequest(layout, text, selected) ?? applyStairRailRequest(layout, text, selected) ?? applyComponentRequest(layout, text, selected) ?? applyHandleRequest(layout, text, selected) ?? applySideRequest(layout, text, selected) ?? (drawnPartSentence(text) ? { reply: 'I kept the drawing as it was.', layout: null, changed: false } : null);
}

function drawnPartSentence(text) {
  const sentence = sentenceOf(text);
  if (/\b(?:add|put|insert)\b/i.test(sentence) && !DRAWN_PART.test(sentence)) return false;
  return /\b(?:remove|delete|hide|take off|restore)\b/i.test(sentence) && DRAWN_PART.test(sentence);
}

/**
 * Keep a model rewrite to the one change the sentence asked for.
 * A neighbor, and a size the sentence never gave, stay as they were.
 */
export function limitToAsked(before, after, text, selected = []) {
  if (!after?.parts) return before;
  const sentence = sentenceOf(text);
  const named = new Set(partNames(before, chipsOf(text, selected)));
  for (const part of before.parts) if (sentence.toLowerCase().includes(part.label.toLowerCase())) named.add(part.label);
  // Nothing named and nothing selected is a whole-drawing request ("the lower ones are pull-outs too"):
  // the model's own size and recipe guards in editLayout already protect it.
  if (!named.size) return after;
  const adding = /\b(?:add|put|insert|new)\b/i.test(sentence);
  const removing = /\b(?:remove|delete|take off)\b/i.test(sentence);
  const sizing = hasMeasurement(sentence) || /\b(?:width|height|depth|wider|narrower|taller|shorter|deeper)\b/i.test(sentence);
  const afterBy = new Map(after.parts.map((part) => [part.label, part]));
  const parts = [];
  for (const was of before.parts) {
    const next = afterBy.get(was.label);
    if (!next) {
      if (removing && named.has(was.label)) continue;
      parts.push(structuredClone(was));
      continue;
    }
    if (!named.has(was.label)) { parts.push(structuredClone(was)); continue; }
    const keptPart = structuredClone(next);
    if (!sizing) {
      for (const key of ['width', 'height', 'depth', 'unit', 'quantity', 'slope', 'lowHeight', 'slopeRun', 'x', 'y', 'z', 'spacing']) {
        if (was[key] === undefined) delete keptPart[key];
        else keptPart[key] = was[key];
      }
    }
    if (was.nudge) keptPart.nudge = structuredClone(was.nudge);
    if (was.shifts) keptPart.shifts = structuredClone(was.shifts);
    parts.push(keptPart);
  }
  if (adding) for (const part of after.parts) if (!before.parts.some((item) => item.label === part.label)) parts.push(part);
  return { ...before, arrangement: after.arrangement ?? before.arrangement, overall: sizing ? (after.overall ?? before.overall) : before.overall, parts };
}

/**
 * Handles are drawn by the app, not stored as a separate piece, so "remove the handles"
 * is applied here instead of asking the model to find a field that does not exist.
 * Returns null when the sentence is about something else.
 */
export function applyHandleRequest(layout, text, selected = []) {
  const raw = String(text ?? '');
  const sentence = raw.split('\n').filter((line) => !/^Selected pieces:/.test(line) && !/^The attached photos/.test(line)).join(' ').trim();
  if (!/\b(?:handles?|knobs?)\b/i.test(sentence)) return null;
  if (/\d(?:[.,]\d+)?\s*(?:cm|mm|m\b|in\b|inch|ft|feet|foot|"|”)/i.test(sentence)) return null;
  const hide = /\b(?:remove|delete|take off|without|no|hide|drop|strip|off)\b/i.test(sentence);
  const show = /\b(?:add|restore|back)\b/i.test(sentence);
  if (!hide && !show) return null;
  const off = hide;
  const mentioned = layout.parts.filter((part) => sentence.toLowerCase().includes(part.label.toLowerCase())).map((part) => part.label);
  const picked = [...new Set([...partNames(layout, chipsOf(raw, selected)), ...mentioned])];
  const all = /\ball\b/i.test(sentence) || !picked.length;
  const labels = all ? layout.parts.map((part) => part.label) : picked;
  const next = structuredClone(layout);
  let changed = false;
  for (const part of next.parts) {
    if (!labels.includes(part.label)) continue;
    if (off) { if (part.handles !== false) { part.handles = false; changed = true; } }
    else if (part.handles === false) { delete part.handles; changed = true; }
  }
  const where = all ? '' : ` on ${labels.join(', ')}`;
  const reply = changed
    ? (off ? `Removed the handles${where}.` : `Put the handles back${where}.`)
    : (off ? 'The handles are already off.' : 'The handles are already on.');
  return { reply, layout: changed ? next : null, changed };
}

/**
 * The left and right walls of a pull-out are drawn by the app. "Remove the left side
 * of the pull-out on the right tall bay" turns that wall off for the named piece.
 * Returns null when the sentence is about something else.
 */
export function applySideRequest(layout, text, selected = []) {
  const raw = String(text ?? '');
  const sentence = raw.split('\n').filter((line) => !/^Selected pieces:/.test(line) && !/^The attached photos/.test(line)).join(' ').trim();
  const sideWord = sentence.match(/\b(left|right)\s+(?:side|wall|panel|partition)\b/i);
  if (!sideWord) return null;
  if (/\d(?:[.,]\d+)?\s*(?:cm|mm|m\b|in\b|inch|ft|feet|foot|"|”)/i.test(sentence)) return null;
  const show = /\b(?:add|restore)\b/i.test(sentence) || /\bput\b[^.]{0,40}\bback\b/i.test(sentence);
  const hide = !show && /\b(?:remove|delete|take off|without|no|hide|drop)\b/i.test(sentence);
  if (!hide && !show) return null;
  const side = sideWord[1].toLowerCase();
  const mentioned = layout.parts.filter((part) => sentence.toLowerCase().includes(part.label.toLowerCase())).map((part) => part.label);
  const picked = [...new Set([...partNames(layout, chipsOf(raw, selected)), ...mentioned])];
  if (!picked.length) return null;
  const next = structuredClone(layout);
  let changed = false;
  for (const part of next.parts) {
    if (!picked.includes(part.label)) continue;
    const sides = { ...(part.sides ?? {}) };
    if (hide) { if (sides[side] !== false) { sides[side] = false; part.sides = sides; changed = true; } }
    else if (sides[side] === false) { delete sides[side]; if (Object.keys(sides).length) part.sides = sides; else delete part.sides; changed = true; }
  }
  const names = picked.join(', ');
  const reply = changed
    ? (hide ? `Removed the ${side} side on ${names}.` : `Put the ${side} side back on ${names}.`)
    : (hide ? `The ${side} side is already off.` : `The ${side} side is already on.`);
  return { reply, layout: changed ? next : null, changed };
}

/**
 * Apply one sentence to the drawing the person is looking at.
 * Returns the checked layout, or layout:null when the picture should stay as it is.
 * Does not price anything and does not save the conversation.
 */
const signature = (value) => JSON.stringify({ arrangement: value.arrangement, overall: value.overall, parts: value.parts });

export async function previewLayoutEdit({ layout, text, selected = [], photos = [], edit }) {
  const names = chipsOf(text, selected).filter((name) => partNames(layout, [name]).length).slice(0, 8);
  const direct = applyKnownEdit(layout, text, names);
  if (direct) {
    if (!direct.changed || !direct.layout) return kept(direct.reply);
    let reviewed;
    try { reviewed = layoutReview(direct.layout); }
    catch { return kept('I couldn’t apply that, so I kept the drawing as it was.'); }
    return { reply: direct.reply, layout: reviewed.layout, changed: true };
  }
  const lines = [];
  if (names.length) lines.push(`Selected pieces: ${names.join(', ')}. A name after · is one component of that piece (door, drawer, pull-out, handle, side, slide, shelf, hinge, top, bottom, or back). Change only that.`);
  lines.push(String(text).trim());
  if (photos.length) lines.push('The attached photos show the look of a new or changed piece. Use them for shape and placement only. Do not invent a measurement from a photo; leave any size the person did not type as null.');
  let result;
  try { result = await edit(layout, lines.filter(Boolean).join('\n'), photos); }
  catch { return kept('I couldn’t apply that, so I kept the drawing as it was.'); }
  if (!result?.request) return kept('Tell me what to add, remove, or change.');
  if (!result.layout) return kept(result.reply || 'I kept the drawing as it was.');
  let reviewed;
  try { reviewed = layoutReview(limitToAsked(layout, result.layout, text, names)); }
  catch { return kept('I couldn’t apply that, so I kept the drawing as it was.'); }
  if (hardCount(reviewed.layout) > hardCount(layout)) return kept('I kept the drawing as it was. That change left a piece overlapping or off the wall.');
  let before;
  try { before = layoutReview(layout).layout; }
  catch { before = layout; }
  if (signature(reviewed.layout) === signature(before)) return kept('I kept the drawing as it was.');
  return { reply: result.reply || 'Updated the drawing.', layout: reviewed.layout, changed: true };
}
