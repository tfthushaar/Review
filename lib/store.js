// Stand storage: one JSON blob per stand at stands/<id>.json in Vercel Blob.
// Customers read stands through the CDN (/s/<id> is rewritten to the blob in
// vercel.json). The admin needs the latest save, so "fresh" reads ask the
// Blob API (never cached) which version is current, then fetch that exact
// version by a version-specific URL that no older cached copy can answer.
// (The SDK's get({ useCache: false }) only bypasses the CDN for private
// stores, and this store is public.)

import { get, head, put, del, list, BlobNotFoundError } from '@vercel/blob';
import { isRenderable } from '../public/assets/rules.js';

const PREFIX = 'stands/';
const CACHE_SECONDS = 60; // how long the CDN may serve an old copy after a save

async function fetchVersion(url, uploadedAt) {
  const res = await fetch(`${url}?v=${new Date(uploadedAt).getTime()}`, { cache: 'no-store' });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Blob read failed with ${res.status}`);
  return res.json();
}

const blobBackend = {
  async read(id, fresh) {
    const pathname = `${PREFIX}${id}.json`;
    if (!fresh) {
      const res = await get(pathname, { access: 'public' });
      if (!res || res.statusCode !== 200) return null;
      return JSON.parse(await new Response(res.stream).text());
    }
    let meta;
    try {
      meta = await head(pathname);
    } catch (err) {
      if (err instanceof BlobNotFoundError) return null;
      throw err;
    }
    return fetchVersion(meta.url, meta.uploadedAt);
  },
  async write(stand) {
    await put(`${PREFIX}${stand.id}.json`, JSON.stringify(stand), {
      access: 'public',
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: 'application/json',
      cacheControlMaxAge: CACHE_SECONDS,
    });
  },
  async remove(id) {
    await del(`${PREFIX}${id}.json`);
  },
  // Every stand, fresh: list() is authoritative and gives each blob's version.
  async all() {
    const blobs = [];
    let cursor;
    do {
      const page = await list({ prefix: PREFIX, cursor, limit: 1000 });
      blobs.push(...page.blobs.filter((b) => /^stands\/.+\.json$/.test(b.pathname)));
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
    return Promise.all(blobs.map((b) => fetchVersion(b.url, b.uploadedAt).catch(() => null)));
  },
};

let backend = blobBackend;

// Tests and local runs swap in an in-memory store. Put an entry in the
// returned map's `cdn` map to simulate the CDN still serving an old copy.
export function useMemoryStore(initial = []) {
  const copy = (s) => JSON.parse(JSON.stringify(s));
  const data = new Map(initial.map((s) => [s.id, copy(s)]));
  const cdn = new Map();
  data.cdn = cdn;
  backend = {
    async read(id, fresh) {
      if (!fresh && cdn.has(id)) return copy(cdn.get(id));
      return data.has(id) ? copy(data.get(id)) : null;
    },
    async write(stand) { data.set(stand.id, copy(stand)); },
    async remove(id) { data.delete(id); },
    async all() { return [...data.values()].map(copy); },
  };
  return data;
}

export function storeConfigured() {
  return backend !== blobBackend || Boolean(process.env.BLOB_READ_WRITE_TOKEN);
}

export function readStand(id, { fresh = false } = {}) {
  return backend.read(id, fresh);
}

export async function writeStand(stand) {
  const saved = { ...stand, updatedAt: new Date().toISOString() };
  await backend.write(saved);
  return saved;
}

export function removeStand(id) {
  return backend.remove(id);
}

// Summaries for the admin list. A malformed blob (hand-uploaded, or from an
// older version) is skipped rather than breaking the whole list.
export async function listStands() {
  const stands = await backend.all();
  return stands
    .filter((s) => isRenderable(s) && typeof s.id === 'string')
    .map((s) => ({ id: s.id, name: s.name, type: s.type, updatedAt: s.updatedAt || null }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
