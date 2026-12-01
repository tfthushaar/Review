import {
  FEELS, MAX_PICKS, STAND_ID, isRenderable, resolvePicks, inferFeel, composeDraft, reviewLink,
} from './rules.js';

const AI_TIMEOUT_MS = 12_000;
const DEFAULT_ACCENT = '#c2410c';

// Inside the admin's live preview: the stand arrives by postMessage instead
// of being loaded, and nothing navigates away.
const PREVIEW = new URLSearchParams(location.search).has('preview') && window.parent !== window;

const el = (id) => document.getElementById(id);
const ui = {
  loading: el('loading'), app: el('app'), missing: el('missing'),
  missingTitle: el('missing-title'), missingText: el('missing-text'), retry: el('retry'),
  staff: el('staff'), staffLink: el('staff-link'),
  name: el('name'), monogram: el('monogram'), feels: el('feels'), chips: el('chips'), improve: el('improve'),
  improveBlock: el('improve-block'), countHint: el('count-hint'),
  empty: el('empty'), write: el('write'), draftBox: el('draft-box'), draft: el('draft'), again: el('again'),
  post: el('post'), own: el('own'), ownLink: el('own-link'), toast: el('toast'),
};

const state = {
  stand: null,
  feel: null,
  picks: [], // chip ids, in the order tapped
  variant: 0,
  aiAvailable: true,
  draftFor: '', // selection the current draft was written for
  busy: false,
  copyFailed: false,
};

// A malformed escape in a tag's URL (e.g. /r/50%) must still end on the
// "not set up" message, never a spinner that spins forever.
function standIdFromUrl() {
  const parts = location.pathname.split('/').filter(Boolean);
  let raw = parts[0] === 'r' && parts[1] ? parts[1] : new URLSearchParams(location.search).get('id') || '';
  try { raw = decodeURIComponent(raw); } catch { return ''; }
  return raw.toLowerCase();
}

function selectionKey() {
  return (state.feel || '') + '|' + state.picks.join(',');
}

// ---------------------------------------------------------------- look

function initials(name) {
  const words = name.replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? words[0][0] + words[1][0] : (words[0] || '?').slice(0, 2);
  return letters.toUpperCase();
}

// Relative luminance per WCAG, to pick readable text on the accent colour.
function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function applyAccent(color) {
  const accent = typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color) ? color : DEFAULT_ACCENT;
  const root = document.documentElement.style;
  root.setProperty('--accent', accent);
  // White text unless the accent is so light that dark text reads better.
  const L = luminance(accent);
  root.setProperty('--accent-ink', (1.05 / (L + 0.05)) >= ((L + 0.05) / 0.05) ? '#ffffff' : '#1c1915');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', accent);
}

// ---------------------------------------------------------------- rendering

function makeFeel(feel) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'feel';
  b.setAttribute('role', 'radio');
  b.setAttribute('aria-checked', 'false');
  b.dataset.id = feel.id;
  const emoji = document.createElement('span');
  emoji.className = 'emoji';
  emoji.setAttribute('aria-hidden', 'true');
  emoji.textContent = feel.emoji;
  const label = document.createElement('span');
  label.textContent = feel.label;
  b.append(emoji, label);
  b.addEventListener('click', () => {
    state.feel = state.feel === feel.id ? null : feel.id;
    refresh();
  });
  return b;
}

function makeChip(chip) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'chip';
  b.setAttribute('aria-pressed', 'false');
  b.dataset.id = chip.id;
  b.textContent = chip.label;
  b.addEventListener('click', () => {
    const at = state.picks.indexOf(chip.id);
    if (at >= 0) state.picks.splice(at, 1);
    else if (state.picks.length < MAX_PICKS) state.picks.push(chip.id);
    refresh();
  });
  return b;
}

