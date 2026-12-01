import {
  FEELS, MAX_PICKS, getRestaurant, resolvePicks, inferFeel, composeDraft, reviewLink,
} from './rules.js';

const AI_TIMEOUT_MS = 12_000;

const el = (id) => document.getElementById(id);
const ui = {
  loading: el('loading'), app: el('app'), missing: el('missing'),
  name: el('name'), feels: el('feels'), chips: el('chips'), improve: el('improve'),
  improveH: el('improve-h'), countHint: el('count-hint'),
  write: el('write'), draftBox: el('draft-box'), draft: el('draft'), again: el('again'),
  post: el('post'), own: el('own'), ownLink: el('own-link'), toast: el('toast'),
};

const state = {
  id: '',
  restaurant: null,
  feel: null,
  picks: [], // chip ids, in the order tapped
  variant: 0,
  aiAvailable: true,
  draftFor: '', // selection the current draft was written for
  busy: false,
  copyFailed: false,
};

function restaurantIdFromUrl() {
  const parts = location.pathname.split('/').filter(Boolean);
  if (parts[0] === 'r' && parts[1]) return decodeURIComponent(parts[1]);
  return new URLSearchParams(location.search).get('id') || '';
}

function selectionKey() {
  return (state.feel || '') + '|' + state.picks.join(',');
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
  // (or rewrites) the draft. Otherwise the draft's own buttons take over.
  const hasDraft = !ui.draftBox.hidden;
  const showWrite = !hasDraft || state.draftFor !== selectionKey();
  ui.write.hidden = !showWrite;
  ui.write.disabled = state.busy || state.picks.length === 0;
  if (state.busy) ui.write.textContent = 'Writing your review…';
  else if (state.picks.length === 0) ui.write.textContent = 'Pick a few words first';
  else if (hasDraft) ui.write.textContent = 'Update my review';
  else ui.write.textContent = 'Write my review';
  ui.write.classList.toggle('is-busy', state.busy && showWrite);
  ui.again.textContent = state.busy && !showWrite ? 'Writing…' : '↻ Try another';
  ui.again.disabled = state.busy;
  ui.post.disabled = state.busy;
}

let toastTimer = 0;
function toast(message, ms = 2600) {
  ui.toast.textContent = message;
  ui.toast.classList.add('is-on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ui.toast.classList.remove('is-on'), ms);
}

// ---------------------------------------------------------------- drafting

async function askAi(body) {
  if (!state.aiAvailable) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), AI_TIMEOUT_MS);
  try {
    const res = await fetch('/api/generate', {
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
  const picks = resolvePicks(state.restaurant, state.picks);
  if (!picks || state.busy) return;
  state.busy = true;
  const key = selectionKey();
  const variant = state.variant++;
  refresh();

  const text = (await askAi({ restaurant: state.id, feel: state.feel, picks: state.picks, variant }))
    || composeDraft(inferFeel(state.feel, picks), picks, variant);

  state.busy = false;
  state.draftFor = key;
  ui.draft.value = text;
  ui.draftBox.hidden = false;
  ui.draftBox.classList.remove('is-fresh');
  void ui.draftBox.offsetWidth; // restart the arrive animation
  ui.draftBox.classList.add('is-fresh');
  refresh();
  ui.draftBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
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

function onPost() {
  const text = ui.draft.value.trim();
  if (!text) {
    toast('Your review is empty. Write something or tap Try another.');
    return;
  }
  const link = reviewLink(state.restaurant);
  // Second tap after a failed copy: the customer copied by hand, just go.
  if (state.copyFailed && link) {
    location.href = link;
    return;
  }
  copyDraft(text).then((copied) => {
    if (!link) {
      toast(copied
        ? 'Copied! On a live stand this opens the restaurant’s Google review box.'
        : 'Demo stand: on a live stand this opens Google.', 4000);
      return;
    }
    if (copied) {
      toast('Review copied ✓ Opening Google…');
      setTimeout(() => { location.href = link; }, 900);
    } else {
      ui.draft.focus();
      ui.draft.select();
      toast('Press and hold to copy your review, then tap Open Google.', 4500);
      state.copyFailed = true;
      ui.post.textContent = 'Open Google';
    }
  });
}

// ---------------------------------------------------------------- start

function applyAccent(color) {
  if (typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color)) {
    document.documentElement.style.setProperty('--accent', color);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color);
  }
}

function showMissing() {
  ui.loading.hidden = true;
  ui.missing.hidden = false;
}

async function start() {
  state.id = restaurantIdFromUrl();
  let config;
  try {
    const res = await fetch('/restaurants.json');
    config = await res.json();
  } catch {
    config = null;
  }
  state.restaurant = getRestaurant(config, state.id);
  if (!state.restaurant) return showMissing();

  const r = state.restaurant;
  document.title = `Review ${r.name}`;
  ui.name.textContent = r.name;
  applyAccent(r.accent);

  ui.feels.append(...FEELS.map(makeFeel));
  ui.chips.append(...r.chips.map(makeChip));
  const improve = r.improve || [];
  ui.improve.append(...improve.map(makeChip));
  ui.improveH.hidden = improve.length === 0;

  const link = reviewLink(r);
  if (link) ui.ownLink.href = link;
  else ui.own.hidden = true;

  ui.write.addEventListener('click', writeDraft);
  ui.again.addEventListener('click', writeDraft);
  ui.post.addEventListener('click', onPost);

  refresh();
  ui.loading.hidden = true;
  ui.app.hidden = false;
}

start();
