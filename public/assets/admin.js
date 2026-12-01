import { TYPES, presetChips } from './types.js';
import { validateStand, slugify, STAND_ID } from './rules.js';

const TYPE_IDS = Object.keys(TYPES);
const DEFAULT_ACCENT = '#c2410c';

const el = (id) => document.getElementById(id);
const ui = {
  loading: el('loading'), signin: el('signin'), workspace: el('workspace'),
  signinForm: el('signin-form'), username: el('username'), password: el('password'),
  signinError: el('signin-error'), signinBtn: el('signin-btn'), signout: el('signout'),
  count: el('count'), newBtn: el('new'), search: el('search'), list: el('list'), listEmpty: el('list-empty'),
  form: el('form'), kind: el('editor-kind'), title: el('editor-title'), status: el('status'),
  name: el('f-name'), type: el('f-type'), id: el('f-id'), accentPick: el('f-accent-pick'), accent: el('f-accent'),
  place: el('f-place'), url: el('f-url'),
  linkBox: el('link-box'), nfcLink: el('nfc-link'), copyLink: el('copy-link'), openLink: el('open-link'),
  likedRows: el('liked-rows'), improveRows: el('improve-rows'), likedCount: el('liked-count'), improveCount: el('improve-count'),
  resetChips: el('reset-chips'), messages: el('messages'), save: el('save'), del: el('delete'),
  preview: el('preview'), toast: el('toast'),
};

const state = {
  stands: [],
  currentId: null, // saved stand being edited; null while creating a new one
  snapshot: '', // form contents as last loaded or saved, for "unsaved changes"
  baseUpdatedAt: '', // version of the stand the editor loaded, so saves can't overwrite a newer one
  lastType: '',
  idTouched: false,
  started: false,
  busy: false,
};

class SignedOut extends Error {}

// ---------------------------------------------------------------- server

async function api(action, payload = {}) {
  const res = await fetch('/api/admin', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ action, ...payload }),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && action !== 'login') {
    showSignin('Your session ended. Please sign in again.');
    throw new SignedOut();
  }
  return { ok: res.ok, status: res.status, data };
}

const ERRORS = {
  wrong_credentials: 'Wrong username or password.',
  too_many_attempts: 'Too many attempts. Please wait a few minutes and try again.',
  auth_not_configured: 'Admin sign-in isn’t set up on the server yet.',
  store_not_configured: 'Storage isn’t connected on the server yet.',
  store_error: 'The server couldn’t reach storage. Please try again.',
  not_found: 'That stand no longer exists.',
};
const errorText = (code) => ERRORS[code] || 'Something went wrong. Please try again.';

let toastTimer = 0;
function toast(message, ms = 3000) {
  ui.toast.textContent = message;
  ui.toast.classList.add('is-on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ui.toast.classList.remove('is-on'), ms);
}

// ---------------------------------------------------------------- sign in

function showSignin(message = '') {
  ui.loading.hidden = true;
  ui.workspace.hidden = true;
  ui.signin.hidden = false;
  ui.signinError.hidden = !message;
  ui.signinError.textContent = message;
  ui.password.value = '';
  (ui.username.value ? ui.password : ui.username).focus();
}

ui.signinForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (state.busy) return;
  state.busy = true;
  ui.signinBtn.disabled = true;
  ui.signinBtn.textContent = 'Signing in…';
  try {
    const { ok, data } = await api('login', { username: ui.username.value, password: ui.password.value });
    if (ok) await startWorkspace();
    else showSignin(errorText(data.error));
  } catch {
    showSignin('Couldn’t reach the server. Check your connection.');
  } finally {
    state.busy = false;
    ui.signinBtn.disabled = false;
    ui.signinBtn.textContent = 'Sign in';
  }
});

ui.signout.addEventListener('click', async () => {
  if (isDirty() && !confirm('You have unsaved changes. Sign out anyway?')) return;
  await api('logout').catch(() => {});
  state.snapshot = formJson(); // nothing to warn about any more
  showSignin();
});

// ---------------------------------------------------------------- stand list

function typeLabel(id) {
  return TYPES[id]?.label || 'No type';
}

