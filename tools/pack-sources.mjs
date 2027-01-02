/**
 * Compendium sources: one readable JSON file per document under packs-src/<pack>/<folders>/.
 * tools/build-packs.mjs turns them into the LevelDB packs the system ships.
 */
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/** What belongs to one world or one character, not to the content. */
const STATE_FIELDS = ['mastered', 'favorite', 'sustaining', 'variableManaPaid', 'variableApPaid', 'variableUpkeepPaid', 'extraUpkeepPaid'];

const slug = name => name.replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/Ä/g, 'Ae').replace(/Ö/g, 'Oe')
  .replace(/Ü/g, 'Ue').replace(/ß/g, 'ss').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'x';

/** Keys in the same order every time, so that a changed document gives a small diff. */
function ordered(value) {
  if (Array.isArray(value)) return value.map(ordered);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, ordered(value[key])]));
}

/** An Item of the world as it goes into a pack. */
export function cleanItem(item, stats) {
  const system = { ...item.system };
  for (const field of STATE_FIELDS) delete system[field];
  const effects = (item.effects ?? []).map(effect => {
    const { _stats, origin, ...rest } = effect;
    return { ...rest, _key: `!items.effects!${item._id}.${effect._id}` };
  });
  return {
    _id: item._id, _key: `!items!${item._id}`, _stats: stats, name: item.name, type: item.type, img: item.img,
    folder: item.folder ?? null, sort: item.sort ?? 0, // The flags of a world Item only note what happened in play (stormCast, actionCast).
    flags: {}, system, effects,
  };
}

/** A folder of the world as it goes into a pack; parent: its folder inside the pack. */
export function cleanFolder(folder, parent, stats) {
  return {
    _id: folder._id, _key: `!folders!${folder._id}`, _stats: stats, name: folder.name, type: 'Item', folder: parent,
    sorting: folder.sorting ?? 'a', sort: folder.sort ?? 0, color: folder.color ?? null, flags: {},
  };
}

const json = document => `${JSON.stringify(ordered(document), null, 2)}\n`;

/**
 * Replace the sources of every pack in the export.
 * @param {string} target   packs-src
 * @param {{stats: object, packs: Record<string, {folders: object[], items: object[]}>}} data
 * @return {Promise<Record<string, number>>}  Items written per pack.
 */
export async function writePackSources(target, { stats, packs }) {
  const written = {};
  for (const [pack, { folders, items }] of Object.entries(packs)) {
    if (!/^[a-z0-9-]+$/.test(pack)) throw new Error(`bad pack name ${pack}`);
    if (!items?.length) throw new Error(`pack ${pack} is empty`);
    const byId = new Map(folders.map(folder => [folder._id, folder]));
    const path = id => {
      const folder = byId.get(id);
      return folder ? [...path(folder.folder), slug(folder.name)] : [];
    };
    const root = join(target, pack);
    await rm(root, { recursive: true, force: true });
    for (const folder of folders) {
      const directory = join(root, ...path(folder._id));
      await mkdir(directory, { recursive: true });
      const parent = byId.has(folder.folder) ? folder.folder : null;
      await writeFile(join(directory, '_folder.json'), json(cleanFolder(folder, parent, stats)));
    }
    await mkdir(root, { recursive: true });
    for (const item of items) {
      const file = `${slug(item.name)}_${item._id}.json`;
      await writeFile(join(root, ...path(item.folder), file), json(cleanItem(item, stats)));
    }
    written[pack] = items.length;
  }
  return written;
}

/** Every source document of one pack. */
export async function readPackSources(directory) {
  const entries = await readdir(directory, { recursive: true, withFileTypes: true });
  const files = entries.filter(entry => entry.isFile() && entry.name.endsWith('.json'))
    .map(entry => join(entry.parentPath, entry.name)).sort();
  return Promise.all(files.map(async file => JSON.parse(await readFile(file, 'utf8'))));
}
