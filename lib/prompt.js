// Server-side: checks a request against the restaurant config and builds the
// prompt. The model only ever sees text from the config, never free text from
// the request, so the endpoint can't be used as a general-purpose AI proxy.

import { FEELS, getRestaurant, resolvePicks, inferFeel, phraseOf } from '../public/assets/rules.js';

// Picked by `variant` so "Try another" gives a different draft.
export const STYLE_HINTS = [
  'Start with the overall visit.',
  'Start with the first point in the list.',
  'Keep it to two or three short sentences.',
  'Sound relaxed and conversational.',
  'End by saying whether you would come back.',
];

export const SYSTEM_PROMPT = `You write short Google reviews for a restaurant customer, using only the points the customer picked.

Rules:
- Write in the first person, as the customer. Plain, everyday English, the way a real diner writes.
- 2 to 4 sentences, 30 to 70 words.
- Use only the points given, and do not add new facts. Taste, spice, portion size, prices, decor, the menu, how the staff made the customer feel, or anything else not in the list counts as a new fact.
- Let the customer's overall feeling show in the wording, but never state it outright (no "I left feeling very happy" or "it was fine, nothing special").
- If they picked things that could be better, include them honestly and politely.
- No hashtags, no emojis, and no marketing words such as "culinary", "gem", "must-visit" or "delightful journey".
- Do not name the restaurant and do not mention star ratings.
- Reply in English with the review text only.`;

export function validateRequest(config, body) {
  if (!body || typeof body !== 'object') return { ok: false, error: 'bad_request' };
  const restaurant = getRestaurant(config, body.restaurant);
  if (!restaurant) return { ok: false, error: 'unknown_restaurant' };
  if (body.feel != null && !FEELS.some((f) => f.id === body.feel)) return { ok: false, error: 'bad_request' };
  const picks = resolvePicks(restaurant, body.picks);
  if (!picks) return { ok: false, error: 'bad_request' };
  const variant = Number.isInteger(body.variant) && body.variant >= 0 ? body.variant : 0;
  return { ok: true, restaurant, feel: inferFeel(body.feel, picks), picks, variant };
}

export function buildUserMessage({ feel, picks, variant }) {
  const lines = [`Overall feeling: ${feel.label} (${feel.tone}).`];
  if (picks.liked.length) {
    lines.push('Things I liked:', ...picks.liked.map((c) => `- ${phraseOf(c)}`));
  }
  if (picks.improve.length) {
    lines.push('Things that could be better:', ...picks.improve.map((c) => `- ${phraseOf(c)}`));
  }
  lines.push(`Style: ${STYLE_HINTS[variant % STYLE_HINTS.length]}`);
  return lines.join('\n');
}

// One worked example. Models follow "don't add facts" far better when shown
// a draft that sticks to the picks than when only told to.
const EXAMPLE_REQUEST = `Overall feeling: Good (happy).
Things I liked:
- the paneer tikka was tasty
- service was quick
Things that could be better:
- parking was hard to find
Style: Start with the overall visit.`;

const EXAMPLE_REVIEW = 'Good experience here overall. The paneer tikka was tasty and service was quick. Parking was a bit hard to find, but I’d still happily come back.';

export function buildMessages(request) {
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: EXAMPLE_REQUEST },
    { role: 'assistant', content: EXAMPLE_REVIEW },
    { role: 'user', content: buildUserMessage(request) },
  ];
}

// Strips wrapping quotes and stray whitespace. Rejects empty or runaway
// output, and output with characters from scripts a model sometimes slips
// into English text (seen with Qwen: "the餐厅 got noisy").
const STRAY_SCRIPT = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Cyrillic}]/u;

export function cleanReview(text) {
  if (typeof text !== 'string') return null;
  let t = text.replace(/\s+/g, ' ').trim();
  t = t.replace(/^["“”']+|["“”']+$/g, '').trim();
  if (t.length < 10 || t.length > 700) return null;
  if (STRAY_SCRIPT.test(t)) return null;
  return t;
}