function renderList() {
  const q = ui.search.value.trim().toLowerCase();
  const shown = state.stands.filter((s) => !q || s.name.toLowerCase().includes(q) || s.id.includes(q));
  ui.count.textContent = state.stands.length ? `(${state.stands.length})` : '';
  ui.listEmpty.hidden = state.stands.length > 0;
  ui.list.replaceChildren(...shown.map((s) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('aria-current', String(s.id === state.currentId));
    const name = document.createElement('span');
    name.className = 's-name';
    name.textContent = s.name;
    const meta = document.createElement('span');
    meta.className = 's-meta';
    meta.textContent = `/r/${s.id} · ${typeLabel(s.type)}`;
    b.append(name, meta);
    b.addEventListener('click', () => openStand(s.id));
    li.append(b);
    return li;
  }));
}

function upsertSummary(stand) {
  const summary = { id: stand.id, name: stand.name, type: stand.type, updatedAt: stand.updatedAt };
  const at = state.stands.findIndex((s) => s.id === stand.id);
  if (at >= 0) state.stands[at] = summary;
  else state.stands.push(summary);
  state.stands.sort((a, b) => a.name.localeCompare(b.name));
}

ui.search.addEventListener('input', renderList);

// ---------------------------------------------------------------- chip rows

function makeRow(chip = { id: '', label: '', say: '' }) {
  const row = document.createElement('div');
  row.className = 'row';
  row.dataset.id = chip.id || '';
  const label = document.createElement('input');
  label.className = 'label';
  label.maxLength = 40;
  label.placeholder = 'Chip';
  label.setAttribute('aria-label', 'Chip text');
  label.value = chip.label;
  const say = document.createElement('input');
  say.className = 'say';
  say.maxLength = 120;
  say.placeholder = 'In a sentence (optional)';
  say.setAttribute('aria-label', 'How it reads in a sentence');
  say.value = chip.say || '';
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'remove';
  remove.textContent = '×';
  remove.setAttribute('aria-label', `Remove ${chip.label || 'chip'}`);
  remove.addEventListener('click', () => {
    row.remove();
    onChange();
  });
  row.append(label, say, remove);
  return row;
}

function readRows(container) {
  return [...container.children].map((row) => ({
    id: row.dataset.id || '',
    label: row.querySelector('.label').value,
    say: row.querySelector('.say').value,
  }));
}

function setChips({ chips, improve }) {
  ui.likedRows.replaceChildren(...chips.map(makeRow));
  ui.improveRows.replaceChildren(...improve.map(makeRow));
}

// Compares what the customer would see, ignoring ids and blank rows.
function sameChips(a, b) {
  const norm = (list) => list.filter((x) => x.label.trim()).map((x) => `${x.label.trim()}|${(x.say || '').trim()}`).join('\n');
  return norm(a.chips) === norm(b.chips) && norm(a.improve) === norm(b.improve);
}

document.querySelectorAll('[data-add]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const container = btn.dataset.add === 'liked' ? ui.likedRows : ui.improveRows;
    const row = makeRow();
    container.append(row);
    row.querySelector('.label').focus();
    onChange();
  });
});

// ---------------------------------------------------------------- form

for (const [id, t] of Object.entries(TYPES)) {
  const o = document.createElement('option');
  o.value = id;
  o.textContent = t.label;
  ui.type.append(o);
}
const typePlaceholder = new Option('Choose a type…', '');
typePlaceholder.disabled = true;
ui.type.prepend(typePlaceholder);

function readForm() {
  return {
    id: ui.id.value.trim().toLowerCase(),
    name: ui.name.value,
    type: ui.type.value,
    placeId: ui.place.value,
    reviewUrl: ui.url.value,
    accent: ui.accent.value.trim(),
    chips: readRows(ui.likedRows),
    improve: readRows(ui.improveRows),
  };
}

const formJson = () => JSON.stringify(readForm());
const isDirty = () => !ui.workspace.hidden && formJson() !== state.snapshot;

function fillForm(stand) {
  ui.name.value = stand.name || '';
  ui.type.value = TYPES[stand.type] ? stand.type : '';
  state.lastType = ui.type.value;
  ui.id.value = stand.id || '';
  ui.accent.value = stand.accent || '';
  ui.accentPick.value = /^#[0-9a-f]{6}$/i.test(stand.accent || '') ? stand.accent : DEFAULT_ACCENT;
  ui.place.value = stand.placeId || '';
  ui.url.value = stand.reviewUrl || '';
  setChips({ chips: stand.chips || [], improve: stand.improve || [] });
  state.baseUpdatedAt = stand.updatedAt || '';
  state.snapshot = formJson();
  showMessages([], []);
  onChange();
}

