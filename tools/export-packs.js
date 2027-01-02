// Run on the Foundry page as GM (browser console or a script macro) while
// `node tools/receive-packs.mjs <origin of this server>` waits on this computer.
// Sends the world Items of the folders below; they become the compendiums of the system.
(async () => {
  // pack name -> the world Item folders it takes (with their subfolders), as "Parent/Child" paths.
  const PACKS = {
    spells: ['Magie/Einfache Magie', 'Magie/Erweiterte Magie/Bardenmagie', 'Magie/Erweiterte Magie/Blutmagie', 'Magie/Erweiterte Magie/Kampfkunst', 'Magie/Erweiterte Magie/Raummagie', 'Magie/Erweiterte Magie/Wahrsagung', 'Magie/Erweiterte Magie/Zeitmagie', 'Magie/Kombinierte Magie/Sturmmagie', 'Magie/Kombinierte Magie/Chaos Magie'],
  };
  const pathOf = folder => [...(folder.ancestors ?? [])].reverse().concat(folder).map(entry => entry.name).join('/');
  const packs = {};
  for (const [pack, paths] of Object.entries(PACKS)) {
    const folders = [];
    for (const path of paths) {
      const root = game.folders.find(folder => folder.type === 'Item' && pathOf(folder) === path);
      if (!root) throw new Error(`Folder missing: ${path}`);
      // The groups above it (without the top folder) come along so it keeps its place; their other content stays out.
      folders.push(...root.ancestors.slice(0, -1).filter(folder => !folders.includes(folder)), root, ...root.getSubfolders(true));
    }
    const ids = new Set(folders.map(folder => folder.id));
    packs[pack] = {
      folders: folders.map(folder => ({ ...folder.toObject(), folder: ids.has(folder.folder?.id) ? folder.folder.id : null })),
      items: game.items.filter(item => ids.has(item.folder?.id)).map(item => item.toObject()),
    };
  }
  const stats = { coreVersion: game.version, systemId: game.system.id, systemVersion: game.system.version };
  const response = await fetch('http://127.0.0.1:8765', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stats, packs }),
  });
  return `${response.status} ${await response.text()}`;
})();
