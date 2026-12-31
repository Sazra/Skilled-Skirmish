# Compendiums of the system

The items the system ships with live as one JSON file each under `packs-src/`. The release workflow
turns them into the compendiums (`packs/`, not in git) and puts them into `system.zip`.

The world on the server stays the place where content is written. Do not edit the compendiums in
Foundry: an update of the system replaces them.

## Take over the current state of the world

1. On this computer: `node tools/receive-packs.mjs https://<your Foundry server>`
2. On the Foundry page as GM: run `tools/export-packs.js` (console or script macro).
3. `node --test tests/*.test.mjs`, look at the diff, commit and release.

A further group (techniques, classes, ...) is one more entry in `PACKS` in `export-packs.js` plus one
pack in `system.json` (`packs` and `packFolders`).

## Build locally

`node tools/build-packs.mjs` needs `classic-level`; without installing it, set `CLASSIC_LEVEL` to
`<Foundry>/resources/app/node_modules/classic-level`.