function showMessages(errors, warnings) {
  const list = errors.length ? errors : warnings;
  ui.messages.hidden = list.length === 0;
  ui.messages.className = `messages ${errors.length ? 'is-error' : 'is-warn'}`;
  ui.messages.replaceChildren(...list.map((m) => {
    const p = document.createElement('p');
    p.textContent = m;
    return p;
  }));
}

function onChange() {
  const form = readForm();
  const isNew = !state.currentId;
  ui.kind.textContent = isNew ? 'New stand' : typeLabel(form.type);
  ui.title.textContent = form.name.trim() || (isNew ? 'Set up a stand' : 'Untitled stand');
  ui.id.readOnly = !isNew;
  ui.id.title = isNew ? '' : 'The ID is written on the NFC tag, so it can’t change after saving.';
  ui.del.hidden = isNew;
  ui.resetChips.hidden = !form.type;

  const idOk = STAND_ID.test(form.id);
  ui.id.setAttribute('aria-invalid', String(Boolean(form.id) && !idOk));
  ui.linkBox.hidden = !idOk;
  if (idOk) {
    const link = `${location.origin}/r/${form.id}`;
    ui.nfcLink.textContent = link;
    ui.openLink.href = link;
    ui.openLink.hidden = isNew;
  }
  const liked = form.chips.filter((x) => x.label.trim()).length;
  const improve = form.improve.filter((x) => x.label.trim()).length;
  ui.likedCount.textContent = `${liked}`;
  ui.improveCount.textContent = `${improve}`;

  const dirty = formJson() !== state.snapshot;
  ui.status.textContent = dirty ? 'Unsaved changes' : (isNew ? '' : 'Saved');
  ui.status.className = `status ${dirty ? 'is-dirty' : 'is-saved'}`;
  ui.status.hidden = !ui.status.textContent;
  sendPreview();
}

ui.form.addEventListener('input', (e) => {
  if (e.target === ui.name && !state.currentId && !state.idTouched) ui.id.value = slugify(ui.name.value);
  if (e.target === ui.id) {
    state.idTouched = true;
    ui.id.value = ui.id.value.toLowerCase().replace(/[^a-z0-9-]/g, '-');
  }
  if (e.target === ui.accentPick) ui.accent.value = ui.accentPick.value;
  if (e.target === ui.accent && /^#[0-9a-f]{6}$/i.test(ui.accent.value.trim())) ui.accentPick.value = ui.accent.value.trim();
  if (e.target !== ui.type) onChange();
});

ui.id.addEventListener('blur', () => {
  if (!state.currentId) {
    ui.id.value = slugify(ui.id.value);
    onChange();
  }
});

ui.type.addEventListener('change', () => {
  const next = ui.type.value;
  const current = { chips: readRows(ui.likedRows), improve: readRows(ui.improveRows) };
  const empty = !current.chips.some((x) => x.label.trim()) && !current.improve.some((x) => x.label.trim());
  const untouched = empty || (state.lastType && sameChips(current, presetChips(state.lastType)));
  if (untouched || confirm(`Replace the chips with the “${TYPES[next].label}” preset? Your chip edits will be lost.`)) {
    setChips(presetChips(next));
  }
  state.lastType = next;
  onChange();
});

ui.resetChips.addEventListener('click', () => {
  const type = ui.type.value;
  if (!type) return;
  if (!confirm(`Replace all chips with the “${TYPES[type].label}” preset?`)) return;
  setChips(presetChips(type));
  onChange();
});

ui.copyLink.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(ui.nfcLink.textContent);
    toast('NFC link copied');
  } catch {
    toast('Couldn’t copy. Select the link and copy it by hand.');
  }
});

// ---------------------------------------------------------------- open / new / save / delete

function setUrl(params) {
  const q = new URLSearchParams(params).toString();
  history.replaceState(null, '', `/admin${q ? `?${q}` : ''}`);
}

function newStand(prefillId = '') {
  if (isDirty() && !confirm('Discard your unsaved changes?')) return;
  state.currentId = null;
  state.idTouched = Boolean(prefillId);
  fillForm({ id: prefillId, name: '', type: '', accent: '', placeId: '', reviewUrl: '', chips: [], improve: [] });
  renderList();
  setUrl(prefillId ? { new: prefillId } : {});
  ui.name.focus();
}