function render(stand) {
  state.stand = stand;
  // Keep taps that still make sense (matters while the admin edits a preview).
  const known = new Set([...stand.chips, ...(stand.improve || [])].map((x) => x.id));
  state.picks = state.picks.filter((id) => known.has(id)).slice(0, MAX_PICKS);

  document.title = `Review ${stand.name}`;
  ui.name.textContent = stand.name;
  ui.monogram.textContent = initials(stand.name);
  applyAccent(stand.accent);

  ui.chips.replaceChildren(...stand.chips.map(makeChip));
  const improve = stand.improve || [];
  ui.improve.replaceChildren(...improve.map(makeChip));
  ui.improveBlock.hidden = improve.length === 0;

  const link = reviewLink(stand);
  if (link) ui.ownLink.href = link;
  ui.own.hidden = !link;

  ui.loading.hidden = true;
  ui.missing.hidden = true;
  ui.app.hidden = false;
  refresh();
}

function refresh() {
  for (const b of ui.feels.children) {
    b.setAttribute('aria-checked', String(b.dataset.id === state.feel));
  }
  const full = state.picks.length >= MAX_PICKS;
  for (const b of [...ui.chips.children, ...ui.improve.children]) {
    const on = state.picks.includes(b.dataset.id);
    b.setAttribute('aria-pressed', String(on));
    b.disabled = full && !on;
  }
  ui.countHint.textContent = state.picks.length
    ? `${state.picks.length} of ${MAX_PICKS} picked`
    : `Pick up to ${MAX_PICKS}`;
  ui.countHint.classList.toggle('is-full', full);

  // Before the first draft, or once the picks change, the main button writes
  // (or rewrites) the draft. With a current draft, posting takes over.
  const hasDraft = !ui.draftBox.hidden;
  const stale = hasDraft && state.draftFor !== selectionKey();
  const showWrite = !hasDraft || stale;
  ui.empty.hidden = hasDraft;
  ui.write.hidden = !showWrite;
  ui.write.disabled = state.busy || state.picks.length === 0;
  if (state.busy) ui.write.textContent = 'Writing your review…';
  else if (state.picks.length === 0) ui.write.textContent = 'Pick a few words first';
  else if (stale) ui.write.textContent = 'Update review';
  else ui.write.textContent = 'Write my review';
  ui.write.classList.toggle('is-busy', state.busy && showWrite);

  ui.post.hidden = !hasDraft;
  ui.post.disabled = state.busy;
  if (state.copyFailed) ui.post.textContent = 'Open Google';
  else ui.post.textContent = stale ? 'Copy & post' : 'Copy & post on Google';

  ui.again.hidden = !hasDraft || stale;
  ui.again.disabled = state.busy;
  ui.again.lastChild.textContent = state.busy && !showWrite ? ' Writing…' : ' Try another';
}

let toastTimer = 0;
function toast(message, ms = 2800) {
  ui.toast.textContent = message;
  ui.toast.classList.add('is-on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ui.toast.classList.remove('is-on'), ms);
}

// ---------------------------------------------------------------- drafting

// Customers draft from the saved stand. The admin's live preview drafts from
// the stand as it is in the editor, through the signed-in admin API.
async function askAi(picksBody) {
  if (!state.aiAvailable) return null;
  const [url, body] = PREVIEW
    ? ['/api/admin', { action: 'draft', stand: state.stand, ...picksBody }]
    : ['/api/generate', { restaurant: state.stand.id, version: state.stand.updatedAt, ...picksBody }];
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), AI_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && typeof data.text === 'string' && data.text.trim()) return data.text.trim();
    if (data.error === 'not_configured') state.aiAvailable = false;
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function writeDraft() {
  const stand = state.stand;
  const picks = resolvePicks(stand, state.picks);
  if (!picks || state.busy) return;
  state.busy = true;
  const key = selectionKey();
  const variant = state.variant++;
  refresh();

  const text = (await askAi({ feel: state.feel, picks: [...state.picks], variant }))
    || composeDraft(inferFeel(state.feel, picks), picks, variant);

  state.busy = false;
  state.draftFor = key;
  state.copyFailed = false;
  ui.draft.value = text;
  ui.draftBox.hidden = false;
  ui.draftBox.classList.remove('is-fresh');
  void ui.draftBox.offsetWidth; // restart the arrive animation
  ui.draftBox.classList.add('is-fresh');
  refresh();
  ui.draftBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

// ---------------------------------------------------------------- posting

// Must start inside the click handler: browsers only allow clipboard writes
// during a user gesture, so nothing may be awaited before writeText.
async function copyDraft(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fall through to the older method */ }
  try {
    ui.draft.focus();
    ui.draft.select();
    return document.execCommand('copy');
  } catch {
    return false;
  }
}

