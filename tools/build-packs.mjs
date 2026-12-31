/**
 * Build the compendium packs of the system from packs-src (runs in the release workflow).
 *
 *   npm install --no-save classic-level
 *   node tools/build-packs.mjs
 *
 * Without the package, CLASSIC_LEVEL can point at the copy inside a Foundry installation
 * (resources/app/node_modules/classic-level).
 */
import { readdir, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readPackSources } from './pack-sources.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const library = process.env.CLASSIC_LEVEL ? pathToFileURL(join(process.env.CLASSIC_LEVEL, 'index.js')).href : 'classic-level';
const { ClassicLevel } = await import(library);

for (const entry of await readdir(join(root, 'packs-src'), { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const documents = await readPackSources(join(root, 'packs-src', entry.name));
  const target = join(root, 'packs', entry.name);
  await rm(target, { recursive: true, force: true });
  const db = new ClassicLevel(target, { keyEncoding: 'utf8', valueEncoding: 'json' });
  await db.open();
  const batch = db.batch();
  for (const { _key, ...document } of documents) {
    // Embedded effects have their own entries; the Item only keeps their ids.
    if (document.effects) {
      for (const { _key: effectKey, ...effect } of document.effects) batch.put(effectKey, effect);
      document.effects = document.effects.map(effect => effect._id);
    }
    batch.put(_key, document);
  }
  await batch.write();
  await db.compactRange('', '￿');
  await db.close();
  console.log(`packs/${entry.name}: ${documents.length} documents`);
}
