import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPackSources, cleanItem } from '../tools/pack-sources.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const manifest = JSON.parse(await readFile(join(root, 'system.json'), 'utf8'));
const packs = (await readdir(join(root, 'packs-src'), { withFileTypes: true })).filter(entry => entry.isDirectory()).map(entry => entry.name);

test('every source pack is declared in system.json and the other way round', () => {
  assert.deepEqual(manifest.packs.map(pack => pack.name).sort(), [...packs].sort());
  for (const pack of manifest.packs) assert.equal(pack.path, `packs/${pack.name}`);
  for (const folder of manifest.packFolders) for (const name of folder.packs) assert.ok(packs.includes(name), name);
});

for (const pack of packs) {
  test(`pack ${pack}: ids are unique and every reference has its target`, async () => {
    const documents = await readPackSources(join(root, 'packs-src', pack));
    const ids = documents.map(document => document._id);
    assert.equal(new Set(ids).size, ids.length);
    const folders = new Set(documents.filter(document => document._key.startsWith('!folders!')).map(document => document._id));
    for (const document of documents) {
      assert.match(document._id, /^[A-Za-z0-9]{16}$/, document.name);
      assert.ok(document.name, document._id);
      if (document.folder) assert.ok(folders.has(document.folder), `${document.name}: folder`);
      if (!document._key.startsWith('!items!')) continue;
      const effects = new Set(document.effects.map(effect => effect._id));
      for (const entry of document.system.foundryEffects ?? []) assert.ok(effects.has(entry.effectId), `${document.name}: effect ${entry.effectId}`);
      for (const effect of document.effects) assert.ok(!effect.origin, `${document.name}: effect keeps its origin`);
      for (const field of ['mastered', 'favorite', 'sustaining']) assert.ok(!(field in document.system), `${document.name}: ${field}`);
    }
  });
}

test('an Item loses what belongs to one world or character', () => {
  const item = cleanItem({
    _id: 'a'.repeat(16), name: 'x', type: 'spell', img: 'i', folder: null, flags: { core: { sourceId: 'x' }, sksk: { stormCast: 'x' } }, ownership: { default: 3 },
    system: { mastered: true, favorite: true, manaCost: 4 }, effects: [{ _id: 'b'.repeat(16), origin: 'Item.x', _stats: {}, name: 'e' }],
  }, {});
  assert.deepEqual(item.system, { manaCost: 4 });
  assert.deepEqual(item.flags, {});
  assert.equal(item.ownership, undefined);
  assert.deepEqual(item.effects, [{ _id: 'b'.repeat(16), name: 'e', _key: `!items.effects!${'a'.repeat(16)}.${'b'.repeat(16)}` }]);
});
