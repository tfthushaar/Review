// Creates the demo stands in the Blob store if they don't exist yet.
// Never overwrites a stand someone has edited, unless run with --force.
//
//   vercel env pull .env.local          (once, to get BLOB_READ_WRITE_TOKEN)
//   node --env-file=.env.local scripts/seed.mjs [--force]

import { TYPES, presetChips } from '../public/assets/types.js';
import { validateStand } from '../public/assets/rules.js';
import { readStand, writeStand } from '../lib/store.js';
import { readFileSync } from 'node:fs';

const force = process.argv.includes('--force');

function stand(id, name, type, accent, extraChips = []) {
  const preset = presetChips(type);
  return { id, name, type, accent, placeId: '', reviewUrl: '', chips: [...extraChips, ...preset.chips], improve: preset.improve };
}

const DEMOS = [
  stand('demo', 'Spice Route Kitchen', 'restaurant', '#c2410c', [
    { id: 'biryani', label: 'Biryani', say: 'the biryani was excellent' },
    { id: 'butter-chicken', label: 'Butter chicken', say: 'the butter chicken was rich and tasty' },
    { id: 'dosa', label: 'Dosa', say: 'the dosa was crisp and fresh' },
  ]),
  stand('demo-salon', 'Glow Studio', 'salon', '#be185d'),
  stand('demo-gym', 'Iron Yard Fitness', 'gym', '#1d4ed8'),
];

if (!process.env.BLOB_READ_WRITE_TOKEN) {
  console.error('BLOB_READ_WRITE_TOKEN is not set. Run `vercel env pull .env.local` and use --env-file=.env.local.');
  process.exit(1);
}

// Customer pages read /s/<id>, which vercel.json rewrites to one store's
// public host. If the token belongs to a different store, admin saves would
// "work" while every stand page says "not set up". Catch that here.
async function checkRewriteHost() {
  const { head, BlobNotFoundError } = await import('@vercel/blob');
  const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  const rewrite = config.rewrites.find((r) => r.source === '/s/:id');
  const expected = new URL(rewrite.destination.replace(':id', 'x')).host;
  let actual;
  try {
    actual = new URL((await head('stands/demo.json')).url).host;
  } catch (err) {
    if (err instanceof BlobNotFoundError) return; // nothing written yet; checked again on the next run
    throw err;
  }
  if (actual !== expected) {
    console.error(`vercel.json rewrites /s/:id to ${expected}, but BLOB_READ_WRITE_TOKEN writes to ${actual}.`);
    console.error('Update the /s/:id rewrite in vercel.json to the second host and redeploy.');
    process.exit(1);
  }
  console.log(`ok     /s/:id rewrite matches the store (${actual})`);
}

for (const demo of DEMOS) {
  const { stand: clean, errors } = validateStand(demo, Object.keys(TYPES));
  if (errors.length) throw new Error(`${demo.id}: ${errors.join(' ')}`);
  const existing = await readStand(clean.id, { fresh: true });
  if (existing && !force) {
    console.log(`skip   ${clean.id} (already exists)`);
    continue;
  }
  await writeStand(clean);
  console.log(`${existing ? 'update' : 'create'} ${clean.id}`);
}

await checkRewriteHost();
