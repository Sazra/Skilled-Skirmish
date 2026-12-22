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
  // The prepared value: a decayed resource (decayMinutes) already reads 0.
  const from = found.value ?? entry.value ?? 0;
  const to = Math.max(0, found.max > 0 ? Math.min(found.max, from + delta) : from + delta);
  if (to !== from) {
    entry.value = to;
    await actor.update({ 'system.customResources': resources });
  }
  const result = { name: found.name, from, to };
  // Held (Schicksal eines Helden): every heroic point spent gives an Inspiration die back.
  const perPoint = Number(actor.system.inspirationPerHeroPoint) || 0;
  if (perPoint > 0 && to < from && String(found.name).toUpperCase() === 'HP') {
    const charges = actor.system.inspirationCharges;
    const gained = Math.max(0, Math.min(charges.max - charges.value, (from - to) * perPoint));
    if (gained > 0) await actor.update({ 'system.inspirationCharges.value': charges.value + gained });
    result.inspiration = gained;
  }
  return result;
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
 * A rate formula (decimals allowed, "L" = the level) - blank means 1, an invalid formula 0.
 * @param {string} formula
 * @param {Actor} actor
 * @return {number}
 */
export function evaluateRate(formula, actor) {
  const text = String(formula ?? '').trim();
  if (!text) return 1;
  try {
    const total = new Roll(text.replace(/\bL\b/g, '@lvl'), actor.getRollData()).evaluateSync({ strict: false }).total;
    return Number.isFinite(total) ? Math.max(0, total) : 0;
  } catch (error) {
    return 0;
  }
}

/**
 * Whether a rate formula rolls dice ("1d4", "1d(4+2*L)").
 * @param {string} formula
 * @return {boolean}
 */
export function rateHasDice(formula) {
  return /(?<![A-Za-z@.])\d*d[\d(]/i.test(String(formula ?? ''));
}

/**
 * A dice rate with its data filled in and the computed die sizes worked out ("1d(4 + 2 * min(1, floor(@lvl / 12)))"
 * becomes "1d6" at level 12), so the roll shows plain dice.
 * @param {string} formula
 * @param {Actor} actor
 * @return {string}
 */
export function simplifyRate(formula, actor) {
  let text = String(formula ?? '').replace(/\bL\b/g, '@lvl');
  try {
    text = Roll.replaceFormulaData(text, actor.getRollData(), { missing: '0' });
    let result = '';
    for (let i = 0; i < text.length; i++) {
      if (text[i] === 'd' && text[i + 1] === '(' && /[\d)]/.test(text[i - 1] ?? '')) {
        let depth = 0;
        let end = i + 1;
        for (; end < text.length; end++) {
          if (text[end] === '(') depth++;
          else if (text[end] === ')' && --depth === 0) break;
        }
        const faces = Math.max(1, Math.floor(Roll.safeEval(text.slice(i + 2, end))));
        result += `d${faces}`;
        i = end;
      } else result += text[i];
    }
    return result;
  } catch (error) {
    return text;
  }
}

/**
 * Roll a dice rate once per point.
 * @param {string} formula   The rate per point ("1d4").
 * @param {number} points
 * @param {Actor} actor
 * @return {Promise<{total: number, roll: Roll}>}
 */
export async function rollRate(formula, points, actor) {
  const text = simplifyRate(formula, actor);
  const sum = Array.from({ length: Math.max(1, points) }, () => `(${text})`).join(' + ');
  const roll = await new Roll(sum, actor.getRollData()).evaluate();
  return { total: Math.max(0, Math.floor(roll.total)), roll };
}

/**
 * Ask how many points of the resource to spend (and, for damage of a Patron element, which element),
 * or which of the cures to buy.
 * @param {string} name   The ability's name.
 * @param {object} options
 * @param {string} options.resource   The resource's name.
 * @param {number} options.value   The points the user has.
 * @param {number|string} options.rate   The effect per point (a dice formula as text).
 * @param {"heal"|"damage"|"barrier"|"mana"} options.effect
 * @param {Array<{label: string, cost: number}>} [options.cures]
 * @param {string[]} [options.elements]   Damage types to choose from (more than one: a select).
 * @return {Promise<{kind: "spend"|"cure", cost: number, label?: string, element: string|null}|null>}   null if closed.
 */
