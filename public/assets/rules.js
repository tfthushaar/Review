// Rules shared by the customer page, the admin page (browser) and the API
// (server). One definition of what a valid stand and a valid pick are, so all
// three always agree.

export const MAX_PICKS = 6;

export const LIMITS = {
  name: 80,
  label: 40,
  say: 120,
  placeId: 300,
  reviewUrl: 500,
  chips: 24,
  improve: 12,
};

// Stand ids are the last part of the NFC URL: /r/<id>
export const STAND_ID = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;

// How the customer felt overall. Shapes the tone of the draft only:
// every feeling leads to the same Google button (no review gating).
export const FEELS = [
  { id: 'loved', emoji: '😍', label: 'Loved it' },
  { id: 'good', emoji: '🙂', label: 'Good' },
  { id: 'okay', emoji: '😐', label: 'Okay' },
  { id: 'meh', emoji: '🙁', label: 'Not great' },
];

export function feelById(id) {
  return FEELS.find((f) => f.id === id) || null;
}

export function slugify(text, max = 40) {
  return String(text ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/g, '');
}

const str = (v) => (typeof v === 'string' ? v.trim() : '');

function cleanChips(list, max, used, where, errors) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const raw of list) {
    const label = str(raw?.label);
    const say = str(raw?.say) || label.toLowerCase();
    if (!label) continue; // empty rows in the editor are simply dropped
    if (label.length > LIMITS.label) errors.push(`${where}: “${label.slice(0, 20)}…” is longer than ${LIMITS.label} characters.`);
    if (say.length > LIMITS.say) errors.push(`${where}: the sentence for “${label}” is longer than ${LIMITS.say} characters.`);
    let id = slugify(str(raw?.id) || label, 30) || 'chip';
    for (let n = 2; used.has(id); n += 1) id = `${slugify(label, 26) || 'chip'}-${n}`;
    used.add(id);
    out.push({ id, label, say });
  }
  if (out.length > max) errors.push(`${where}: at most ${max} chips.`);
  return out;
}

// Cleans a stand and lists what is wrong with it. `typeIds` is the list of
// known business types. Returns { stand, errors, warnings }.
export function validateStand(input, typeIds) {
  const errors = [];
  const warnings = [];
  const s = input && typeof input === 'object' ? input : {};

  const id = str(s.id).toLowerCase();
  if (!STAND_ID.test(id)) errors.push('Stand ID: 1–40 lowercase letters, numbers or dashes, not starting or ending with a dash.');

  const name = str(s.name);
  if (!name) errors.push('Business name is required.');
  else if (name.length > LIMITS.name) errors.push(`Business name: at most ${LIMITS.name} characters.`);

  const type = str(s.type);
  if (!typeIds.includes(type)) errors.push('Pick a business type.');

  const placeId = str(s.placeId);
  if (placeId && (placeId.length > LIMITS.placeId || !/^[A-Za-z0-9_-]+$/.test(placeId))) {
    errors.push('Google Place ID: letters, numbers, dashes and underscores only (it usually starts with “ChIJ”).');
  }
  const reviewUrl = str(s.reviewUrl);
  if (reviewUrl) {
    let ok = false;
    try { ok = new URL(reviewUrl).protocol === 'https:'; } catch { ok = false; }
    if (!ok || reviewUrl.length > LIMITS.reviewUrl) errors.push('Review link must be a full https:// address.');
  }
  if (!placeId && !reviewUrl) warnings.push('No Google link yet: customers can write and copy a review, but the button won’t open Google.');

  const accent = str(s.accent);
  if (accent && !/^#[0-9a-f]{6}$/i.test(accent)) errors.push('Colour must look like #c2410c.');

  const used = new Set();
  const chips = cleanChips(s.chips, LIMITS.chips, used, 'What stood out', errors);
  const improve = cleanChips(s.improve, LIMITS.improve, used, 'Could be better', errors);
  if (chips.length === 0) errors.push('Add at least one “What stood out” chip.');

  return {
    stand: { id, name, type, placeId, reviewUrl, accent: accent.toLowerCase(), chips, improve },
    errors,
    warnings,
  };
}

// Light check for the customer page: is this something we can render?
export function isRenderable(stand) {
  return Boolean(stand && typeof stand.name === 'string' && Array.isArray(stand.chips) && stand.chips.length);
}

// Turns chip ids into chip objects. Returns null when any id is unknown,
// repeated, or the count is outside 1..MAX_PICKS, so callers can reject.
export function resolvePicks(stand, ids) {
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > MAX_PICKS) return null;
  if (new Set(ids).size !== ids.length) return null;
  const liked = [];
  const improve = [];
  for (const id of ids) {
    const good = stand.chips.find((x) => x.id === id);
    if (good) { liked.push(good); continue; }
    const bad = (stand.improve || []).find((x) => x.id === id);
    if (bad) { improve.push(bad); continue; }
    return null;
  }
  return { liked, improve };
}