function go(link) {
  if (PREVIEW) toast('Preview: customers go to Google at this point.', 3500);
  else location.href = link;
}

function onPost() {
  const text = ui.draft.value.trim();
  if (!text) {
    toast('Your review is empty. Write something or tap Try another.');
    return;
  }
  const link = reviewLink(state.stand);
  // Second tap after a failed copy: the customer copied by hand, just go.
  if (state.copyFailed && link) {
    go(link);
    return;
  }
  copyDraft(text).then((copied) => {
    if (!link) {
      toast(copied
        ? 'Copied! This stand isn’t linked to a Google listing yet.'
        : 'This stand isn’t linked to a Google listing yet.', 4000);
      return;
    }
    if (copied) {
      toast('Review copied ✓ Opening Google…');
      setTimeout(() => go(link), 900);
    } else {
      ui.draft.focus();
      ui.draft.select();
      state.copyFailed = true;
      refresh();
      toast('Press and hold to copy your review, then tap Open Google.', 4500);
    }
  });
}

// ---------------------------------------------------------------- start

function showProblem({ title, text, retry = false, setupId = '' }) {
  ui.loading.hidden = true;
  ui.app.hidden = true;
  ui.missing.hidden = false;
  ui.missingTitle.textContent = title;
  ui.missingText.textContent = text;
  ui.retry.hidden = !retry;
  ui.staff.hidden = !setupId;
  if (setupId) ui.staffLink.href = `/admin?new=${encodeURIComponent(setupId)}`;
}

async function load() {
  const id = standIdFromUrl();
  if (!STAND_ID.test(id)) {
    showProblem({ title: 'This stand isn’t set up yet', text: 'Please let the staff know. Thank you!' });
    return;
  }
  let res;
  try {
    res = await fetch(`/s/${encodeURIComponent(id)}`);
  } catch {
    showProblem({ title: 'Couldn’t load this page', text: 'Check your connection and try again.', retry: true });
    return;
  }
  if (res.status === 404 || res.status === 403) {
    showProblem({ title: 'This stand isn’t set up yet', text: 'Please let the staff know. Thank you!', setupId: id });
    return;
  }
  const stand = res.ok ? await res.json().catch(() => null) : null;
  if (!isRenderable(stand)) {
    showProblem({ title: 'Couldn’t load this page', text: 'Something went wrong on our side. Please try again.', retry: true });
    return;
  }
  render(stand);
}

function init() {
  ui.feels.append(...FEELS.map(makeFeel));
  ui.write.addEventListener('click', writeDraft);
  ui.again.addEventListener('click', writeDraft);
  ui.post.addEventListener('click', onPost);
  // Every way off the page goes through go(), so the preview never navigates.
  ui.ownLink.addEventListener('click', (e) => {
    if (!PREVIEW) return;
    e.preventDefault();
    go(ui.ownLink.href);
  });
  ui.retry.addEventListener('click', () => {
    ui.missing.hidden = true;
    ui.loading.hidden = false;
    load();
  });

  if (!PREVIEW) {
    load();
    return;
  }
  const badge = document.createElement('div');
  badge.className = 'preview-badge';
  badge.textContent = 'Live preview';
  document.body.append(badge);
  document.body.classList.add('is-preview');
  window.addEventListener('message', (e) => {
    if (e.origin !== location.origin || e.source !== window.parent) return;
    if (e.data?.type !== 'preview-stand') return;
    if (isRenderable(e.data.stand)) render(e.data.stand);
    else showProblem({ title: 'Nothing to preview yet', text: 'Add a business name and at least one chip.' });
  });
  window.parent.postMessage({ type: 'preview-ready' }, location.origin);
}

init();
