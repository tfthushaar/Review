// Rules shared by the customer page (browser) and the review API (server).
// One definition of what a valid pick is, so both sides always agree.

export const MAX_PICKS = 6;

// How the customer felt overall. Shapes the tone of the draft only:
// every feeling leads to the same Google button (no review gating).
export const FEELS = [
  { id: 'loved', emoji: '😍', label: 'Loved it', tone: 'very happy' },
  { id: 'good', emoji: '🙂', label: 'Good', tone: 'happy' },
  { id: 'okay', emoji: '😐', label: 'Okay', tone: 'it was fine, nothing special' },
  { id: 'meh', emoji: '🙁', label: 'Not great', tone: 'disappointed' },
];

export function feelById(id) {
  return FEELS.find((f) => f.id === id) || null;
}

export function getRestaurant(config, id) {
  if (!config || typeof id !== 'string' || !Object.hasOwn(config, id)) return null;
  const r = config[id];
  if (!r || typeof r.name !== 'string' || !Array.isArray(r.chips)) return null;
  return r;
}

// Turns chip ids into chip objects. Returns null when any id is unknown,
// repeated, or the count is outside 1..MAX_PICKS, so callers can reject.
export function resolvePicks(restaurant, ids) {
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > MAX_PICKS) return null;
  if (new Set(ids).size !== ids.length) return null;
  const liked = [];
  const improve = [];
  for (const id of ids) {
    const good = restaurant.chips.find((c) => c.id === id);
    if (good) { liked.push(good); continue; }
    const bad = (restaurant.improve || []).find((c) => c.id === id);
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

// The sentence fragment a chip contributes, e.g. "the biryani was excellent".
export function phraseOf(chip) {
  return (chip.say || chip.label).trim();
}

export function reviewLink(restaurant) {
  if (restaurant.reviewUrl) return restaurant.reviewUrl;
  if (restaurant.placeId) {
    return 'https://search.google.com/local/writereview?placeid=' + encodeURIComponent(restaurant.placeId);
  }
  return null;
}

// ---------------------------------------------------------------------------
// Offline draft. Used when the AI is not configured, slow or unavailable, so
// the stand always produces something the customer can post or edit.

const OPENERS = {
  loved: ['Had a really lovely meal here.', 'Absolutely loved our visit.', 'Such a good experience here.'],
  good: ['Had a good experience here.', 'Nice place, enjoyed our meal.', 'Good visit overall.'],
  okay: ['It was an okay experience.', 'Decent visit overall.', 'Mixed experience, but not bad.'],
  meh: ['Not the best experience this time.', 'Our visit was a bit disappointing.', 'Expected a little more this time.'],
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