// When the customer skips the feeling buttons, guess from what they picked.
export function inferFeel(feelId, picks) {
  const chosen = feelById(feelId);
  if (chosen) return chosen;
  if (picks.liked.length === 0) return feelById('meh');
  if (picks.improve.length > 0) return feelById('okay');
  return feelById('good');
}

// The sentence fragment a chip contributes, e.g. "the staff were friendly".
export function phraseOf(chip) {
  return (chip.say || chip.label).trim();
}

export function reviewLink(stand) {
  if (stand.reviewUrl) return stand.reviewUrl;
  if (stand.placeId) {
    return 'https://search.google.com/local/writereview?placeid=' + encodeURIComponent(stand.placeId);
  }
  return null;
}

// ---------------------------------------------------------------------------
// Offline draft. Used when the AI is not configured, slow or unavailable, so
// the stand always produces something the customer can post or edit. Worded
// to fit any kind of business.

const OPENERS = {
  loved: ['Had a really great experience here.', 'Absolutely loved it here.', 'Such a good experience.'],
  good: ['Had a good experience here.', 'Good experience overall.', 'Happy with my visit.'],
  okay: ['It was an okay experience.', 'Decent overall.', 'Mixed experience, but not bad.'],
  meh: ['Not the best experience this time.', 'A bit disappointing this time.', 'Expected a little more this time.'],
};

const CLOSERS = {
  loved: ['Will definitely be back!', 'Highly recommend.', 'Can’t wait to come again.'],
  good: ['Would come again.', 'Worth a visit.', 'Would recommend.'],
  okay: ['Might give it another try.', 'Hope it’s even better next time.', ''],
  meh: ['Hope they improve.', 'Hope it’s better next time.', ''],
};

const BUT_SMALL = ['Only thing:', 'One small thing,', 'If anything,'];

function pick(list, n) {
  return list[n % list.length];
}

function capitalize(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function joinAnd(parts) {
  if (parts.length <= 1) return parts.join('');
  return parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1];
}

export function composeDraft(feel, picks, variant = 0) {
  const n = Math.abs(Math.trunc(variant)) || 0;
  const happy = feel.id === 'loved' || feel.id === 'good';
  const sentences = [pick(OPENERS[feel.id], n)];

  const liked = picks.liked.map(phraseOf);
  const improve = picks.improve.map(phraseOf);

  if (liked.length) {
    const line = joinAnd(liked);
    sentences.push(happy ? capitalize(line) + '.' : 'On the plus side, ' + line + '.');
  }
  if (improve.length) {
    const line = joinAnd(improve);
    if (happy && liked.length) sentences.push(pick(BUT_SMALL, n + 1) + ' ' + line + '.');
    else if (liked.length) sentences.push('But ' + line + '.');
    else sentences.push(capitalize(line) + '.');
  }
  const closer = pick(CLOSERS[feel.id], n + 2);
  if (closer) sentences.push(closer);
  return sentences.join(' ');
}
