// Server-side: checks a draft request against the stand and builds the
// prompt. The model only ever sees text from the stand's saved config, never
// free text from the request, so the endpoint can't be used as a
// general-purpose AI proxy.

import { FEELS, resolvePicks, inferFeel, phraseOf, feelById } from '../public/assets/rules.js';
import { typeOf } from '../public/assets/types.js';

// Picked by `variant` so "Try another" gives a different draft.
export const STYLE_HINTS = [
  'Start with the overall visit.',
  'Start with the first point in the list.',
  'Keep it to two or three short sentences.',
  'Sound relaxed and conversational.',
  'End by saying whether you would come back.',
];

export function systemPrompt(type) {
  return `You write short Google reviews for a customer of a ${type.noun}, using only the points the customer picked.

Rules:
- Write in the first person, as the customer. Plain, everyday English, the way a real customer writes.
- 2 to 4 sentences, 30 to 70 words.
- Use only the points given, and do not add new facts. Anything not in the list counts as a new fact, including how the staff made the customer feel.
- For this kind of business, never mention: ${type.avoid}.
- Let the customer's overall feeling show in the wording, but never state it outright (no "I left feeling very happy" or "it was fine, nothing special").
- If they picked things that could be better, include them honestly and politely.
- No hashtags, no emojis, and no marketing words such as "gem", "must-visit" or "delightful journey".
- Do not name the business and do not mention star ratings.
- Reply in English with the review text only.`;
}

// `stand` must already be loaded; body comes from the customer's page.
export function validateRequest(stand, body) {
  if (!body || typeof body !== 'object') return { ok: false, error: 'bad_request' };
  if (body.feel != null && !FEELS.some((f) => f.id === body.feel)) return { ok: false, error: 'bad_request' };
  const picks = resolvePicks(stand, body.picks);
  if (!picks) return { ok: false, error: 'bad_request' };
  const variant = Number.isInteger(body.variant) && body.variant >= 0 ? body.variant : 0;
  return { ok: true, stand, feel: inferFeel(body.feel, picks), picks, variant };
}

function requestText(feel, liked, improve, variant) {
  const lines = [`Overall feeling: ${feel.label}.`];
  if (liked.length) lines.push('Things I liked:', ...liked.map((p) => `- ${p}`));
  if (improve.length) lines.push('Things that could be better:', ...improve.map((p) => `- ${p}`));
  lines.push(`Style: ${STYLE_HINTS[variant % STYLE_HINTS.length]}`);
  return lines.join('\n');
}

export function buildUserMessage({ feel, picks, variant }) {
  return requestText(feel, picks.liked.map(phraseOf), picks.improve.map(phraseOf), variant);
}

// One worked example per business type. Models follow "don't add facts" far
// better when shown a draft that sticks to the picks than when only told to.
export function buildMessages(request) {
  const type = typeOf(request.stand);
  const ex = type.example;
  return [
    { role: 'system', content: systemPrompt(type) },
    { role: 'user', content: requestText(feelById(ex.feel), ex.liked, ex.improve, 0) },
    { role: 'assistant', content: ex.review },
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