export async function promptResourceSpend(name, { resource, value, rate, effect, cures = [], elements = [], cureOnly = false }) {
  const L = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
  const safeResource = foundry.utils.escapeHTML(resource);
  const affordable = cures.filter(cure => cure.cost <= value);
  const effectLabel = L(`SKSK.ResourceUse.EffectNoun.${effect}`);
  const effectSelect = affordable.length
    ? `<div class="form-group"><label>${L('SKSK.ResourceUse.Effect')}</label><select name="useEffect">
        ${cureOnly ? '' : `<option value="spend">${effectLabel}</option>`}
        ${affordable.map((cure, index) => `<option value="${index}">${foundry.utils.escapeHTML(cure.label)} (${cure.cost} ${safeResource})</option>`).join('')}
      </select></div>`
    : '';
  const elementSelect = elements.length > 1
    ? `<div class="form-group"><label>${L('SKSK.ManaBoost.DamageType')}</label>
      <select name="useElement">${elements.map(key => `<option value="${key}">${foundry.utils.escapeHTML(game.i18n.localize(CONFIG.SKSK.damageTypes[key]))}</option>`).join('')}</select></div>`
    : '';
  const content = cureOnly
    ? `<p>${L('SKSK.ResourceUse.PromptCure', { resource: safeResource, value })}</p>${effectSelect}`
    : `<p>${L('SKSK.ResourceUse.PromptSpend', { resource: safeResource, value, rate: typeof rate === 'number' ? Math.round(rate * 100) / 100 : rate, effect: effectLabel })}</p>${effectSelect}
    <div class="form-group"><label>${L('SKSK.ResourceUse.Amount')}</label>
    <input type="number" name="useAmount" value="${value}" min="1" max="${value}" step="1" autofocus /></div>${elementSelect}`;
  return foundry.applications.api.DialogV2.wait({
    window: { title: foundry.utils.escapeHTML(name) },
    content,
    buttons: [{
      action: 'ok', label: L('SKSK.ResourceUse.Confirm'), default: true,
      callback: (event, button) => {
        const form = button.form.elements;
        const element = form.useElement?.value ?? elements[0] ?? null;
        const choice = form.useEffect?.value ?? 'spend';
        if (cureOnly && choice === 'spend') return null;
        if (choice !== 'spend') {
          const cure = affordable[Number(choice)];
          return cure ? { kind: 'cure', cost: cure.cost, label: cure.label, element } : null;
        }
        return { kind: 'spend', cost: Math.max(0, Math.min(value, Math.floor(Number(form.useAmount.value)) || 0)), element };
      },
    }],
    rejectClose: false,
  });
}

/**
 * Ask how much Mana to turn into the resource.
 * @param {string} name   The ability's name.
 * @param {{resource: string, max: number, rate: number}} options
 * @return {Promise<number|null>}   null if closed.
 */
export async function promptManaToResource(name, { resource, max, rate }) {
  const L = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
  const content = `<p>${L('SKSK.ResourceUse.PromptMana', { resource: foundry.utils.escapeHTML(resource), max, rate: Math.round(rate * 100) / 100 })}</p>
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

/**
 * Ask which spell to cast without Mana (kind "freeSpell"): the spells whose level the resource covers.
 * @param {string} name   The ability's name.
 * @param {{resource: string, value: number, spells: Array<{id: string, name: string, level: number}>}} data
 * @return {Promise<string|null>}   The id of the chosen spell.
 */
export async function promptFreeSpell(name, { resource, value, spells }) {
  const L = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
  const options = spells
    .map(spell => `<option value="${spell.id}">${foundry.utils.escapeHTML(spell.name)} (${L('SKSK.ResourceUse.FreeSpellLevel', { level: spell.level })})</option>`)
    .join('');
  const content = `<p>${L('SKSK.ResourceUse.PromptFreeSpell', { resource: foundry.utils.escapeHTML(resource), value })}</p>
    <div class="form-group"><label>${L('SKSK.ResourceUse.FreeSpell')}</label>
    <select name="spellId">${options}</select></div>`;
  return foundry.applications.api.DialogV2.wait({
    window: { title: foundry.utils.escapeHTML(name) },
    content,
    buttons: [{
      action: 'ok', label: L('SKSK.ResourceUse.Confirm'), default: true,
      callback: (event, button) => button.form.elements.spellId.value || null,
    }],
    rejectClose: false,
  });
}
