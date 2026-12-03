/**
 * Helpers for abilities that use a custom resource (data/resourceUse.mjs): find the actor's resource by
 * abbreviation or name, change its value, and the prompts of the "Ressource einsetzen" abilities.
 */

/**
 * The actor's custom resource with this abbreviation or name.
 * @param {Actor} actor
 * @param {string} key
 * @return {{index: number, name: string, value: number, max: number}|null}
 */
export function findResource(actor, key) {
  const wanted = String(key ?? '').trim().toLowerCase();
  if (!wanted) return null;
  const list = actor?.system?.customResources ?? [];
  const index = list.findIndex(entry => [entry.abbreviation, entry.name].some(text => String(text ?? '').trim().toLowerCase() === wanted));
  if (index < 0) return null;
  const entry = list[index];
  return { index, name: entry.abbreviation || entry.name, value: entry.value ?? 0, max: entry.max ?? 0 };
}

/**
 * Add to (or take from) the value of a custom resource, kept between 0 and its maximum.
 * @param {Actor} actor
 * @param {string} key
 * @param {number} delta
 * @return {Promise<{name: string, from: number, to: number}|null>}   null if the actor has no such resource.
 */
export async function changeResource(actor, key, delta) {
  const found = findResource(actor, key);
  if (!found) return null;
  const resources = foundry.utils.deepClone(actor._source.system.customResources ?? []);
  const entry = resources[found.index];
  if (!entry) return null;
  const from = entry.value ?? 0;
  const to = Math.max(0, found.max > 0 ? Math.min(found.max, from + delta) : from + delta);
  if (to !== from) {
    entry.value = to;
    await actor.update({ 'system.customResources': resources });
  }
  return { name: found.name, from, to };
}

/**
 * The cures of an ability: every line "Name=Cost".
 * @param {string} text
 * @return {Array<{label: string, cost: number}>}
 */
export function parseCures(text) {
  return String(text ?? '').split('\n').map(line => {
    const match = line.trim().match(/^(.+?)\s*[=:]\s*(\d+)$/);
    return match ? { label: match[1].trim(), cost: Number(match[2]) } : null;
  }).filter(Boolean);
}

/**
 * Ask what a "heal" ability does: heal Life (and how much) or one of its cures.
 * @param {string} name   The ability's name.
 * @param {{resource: string, value: number, cures: Array<{label: string, cost: number}>}} options
 * @return {Promise<{kind: "heal"|"cure", cost: number, label?: string}|null>}   null if closed.
 */
export async function promptResourceHeal(name, { resource, value, cures }) {
  const L = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
  const affordable = cures.filter(cure => cure.cost <= value);
  const effect = affordable.length
    ? `<div class="form-group"><label>${L('SKSK.ResourceUse.Effect')}</label><select name="useEffect">
        <option value="heal">${L('SKSK.ResourceUse.HealLife')}</option>
        ${affordable.map((cure, index) => `<option value="${index}">${foundry.utils.escapeHTML(cure.label)} (${cure.cost} ${foundry.utils.escapeHTML(resource)})</option>`).join('')}
      </select></div>`
    : '';
  const content = `<p>${L('SKSK.ResourceUse.PromptHeal', { resource: foundry.utils.escapeHTML(resource), value })}</p>${effect}
    <div class="form-group"><label>${L('SKSK.ResourceUse.Amount')}</label>
    <input type="number" name="useAmount" value="${value}" min="1" max="${value}" step="1" autofocus /></div>`;
  return foundry.applications.api.DialogV2.wait({
    window: { title: foundry.utils.escapeHTML(name) },
    content,
    buttons: [{
      action: 'ok', label: L('SKSK.ResourceUse.Confirm'), default: true,
      callback: (event, button) => {
        const choice = button.form.elements.useEffect?.value ?? 'heal';
        if (choice !== 'heal') {
          const cure = affordable[Number(choice)];
          return cure ? { kind: 'cure', cost: cure.cost, label: cure.label } : null;
        }
        return { kind: 'heal', cost: Math.max(0, Math.min(value, Math.floor(Number(button.form.elements.useAmount.value)) || 0)) };
      },
    }],
    rejectClose: false,
  });
}

/**
 * Ask how much Mana to turn into the resource.
 * @param {string} name   The ability's name.
 * @param {{resource: string, max: number}} options
 * @return {Promise<number|null>}   null if closed.
 */
export async function promptManaToResource(name, { resource, max }) {
  const L = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
  const content = `<p>${L('SKSK.ResourceUse.PromptMana', { resource: foundry.utils.escapeHTML(resource), max })}</p>
    <div class="form-group"><label>${L('SKSK.ManaBoost.Mana')}</label>
    <input type="number" name="useMana" value="${max}" min="1" max="${max}" step="1" autofocus /></div>`;
  return foundry.applications.api.DialogV2.wait({
    window: { title: foundry.utils.escapeHTML(name) },
    content,
    buttons: [{
      action: 'ok', label: L('SKSK.ResourceUse.Confirm'), default: true,
      callback: (event, button) => Math.max(0, Math.min(max, Math.floor(Number(button.form.elements.useMana.value)) || 0)),
    }],
    rejectClose: false,
  });
}