async function openStand(id) {
  if (id === state.currentId) return;
  if (isDirty() && !confirm('Discard your unsaved changes?')) return;
  try {
    const { ok, data } = await api('get', { id });
    if (!ok) {
      toast(errorText(data.error));
      if (data.error === 'not_found') {
        state.stands = state.stands.filter((s) => s.id !== id);
        renderList();
      }
      return;
    }
    state.currentId = id;
    state.idTouched = true;
    fillForm(data.stand);
    renderList();
    setUrl({ stand: id });
  } catch (err) {
    if (!(err instanceof SignedOut)) toast('Couldn’t load that stand. Check your connection.');
  }
}

ui.newBtn.addEventListener('click', () => newStand());

ui.form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (state.busy) return;
  const { stand, errors } = validateStand(readForm(), TYPE_IDS);
  if (errors.length) {
    showMessages(errors, []);
    return;
  }
  state.busy = true;
  ui.save.disabled = true;
  ui.save.textContent = 'Saving…';
  try {
    const { ok, data } = await api('save', { stand, isNew: !state.currentId, baseUpdatedAt: state.baseUpdatedAt });
    if (!ok) {
      showMessages(data.errors || [errorText(data.error)], []);
      return;
    }
    state.currentId = data.stand.id;
    state.idTouched = true;
    fillForm(data.stand);
    showMessages([], data.warnings || []);
    upsertSummary(data.stand);
    renderList();
    setUrl({ stand: data.stand.id });
    toast('Saved. The stand updates within a minute.');
  } catch (err) {
    if (!(err instanceof SignedOut)) showMessages(['Couldn’t save. Check your connection and try again.'], []);
  } finally {
    state.busy = false;
    ui.save.disabled = false;
    ui.save.textContent = 'Save stand';
  }
});

ui.del.addEventListener('click', async () => {
  const id = state.currentId;
  if (!id) return;
  const name = ui.name.value.trim() || id;
  if (!confirm(`Delete “${name}”? Its NFC tag will show “not set up” until you create a stand with the ID “${id}” again.`)) return;
  try {
    const { ok, data } = await api('delete', { id });
    if (!ok) {
      toast(errorText(data.error));
      return;
    }
    state.stands = state.stands.filter((s) => s.id !== id);
    state.snapshot = formJson();
    toast(`Deleted “${name}”.`);
    newStand();
  } catch (err) {
    if (!(err instanceof SignedOut)) toast('Couldn’t delete. Check your connection.');
  }
});

window.addEventListener('beforeunload', (e) => {
  if (isDirty()) {
    e.preventDefault();
    e.returnValue = '';
  }
});

// ---------------------------------------------------------------- live preview

// Always posts: if the frame isn't listening yet, it announces itself with
// "preview-ready" once it is, and gets the stand then. Either side may load
// first.
let previewTimer = 0;
function sendPreview() {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(() => {
    if (ui.workspace.hidden) return;
    const { stand } = validateStand(readForm(), TYPE_IDS); // same clean-up the server does
    ui.preview.contentWindow?.postMessage({ type: 'preview-stand', stand: { ...stand, id: stand.id || 'preview' } }, location.origin);
  }, 120);
}

window.addEventListener('message', (e) => {
  if (e.origin !== location.origin || e.source !== ui.preview.contentWindow) return;
  if (e.data?.type === 'preview-ready') sendPreview();
});

// ---------------------------------------------------------------- start

async function startWorkspace() {
  const { ok, data } = await api('list');
  ui.loading.hidden = true;
  ui.signin.hidden = true;
  ui.workspace.hidden = false;
  state.stands = ok ? data.stands : [];
  if (!ok) toast(errorText(data.error), 5000);
  renderList();

  // Signed back in after the session ended: keep whatever was being edited.
  if (state.started) return;
  state.started = true;
  state.snapshot = formJson(); // the empty form is not "unsaved changes"

  const params = new URLSearchParams(location.search);
  const wantNew = params.get('new');
  const wantStand = params.get('stand');
  if (wantNew != null) {
    const id = slugify(wantNew);
    if (state.stands.some((s) => s.id === id)) await openStand(id);
    else newStand(id);
  } else if (wantStand && state.stands.some((s) => s.id === wantStand)) {
    await openStand(wantStand);
  } else if (state.stands.length) {
    await openStand(state.stands[0].id);
  } else {
    newStand();
  }
}

async function boot() {
  try {
    const { data } = await api('session');
    if (data.signedIn) await startWorkspace();
    else showSignin(data.configured === false ? errorText('auth_not_configured') : '');
  } catch (err) {
    if (!(err instanceof SignedOut)) showSignin('Couldn’t reach the server. Check your connection.');
  }
}

boot();
