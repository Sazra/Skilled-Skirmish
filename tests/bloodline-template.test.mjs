import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// In bloodline.hbs "index" is a block parameter: "../index" is empty there, and a field named
// "system.abilities..x" overwrites the ability list when the sheet is saved (v1.70.16).
test('bloodline sheet: every ability field carries its ability index', () => {
  const template = readFileSync(new URL('../templates/item/parts/bloodline.hbs', import.meta.url), 'utf8');
  assert.doesNotMatch(template, /system\.abilities\.\{\{\.\.\//);
  assert.doesNotMatch(template, /data-parent-index="\{\{\.\.\//);
});
