/**
 * What the earth spells need beyond the generic spell data: constructs on the map and Manaresonanz, the traps, the
 * resonance columns, the Steinsäulensiegel, Investitur der Erde and the calculator of Erbauen. The numbers come from the
 * spell (data/spell.mjs#rules); the pure rules are in earthRules.mjs. A construct is a Region of its own with
 * flags.sksk.area.construct, so it runs out like any other area of a spell.
 */
import { CONSTRUCT_KINDS, isDestroyed, resonanceBonus, energyCount, assignHeld, trapAffects, pathPoints, hexagon, buildCost } from './earthRules.mjs';
import { outcomeShare, metresPerUnit } from './ongoingRules.mjs';
import { cappedMana, gainedMana } from './deathRules.mjs';
import { rollRepeatSave, concludeEndSave, endOngoing } from './ongoing.mjs';
import { pickArea } from './spellArea.mjs';
import { centreOf, tokenOf } from './temperature.mjs';
import { applyResolvedDamageEntries } from './damageApplication.mjs';
import { setStatusStacks, registerRestrainedHook } from './statusEffects.mjs';
import { applyWounds } from './wounds.mjs';
import { getActorSkillLevel } from './skills.mjs';
import { computeSpellAttackBonus } from './attackRolls.mjs';
import { computeDamageBonus, computeSavingThrowValue, getSpellDurationMultiplier, getSpellSchool } from './spells.mjs';
import { evaluateResourceFormula } from './resourceDefinitions.mjs';
import { doubleDice } from './natureRules.mjs';
import { requestGmAction, registerGmRelayAction } from './gmRelay.mjs';

const L = (key, data) => (data ? game.i18n.format(`SKSK.Earth.${key}`, data) : game.i18n.localize(`SKSK.Earth.${key}`));
const escape = text => foundry.utils.escapeHTML(String(text ?? ''));
const line = html => `<div class="sksk-roll-line">${html}</div>`;
const card = html => `<div class="sksk-chat-card sksk-action-card">${html}</div>`;
const encode = data => encodeURIComponent(JSON.stringify(data));
const decode = element => JSON.parse(decodeURIComponent(element.dataset.earth));
const button = (action, data, label) => `<button type="button" class="sksk-roll-hit-eval" data-action="${action}" data-earth="${encode(data)}">${label}</button>`;

/** The colour of constructs on the map. */
const COLOR = '#8b5a2b';

async function post(actor, html, extra = {}) {
  await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }), content: card(html), ...extra });
}

const pixelsPerMetre = scene => scene.grid.size / (scene.grid.distance * metresPerUnit(scene.grid.units));
const constructOf = region => region.getFlag('sksk', 'area')?.construct ?? null;
const constructRegions = scene => scene.regions.filter(constructOf);
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** The middle of a construct's shape. */
const regionCentre = region => ({ x: region.shapes[0].x, y: region.shapes[0].y });

/**
 * The constructs of a scene as points (in metres): a seal counts with each of its columns.
 * @return {object[]}
 */
function constructList(scene) {
  const scale = pixelsPerMetre(scene);
  const list = [];
  for (const region of constructRegions(scene)) {
    const construct = constructOf(region);
    const points = construct.points?.length ? construct.points : [regionCentre(region)];
    points.forEach((point, i) => list.push({ ...construct, id: i ? `${region.id}-${i}` : region.id, region, x: point.x / scale, y: point.y / scale }));
  }
  return list;
}

/* -------------------------------------------- */
/*  The card                                    */
/* -------------------------------------------- */

/** A formula of the caster with its scaling, the values filled in. */
function frozenFormula(formula, damage, item) {
  const actor = item.actor;
  const bonus = item.system.rules?.resonanceScaling !== false && damage ? computeDamageBonus(damage, actor, item.system) : 0;
  return Roll.replaceFormulaData(bonus ? `${formula} + ${bonus}` : formula, actor.getRollData(), { missing: '0' });
}

/** A damage formula of the spell itself with the caster's scaling (the traps). */
function damageFormula(damage, item, stream = null) {
  const actor = item.actor;
  const bonus = computeDamageBonus(damage, actor, item.system);
  // Natürlicher Strom doubles the dice this cast fixes.
  const dice = stream === null ? damage.formula : doubleDice(damage.formula, stream);
  return Roll.replaceFormulaData(bonus ? `${dice} + ${bonus}` : dice, actor.getRollData(), { missing: '0' });
}

/**
 * The buttons of an earth spell on its card.
 * @param {Item} item
 * @param {{overcharge?: number, radius?: number}} cast   radius: the reach of Manaresonanz with this cast.
 * @return {Promise<string>}
 */
export async function renderEarthButtons(item, { overcharge = 0, radius = 0, stream = null } = {}) {
  const rules = item.system.rules ?? {};
  const actor = item.actor;
  if (!actor) return '';
  const parts = [];
  if (rules.construct && rules.construct !== 'storm') {
    // Dornenpeitsche: one more vine per Überladung.
    const data = { itemUuid: item.uuid, overcharge, count: 1 + (rules.constructPerOvercharge ?? 0) * overcharge, ...(stream === null ? {} : { stream }) };
    if (rules.mineCount) {
      const formula = Roll.replaceFormulaData(rules.mineCount, actor.getRollData(), { missing: '0' });
      const roll = await new Roll(formula).evaluate();
      data.count = Math.max(1, roll.total);
      parts.push(line(L('Mines', { count: data.count })), await roll.render());
    }
    parts.push(button('placeConstruct', data, L(CONSTRUCT_KINDS[rules.construct]?.trap ? 'PlaceTrap' : 'PlaceConstruct')));
  }
  if (rules.resonator) {
    parts.push(button('manaResonance', { itemUuid: item.uuid, overcharge, radius }, L('Resonate', { radius })));
  }
  if (rules.buildCalculator) {
    const build = item.getFlag?.('sksk', 'build');
    if (build) parts.push(line(L(build.ritual ? 'BuildRitual' : 'Build', { ...build, material: L(`Material.${build.material}`) })));
  }
  return parts.join('');
}

/** Erbauen: volume and material decide the Mana (and the AP, or the minutes of the ritual). */
export async function promptBuild(item, ritual = false) {
  const picked = await foundry.applications.api.DialogV2.prompt({
    window: { title: escape(item.name) },
    content: `<div class="form-group"><label>${L('Volume')}</label><input type="number" name="volume" value="1" min="1" autofocus /></div>
      <div class="form-group"><label>${L('MaterialLabel')}</label><select name="material"><option value="earth">${L('Material.earth')}</option><option value="stone">${L('Material.stone')}</option></select></div>
      <div class="form-group"><label>${L('Ritual')}</label><input type="checkbox" name="ritual" ${ritual ? 'checked' : ''} /></div>`,
    ok: { callback: (event, ok) => ({ volume: Number(ok.form.elements.volume.value), material: ok.form.elements.material.value, ritual: ok.form.elements.ritual.checked }) },
    rejectClose: false,
  });
  if (!picked) return null;
  return { ...buildCost(picked.volume, picked.material, picked.ritual), material: picked.material, ritual: picked.ritual };
}

/* -------------------------------------------- */
/*  Placing a construct                         */
/* -------------------------------------------- */

/** What a construct carries with it, worked out for its creator at the moment it is placed. */
function constructData(item, overcharge, stream = null) {
  const actor = item.actor;
  const system = item.system;
  const rules = system.rules ?? {};
  const [first, second] = system.damages ?? [];
  const rounds = String(rules.constructRounds ?? '').trim();
  const factor = (system.metaDurationMultiplier ?? 1) * getSpellDurationMultiplier(actor, getSpellSchool(system));
  const value = formula => (formula ? Math.max(0, Math.floor(evaluateResourceFormula(formula, actor))) : 0);
  const data = {
    kind: rules.construct, itemUuid: item.uuid, casterUuid: actor.uuid, name: item.name, img: item.img, overcharge,
    damageType: first?.damageType ?? 'earth',
    rounds: rounds ? Math.max(1, Math.floor(evaluateResourceFormula(rounds, actor) * factor + 1e-9)) : null,
    resonance: rules.resonanceFormula ? frozenFormula(rules.resonanceFormula, first, item) : '',
    held: rules.resonanceHeld ? frozenFormula(rules.resonanceHeld, first, item) : '',
    radius: rules.resonanceRadius ?? 0,
  };
  const kind = CONSTRUCT_KINDS[rules.construct] ?? {};
  if (kind.trap && first) {
    const save = system.savingThrows?.[0];
    data.trap = {
      formula: damageFormula(first, item, stream), type: first.damageType, onSave: first.onSave ?? 'none', saved: first.trigger === 'save',
      ...(second ? { splash: { formula: damageFormula(second, item, stream), type: second.damageType, onSave: second.onSave ?? 'none', saved: second.trigger === 'save' } } : {}),
      radius: rules.trapRadius ?? 0,
      wound: (system.statusEffects ?? []).some(status => status.trigger === 'save' && status.statusId === 'wound'),
      ...(save ? { save: { label: save.label || item.name, testAttributes: save.testAttributes, testSkills: save.testSkills, dc: computeSavingThrowValue(save, actor, overcharge, 0, system), contestBonus: null } } : {}),
    };
  }
  if (kind.column || kind.implode || kind.vine) {
    data.ac = value(rules.columnAc);
    data.life = value(rules.columnLife);
  }
  if (kind.vine) {
    const attack = (system.damages ?? []).find(damage => damage.trigger === 'action');
    data.range = rules.columnRange ?? 0;
    data.hit = computeSpellAttackBonus(system, actor) + getActorSkillLevel(actor, 'magicControl');
    data.formula = attack ? damageFormula(attack, item, stream) : '';
  }
  if (kind.column) {
    data.range = (rules.columnRange ?? 0) + (rules.columnRangeGrowth ?? 0) * overcharge;
    data.mana = rules.columnMana ?? 0;
    data.pulse = rules.pulseFormula ?? '';
    data.pulseRadius = rules.pulseRadius ?? 0;
  }
  if (kind.implode) data.sealRadius = rules.sealRadius || 6;
  return data;
}

/** The targeted creature's spot, or a spot picked on the map. */
export async function pickSpot(name, size, casterUuid, useTarget) {
  const target = useTarget ? [...game.user.targets][0] : null;
  if (target) return { x: target.center.x, y: target.center.y };
  const picked = await pickArea(name, 'square', size, null, casterUuid);
  if (!picked) return null;
  const [shape] = picked.region.toObject().shapes;
  return { x: shape.x, y: shape.y };
}

/** The grid field a point lies in and its middle; without a grid, squares of the grid size count as fields. */
function fieldOf(scene, point) {
  const { grid } = scene;
  const offset = grid.isGridless ? { i: Math.floor(point.y / grid.size), j: Math.floor(point.x / grid.size) } : grid.getOffset(point);
  const centre = grid.isGridless ? { x: (offset.j + 0.5) * grid.size, y: (offset.i + 0.5) * grid.size } : grid.getCenterPoint(offset);
  return { key: `${offset.i},${offset.j}`, centre };
}

/** The fields of a scene a mine already lies on (anyone's). */
const minedFields = scene => new Set(constructRegions(scene)
  .filter(region => CONSTRUCT_KINDS[constructOf(region).kind]?.onePerField)
  .map(region => fieldOf(scene, regionCentre(region)).key));

/** Handle the card's button: one construct, or all traps of the cast one after the other. */
export async function placeConstructFromChat(element) {
  const { itemUuid, overcharge, count, stream = null } = decode(element);
  const item = await fromUuid(itemUuid);
  if (!item?.actor || !canvas.scene) return ui.notifications.warn(game.i18n.localize('SKSK.Spell.Roll.ItemNotFound'));
  if (!item.actor.isOwner) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
  const construct = constructData(item, overcharge, stream);
  const kind = CONSTRUCT_KINDS[construct.kind] ?? {};
  if (kind.trap) {
    // Who sets the trap off.
    const filter = await foundry.applications.api.DialogV2.prompt({
      window: { title: escape(item.name) },
      content: `<div class="form-group"><label>${L('Filter')}</label><select name="filter">
        <option value="enemies">${L('FilterEnemies')}</option><option value="notAllies">${L('FilterNotAllies')}</option><option value="all">${L('FilterAll')}</option></select></div>`,
      ok: { callback: (event, ok) => ok.form.elements.filter.value },
      rejectClose: false,
    });
    if (!filter) return;
    construct.filter = filter;
  }
  const size = kind.column || kind.implode ? 2 : 1;
  // The fields taken by this cast: a player's mines may not have arrived from the GM yet.
  const taken = new Set();
  for (let i = 0; i < (count ?? 1); i++) {
    let spot = await pickSpot(item.name, size, item.actor.uuid, ['spike', 'spear', 'fist', 'seal'].includes(construct.kind));
    if (!spot) return;
    if (kind.onePerField) {
      const field = fieldOf(canvas.scene, spot);
      // An occupied field costs no mine: pick again.
      if (taken.has(field.key) || minedFields(canvas.scene).has(field.key)) {
        ui.notifications.warn(L('FieldTaken'));
        i--;
        continue;
      }
      taken.add(field.key);
      spot = field.centre;
    }
    const request = { sceneId: canvas.scene.id, centre: spot, size, construct };
    if (game.user.isGM) await createConstruct(request);
    else if (!requestGmAction('createConstruct', request)) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
  }
}

async function createConstruct({ sceneId, centre, size, construct }) {
  const scene = game.scenes.get(sceneId);
  if (!scene) return;
  const kind = CONSTRUCT_KINDS[construct.kind] ?? {};
  const caster = await fromUuid(construct.casterUuid);
  const scale = pixelsPerMetre(scene);
  // One resonance column per creature: the new one takes the place of the old.
  if (kind.column) {
    for (const other of game.scenes) {
      const old = constructRegions(other).filter(region => CONSTRUCT_KINDS[constructOf(region).kind]?.column && constructOf(region).casterUuid === construct.casterUuid).map(region => region.id);
      if (old.length) await other.deleteEmbeddedDocuments('Region', old);
    }
  }
  const seal = kind.implode ? hexagon(centre, construct.sealRadius * scale) : null;
  const data = seal ? { ...construct, points: seal.points } : construct;
  const shape = seal
    ? { type: 'circle', x: Math.round(centre.x), y: Math.round(centre.y), radius: Math.round(construct.sealRadius * scale) }
    : { type: 'rectangle', x: Math.round(centre.x), y: Math.round(centre.y), width: Math.round(size * scale), height: Math.round(size * scale), anchorX: 0.5, anchorY: 0.5, rotation: 0 };
  // A trap is seen by its creator and the GM only.
  const hidden = !!kind.trap;
  const owners = game.users.filter(user => !user.isGM && caster?.testUserPermission(user, 'OWNER'));
  const [region] = await scene.createEmbeddedDocuments('Region', [{
    name: construct.name, color: COLOR, shapes: [shape],
    visibility: hidden ? CONST.REGION_VISIBILITY.OBSERVER : CONST.REGION_VISIBILITY.ALWAYS,
    ...(hidden ? { ownership: { default: 0, ...Object.fromEntries(owners.map(user => [user.id, 2])) } } : {}),
    flags: { sksk: { area: {
      payloads: [], casterUuid: construct.casterUuid, remaining: construct.rounds, pendingSeconds: 0, hit: {}, mode: '', concentration: false,
      settings: null, group: foundry.utils.randomID(), selfAura: false, itemUuid: construct.itemUuid, follow: 0, drains: false, blast: null,
      construct: data,
    } } },
  }]);
  if (kind.column || kind.vine) await createColumns(scene, region, data, caster, [centre]);
  if (seal) {
    await createColumns(scene, region, data, caster, seal.points);
    await scene.createEmbeddedDocuments('Wall', seal.walls.map(c => ({
      c, move: CONST.WALL_MOVEMENT_TYPES.NORMAL, sight: CONST.WALL_SENSE_TYPES.NORMAL, light: CONST.WALL_SENSE_TYPES.NORMAL,
      sound: CONST.WALL_SENSE_TYPES.NORMAL, flags: { sksk: { constructRegion: region.id } },
    })));
  }
  await syncInvestiture(scene);
  await post(caster, line(L('Placed', { name: escape(construct.name), rounds: construct.rounds ?? '∞' })), hidden ? { whisper: [...owners.map(user => user.id), ...ChatMessage.getWhisperRecipients('GM').map(user => user.id)] } : {});
  // Dornenpeitsche: it lashes out as soon as it is there.
  if (kind.vine) await post(caster, await vineAttack(region));
}
registerGmRelayAction('createConstruct', createConstruct);

/** A column as a creature with Armor Class and Life; the columns of a seal share it. */
async function createColumns(scene, region, construct, caster, points) {
  const casterToken = scene.tokens.find(token => token.actor?.uuid === construct.casterUuid);
  // A column takes 2 m, a vine 1 m.
  const isVine = !!CONSTRUCT_KINDS[construct.kind]?.vine;
  const img = isVine ? 'icons/svg/oak.svg' : 'icons/svg/statue.svg';
  const units = (isVine ? 1 : 2) / (scene.grid.distance * metresPerUnit(scene.grid.units));
  const width = Math.max(0.5, Math.round(units * 2) / 2);
  const actor = await Actor.create({
    name: construct.name, type: 'npc', img, ownership: foundry.utils.deepClone(caster?.ownership ?? { default: 0 }),
    prototypeToken: { actorLink: true, width, height: width, disposition: casterToken?.disposition ?? 1, texture: { src: img } },
    flags: { sksk: { column: { casterUuid: construct.casterUuid, regionId: region.id, sceneId: scene.id } } },
  });
  const changes = (isVine ? [] : ['life', 'earth', 'death', 'electricity'])
    .map(element => ({ key: `system.skillLevelBonus.${element}Immunity`, type: 'add', value: '1', phase: 'initial', priority: 20 }));
  // Stone columns are inorganic (Zerspringen).
  if (!isVine) changes.push({ key: 'system.inorganic', type: 'add', value: '1', phase: 'initial', priority: 20 });
  changes.push({ key: 'system.life.bonus', type: 'add', value: String(construct.life - actor.system.life.max), phase: 'initial', priority: 20 });
  await actor.createEmbeddedDocuments('ActiveEffect', [{ name: construct.name, img: construct.img, system: { changes } }]);
  await actor.update({
    'system.baseArmorClass': Math.max(0, (actor.system.baseArmorClass ?? 10) + construct.ac - (actor.system.armorClass ?? 10)),
    'system.life.value': actor.system.life.max,
    // The vine resists magic as well as blows.
    ...(isVine ? { 'system.customMagicResistanceBonus': (actor.system.customMagicResistanceBonus ?? 0) + construct.ac - (actor.system.magicResistance ?? 0) } : {}),
  });
  const offset = width * scene.grid.size / 2;
  const tokens = [];
  for (const point of points) {
    const document = await actor.getTokenDocument({ x: Math.round(point.x - offset), y: Math.round(point.y - offset), flags: { sksk: { constructRegion: region.id } } });
    tokens.push(document.toObject());
  }
  await scene.createEmbeddedDocuments('Token', tokens);
}

/* -------------------------------------------- */
/*  When a construct goes                       */
/* -------------------------------------------- */

/** The creatures a spell holds: restrained with the construct's spell as its source. */
function heldCreatures(scene) {
  const scale = pixelsPerMetre(scene);
  const held = [];
  for (const token of scene.tokens) {
    const source = token.actor?.effects.find(effect => effect.statuses.has('restrained'))?.getFlag('sksk', 'source');
    if (!source?.itemUuid) continue;
    const centre = centreOf(token);
    held.push({ actorUuid: token.actor.uuid, itemUuid: source.itemUuid, x: centre.x / scale, y: centre.y / scale, token });
  }
  return held;
}

/** Whoever this construct held is free. */
async function releaseHeld(region) {
  const scene = region.parent;
  const construct = constructOf(region);
  const scale = pixelsPerMetre(scene);
  const centre = regionCentre(region);
  const others = constructList(scene).filter(other => other.region.id !== region.id);
  const list = [...others, { ...construct, id: region.id, x: centre.x / scale, y: centre.y / scale }];
  for (const uuid of assignHeld(heldCreatures(scene), list).get(region.id) ?? []) {
    const actor = await fromUuid(uuid);
    if (!actor) continue;
    await setStatusStacks(actor, 'restrained', 0);
    await post(actor, line(L('Freed', { name: escape(actor.name), construct: escape(construct.name) })));
  }
}

async function removeConstructThings(region) {
  const scene = region.parent;
  const tokens = scene.tokens.filter(token => token.getFlag('sksk', 'constructRegion') === region.id);
  const actorIds = [...new Set(tokens.map(token => token.actorId))].filter(id => game.actors.get(id)?.getFlag('sksk', 'column')?.regionId === region.id);
  if (tokens.length) await scene.deleteEmbeddedDocuments('Token', tokens.map(token => token.id));
  if (actorIds.length) await Actor.deleteDocuments(actorIds);
  const walls = scene.walls.filter(wall => wall.getFlag('sksk', 'constructRegion') === region.id).map(wall => wall.id);
  if (walls.length) await scene.deleteEmbeddedDocuments('Wall', walls);
  await releaseHeld(region);
  await syncInvestiture(scene);
}

/** A successful escape ends the construct that held (Steinerne Faust); a failed one may hurt. */
async function onRestrainedCheck(actor, success, source) {
  if (!success && source?.failFormula) {
    const roll = await new Roll(source.failFormula).evaluate();
    const { lines } = await applyResolvedDamageEntries(actor, null, [{ damageType: source.failType || 'earth', amount: roll.total, school: 'earth' }], null, null, 0, { noSpecials: true, attackKind: 'spell' });
    await post(actor, `${line(L('EscapeHurt', { name: escape(actor.name) }))}${await roll.render()}${lines.filter(Boolean).join('')}`);
  }
  if (success && source?.endsConstruct) {
    if (game.user.isGM) await endHoldingConstruct({ actorUuid: actor.uuid, itemUuid: source.itemUuid });
    else requestGmAction('endHoldingConstruct', { actorUuid: actor.uuid, itemUuid: source.itemUuid });
  }
}

async function endHoldingConstruct({ actorUuid, itemUuid }) {
  for (const scene of game.scenes) {
    const token = scene.tokens.find(token => token.actor?.uuid === actorUuid);
    if (!token) continue;
    const centre = centreOf(token);
    const own = constructRegions(scene).filter(region => constructOf(region).itemUuid === itemUuid);
    if (!own.length) continue;
    await own.reduce((best, region) => (distance(regionCentre(region), centre) < distance(regionCentre(best), centre) ? region : best)).delete();
    return;
  }
}
registerGmRelayAction('endHoldingConstruct', endHoldingConstruct);

/* -------------------------------------------- */
/*  Manaresonanz                                */
/* -------------------------------------------- */

/** Handle the card's button. */
export async function manaResonanceFromChat(element) {
  const { itemUuid, overcharge, radius } = decode(element);
  const item = await fromUuid(itemUuid);
  if (!item?.actor || !canvas.scene) return ui.notifications.warn(game.i18n.localize('SKSK.Spell.Roll.ItemNotFound'));
  if (!item.actor.isOwner) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
  const request = { sceneId: canvas.scene.id, itemUuid, overcharge, radius };
  if (game.user.isGM) return manaResonance(request);
  if (!requestGmAction('manaResonance', request)) ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
}

/** One roll of an explosion with the bonus of the pulse column. */
async function explosionRoll(formula, bonus) {
  return new Roll(bonus ? `${formula} + ${bonus}` : formula).evaluate();
}

/** Damage of an explosion on one creature. */
async function damage(actor, attacker, amount, damageType) {
  if (!(amount > 0)) return Object.assign([], { dealt: 0 });
  const { lines, damageDealt } = await applyResolvedDamageEntries(actor, attacker, [{ damageType, amount, school: 'earth' }], null, null, 0, { noSpecials: true, attackKind: 'spell' });
  // `dealt` tells whether the creature took anything at all (immunity, barrier).
  return Object.assign(lines.filter(Boolean), { dealt: damageDealt });
}

/** The save against a Wound. */
async function woundSave(actor, name, save) {
  const result = await rollRepeatSave(actor, { name, save });
  return { ...result, lines: result.success ? [] : [await applyWounds(actor, 1)] };
}

async function manaResonance({ sceneId, itemUuid, overcharge, radius }) {
  const scene = game.scenes.get(sceneId);
  const item = await fromUuid(itemUuid);
  const caster = item?.actor;
  const casterToken = scene?.tokens.find(token => token.actor?.uuid === caster?.uuid);
  if (!casterToken) return ui.notifications.warn(L('NoToken'));
  const scale = pixelsPerMetre(scene);
  const own = centreOf(casterToken);
  const centre = { x: own.x / scale, y: own.y / scale };
  const all = constructList(scene);
  const reached = all.filter(construct => distance(construct, centre) <= radius);
  const save = item.system.savingThrows?.[0];
  const woundData = save ? {
    label: save.label || item.name, testAttributes: save.testAttributes, testSkills: save.testSkills,
    dc: computeSavingThrowValue(save, caster, overcharge, 0, item.system), contestBonus: null,
  } : null;
  const bonus = resonanceBonus(reached);
  const destroyed = reached.filter(isDestroyed);
  const sections = [line(`<strong>${escape(item.name)}</strong> – ${L('Reached', { count: reached.length, radius })}`)];
  if (bonus) sections.push(line(L('PulseBonus', { bonus })));

  const held = heldCreatures(scene);
  const assigned = assignHeld(held, all);
  const columnActor = token => !!token.actor?.getFlag('sksk', 'column');
  const tokensWithin = (point, metres) => scene.tokens.filter(token => {
    if (!token.actor || columnActor(token)) return false;
    const at = centreOf(token);
    return distance({ x: at.x / scale, y: at.y / scale }, point) <= metres + 0.01;
  });
  const gone = new Set();
  for (const construct of reached) {
    if (gone.has(construct.region.id)) continue;
    const kind = CONSTRUCT_KINDS[construct.kind] ?? {};
    const creator = await fromUuid(construct.casterUuid);
    if (kind.column) {
      if (construct.mana > 0 && creator) {
        const amount = construct.mana * destroyed.length;
        if (amount > 0) {
          await creator.update({ 'system.mana.value': cappedMana(creator.system.mana, gainedMana(creator, amount)) });
          sections.push(line(L('ColumnMana', { name: escape(creator.name), amount })));
        }
      }
      continue;
    }
    gone.add(construct.region.id);
    sections.push(line(`<strong>${escape(construct.name)}</strong>`));
    if (kind.implode) {
      // The seal bursts inwards once: everyone inside takes what is left of its Life.
      const column = scene.tokens.find(token => token.getFlag('sksk', 'constructRegion') === construct.region.id)?.actor;
      const amount = (column?.system.life.value ?? 0) + bonus;
      const middle = regionCentre(construct.region);
      for (const token of tokensWithin({ x: middle.x / scale, y: middle.y / scale }, construct.sealRadius)) {
        const taken = await damage(token.actor, creator, amount, construct.damageType);
        sections.push(line(`${escape(token.name)}: ${amount}`), ...taken);
        if (woundData && taken.dealt > 0) {
          const result = await woundSave(token.actor, item.name, woundData);
          sections.push(result.html, ...result.lines);
        }
      }
      await construct.region.delete();
      continue;
    }
    const heldHere = new Set(assigned.get(construct.id) ?? []);
    const targets = new Map();
    if (!kind.heldOnly && construct.resonance && construct.radius > 0) {
      for (const token of tokensWithin(construct, construct.radius)) targets.set(token.actor.uuid, token);
    }
    for (const creature of held) if (heldHere.has(creature.actorUuid)) targets.set(creature.actorUuid, creature.token);
    if (kind.casterSafe) targets.delete(construct.casterUuid);
    const area = construct.resonance && targets.size ? await explosionRoll(construct.resonance, bonus) : null;
    const gripped = construct.held && heldHere.size ? await explosionRoll(construct.held, bonus) : null;
    if (area) sections.push(await area.render());
    if (gripped) sections.push(line(L('HeldDamage')), await gripped.render());
    for (const [uuid, token] of targets) {
      const amount = heldHere.has(uuid) && gripped ? gripped.total : area?.total ?? 0;
      if (!(amount > 0)) continue;
      const taken = await damage(token.actor, creator, amount, construct.damageType);
      sections.push(line(`${escape(token.name)}: ${amount}`), ...taken);
      if (woundData && taken.dealt > 0) {
        const result = await woundSave(token.actor, item.name, woundData);
        sections.push(result.html, ...result.lines);
      }
    }
    await construct.region.delete();
  }
  // Splittersturm bursts around the squares it occupies.
  for (const region of scene.regions.filter(region => region.getFlag('sksk', 'area')?.storm)) {
    const area = region.getFlag('sksk', 'area');
    const middle = { x: region.shapes[0].x / scale, y: region.shapes[0].y / scale };
    if (distance(middle, centre) > radius) continue;
    const creator = await fromUuid(area.casterUuid);
    const roll = await explosionRoll(area.storm.formula, bonus);
    sections.push(line(`<strong>${escape(area.storm.name)}</strong>`), await roll.render());
    for (const token of tokensWithin(middle, area.storm.radius)) {
      const taken = await damage(token.actor, creator, roll.total, area.storm.damageType);
      sections.push(line(`${escape(token.name)}: ${roll.total}`), ...taken);
      if (woundData && taken.dealt > 0) {
        const result = await woundSave(token.actor, item.name, woundData);
        sections.push(result.html, ...result.lines);
      }
    }
    await region.delete();
  }
  sections.push(...await resonateStone(scene, centre, radius, scale));
  await post(caster, sections.join(''));
}
registerGmRelayAction('manaResonance', manaResonance);

/** Fleisch zu Stein: the resonance counts as one failed save, once a round. */
async function resonateStone(scene, centre, radius, scale) {
  const sections = [];
  const round = game.combat?.started ? `${game.combat.id}-${game.combat.round}` : null;
  for (const token of scene.tokens) {
    if (!token.actor) continue;
    const at = centreOf(token);
    if (distance({ x: at.x / scale, y: at.y / scale }, centre) > radius) continue;
    for (const effect of token.actor.effects.filter(effect => effect.flags?.sksk?.ongoing?.tally)) {
      if (round && effect.getFlag('sksk', 'tallyRound') === round) continue;
      const data = foundry.utils.deepClone(effect.flags.sksk.ongoing);
      if (round) await effect.setFlag('sksk', 'tallyRound', round);
      const concluded = await concludeEndSave(token.actor, effect, data, false);
      sections.push(line(escape(token.name)), ...concluded.lines);
      if (concluded.ended) sections.push(...await endOngoing(token.actor, effect, data));
    }
  }
  return sections;
}

/* -------------------------------------------- */
/*  Traps                                       */
/* -------------------------------------------- */

const isFlying = token => (token._source.elevation ?? 0) > 0 || token.actor.statuses.has('fly') || token.actor.statuses.has('hover');

/** A creature moved: the traps it crossed go off. */
async function checkTraps(token, from) {
  const scene = token.parent;
  if (!token.actor || token.actor.getFlag('sksk', 'column') || isFlying(token)) return;
  const to = centreOf(token);
  const scale = pixelsPerMetre(scene);
  for (const region of constructRegions(scene).filter(region => constructOf(region).trap)) {
    const construct = constructOf(region);
    const point = at => region.testPoint({ x: at.x, y: at.y, elevation: to.elevation });
    // Who already stands on it has to leave it first.
    if (!scene.regions.has(region.id) || point(from) || !pathPoints(from, to, scale / 2).some(point)) continue;
    const casterToken = scene.tokens.find(other => other.actor?.uuid === construct.casterUuid);
    if (!trapAffects(construct.filter, casterToken?.disposition ?? 1, token.disposition)) continue;
    await springTrap(region, token);
  }
}

/** The trap goes off: its damage on who stepped on it, the splash on everyone around. */
async function springTrap(region, victim) {
  const scene = region.parent;
  const construct = constructOf(region);
  const trap = construct.trap;
  const creator = await fromUuid(construct.casterUuid);
  const scale = pixelsPerMetre(scene);
  const middle = regionCentre(region);
  const sections = [line(L('Sprung', { name: escape(construct.name), target: escape(victim.name) }))];
  const hit = async (token, part, wounds) => {
    const roll = await new Roll(part.formula).evaluate();
    let success = null;
    if (trap.save && (part.saved || wounds)) {
      const result = await rollRepeatSave(token.actor, { name: construct.name, save: trap.save });
      success = result.success;
      sections.push(result.html);
    }
    const share = part.saved ? outcomeShare(part.onSave, success) : 1;
    const amount = Math.ceil(roll.total * share);
    sections.push(line(`${escape(token.name)}: ${amount}`), await roll.render(), ...await damage(token.actor, creator, amount, part.type));
    if (wounds && success === false) sections.push(await applyWounds(token.actor, 1));
  };
  // With a splash the Wound is for those around; without one for the victim.
  await hit(victim, trap, trap.wound && !trap.splash);
  if (trap.splash) {
    for (const token of scene.tokens) {
      if (!token.actor || token.id === victim.id || token.actor.getFlag('sksk', 'column')) continue;
      const at = centreOf(token);
      if (distance(at, middle) > trap.radius * scale) continue;
      await hit(token, trap.splash, trap.wound);
    }
  }
  await region.delete();
  await post(victim.actor, sections.join(''));
}

/* -------------------------------------------- */
/*  Columns                                     */
/* -------------------------------------------- */

/**
 * A column at its creator's turn: the Mana of the energy column, the waves of the pulse column.
 * @return {Promise<string>}   The section of the turn card.
 */
export async function constructTurn(region, actor) {
  const construct = constructOf(region);
  if (CONSTRUCT_KINDS[construct?.kind]?.vine) return vineAttack(region);
  if (!construct || !CONSTRUCT_KINDS[construct.kind]?.column) return '';
  const scene = region.parent;
  const list = constructList(scene);
  const column = list.find(entry => entry.id === region.id);
  if (construct.kind === 'energy') {
    const amount = energyCount(column, list, construct.range);
    if (!amount) return '';
    await actor.update({ 'system.mana.value': cappedMana(actor.system.mana, gainedMana(actor, amount)) });
    return line(L('ColumnMana', { name: escape(actor.name), amount }));
  }
  if (construct.kind !== 'pulse' || !construct.pulse) return '';
  const scale = pixelsPerMetre(scene);
  const casterToken = scene.tokens.find(token => token.actor?.uuid === actor.uuid);
  const side = casterToken?.disposition ?? 1;
  const waves = list.filter(entry => entry.region.id !== region.id && distance(entry, column) <= construct.range);
  const hits = new Map();
  const rolls = [];
  for (const wave of waves) {
    const targets = scene.tokens.filter(token => {
      if (!token.actor || token.actor.getFlag('sksk', 'column') || side === 0 || token.disposition !== -side) return false;
      const at = centreOf(token);
      return distance({ x: at.x / scale, y: at.y / scale }, wave) <= construct.pulseRadius;
    });
    if (!targets.length) continue;
    const roll = await new Roll(construct.pulse).evaluate();
    rolls.push(await roll.render());
    for (const token of targets) hits.set(token, (hits.get(token) ?? 0) + roll.total);
  }
  if (!hits.size) return '';
  const lines = [line(`<strong>${escape(construct.name)}</strong> – ${L('Waves', { count: rolls.length })}`), ...rolls];
  for (const [token, amount] of hits) lines.push(line(`${escape(token.name)}: ${amount}`), ...await damage(token.actor, actor, amount, construct.damageType));
  return lines.join('');
}

/** Dornenpeitsche: the vine lashes at the nearest enemy in its reach - against the Armor Class, a miss deals half. */
async function vineAttack(region) {
  const construct = constructOf(region);
  const scene = region.parent;
  const caster = await fromUuid(construct.casterUuid);
  if (!caster || !construct.formula) return '';
  const scale = pixelsPerMetre(scene);
  const middle = regionCentre(region);
  const side = scene.tokens.find(token => token.actor?.uuid === construct.casterUuid)?.disposition ?? 1;
  const [target] = scene.tokens
    .filter(token => token.actor && !token.actor.getFlag('sksk', 'column') && side !== 0 && token.disposition === -side
      && (token.actor.system.life?.value ?? 0) > 0 && distance(centreOf(token), middle) <= construct.range * scale)
    .sort((a, b) => distance(centreOf(a), middle) - distance(centreOf(b), middle));
  if (!target) return line(`<strong>${escape(construct.name)}</strong> – ${game.i18n.localize('SKSK.Nature.VineIdle')}`);
  const attack = await new Roll(`1d20 + ${construct.hit}`).evaluate();
  const natural = attack.dice[0]?.total;
  const armorClass = target.actor.system.armorClass ?? 10;
  const hit = natural === 20 || (natural !== 1 && attack.total >= armorClass);
  const roll = await new Roll(construct.formula).evaluate();
  const amount = hit ? roll.total : Math.ceil(roll.total / 2);
  const { lines } = await applyResolvedDamageEntries(target.actor, caster, [{ damageType: construct.damageType, amount, school: 'nature' }], null, null, 0, { noSpecials: true, attackKind: 'spell' });
  const result = game.i18n.localize(hit ? 'SKSK.Nature.VineHit' : 'SKSK.Nature.VineMiss');
  return [
    line(`<strong>${escape(construct.name)}</strong> → ${escape(target.name)}: ${result} (${amount})`),
    await attack.render(), await roll.render(), ...lines.filter(Boolean),
  ].join('');
}

/* -------------------------------------------- */
/*  Investitur der Erde                         */
/* -------------------------------------------- */

export const earthInvestiture = actor => actor?.appliedEffects.find(effect => effect.flags?.sksk?.earthInvest) ?? null;

/** Whether a creature stands within reach of a column of this kind. */
function nearColumn(scene, token, kind) {
  const scale = pixelsPerMetre(scene);
  const at = centreOf(token);
  const point = { x: at.x / scale, y: at.y / scale };
  return constructList(scene).some(column => column.kind === kind && distance(column, point) <= column.range);
}

/** In the reach of an energy column the Steinschild of the Investitur counts double. */
export async function syncInvestiture(scene = canvas.scene) {
  if (!scene || game.user.id !== game.users.activeGM?.id) return;
  for (const token of scene.tokens) {
    const actor = token.actor;
    if (!actor) continue;
    const base = earthInvestiture(actor);
    const extra = actor.effects.find(effect => effect.flags?.sksk?.investColumn);
    const inside = !!base && nearColumn(scene, token, 'energy');
    if (inside && !extra) {
      const changes = base.toObject().system.changes.filter(change => /armorClass|MagicResistance/i.test(change.key));
      await actor.createEmbeddedDocuments('ActiveEffect', [{ name: L('InColumn', { name: base.name }), img: base.img, system: { changes }, flags: { sksk: { investColumn: true } } }]);
    } else if (!inside && extra) await extra.delete();
  }
}

/** The thorns of the Investitur in the reach of a pulse column: what an attacker takes. */
export function investitureThorns(defender) {
  if (!earthInvestiture(defender)) return null;
  const token = tokenOf(defender);
  if (!token?.parent || !nearColumn(token.parent, token, 'pulse')) return null;
  const amount = getActorSkillLevel(defender, 'earth') + getActorSkillLevel(defender, 'magicControl') * (defender.system.attributes?.wil?.mod ?? 0);
  return amount > 0 ? { damageType: 'earth', amount } : null;
}

/* -------------------------------------------- */
/*  Hooks                                       */
/* -------------------------------------------- */

export function registerEarthHooks() {
  registerRestrainedHook(onRestrainedCheck);
  Hooks.on('deleteRegion', async region => {
    if (game.user.id !== game.users.activeGM?.id || !constructOf(region)) return;
    await removeConstructThings(region);
  });
  // A column at 0 Life falls, and the construct with it.
  Hooks.on('updateActor', async actor => {
    const column = actor.getFlag('sksk', 'column');
    if (!column || game.user.id !== game.users.activeGM?.id || actor.system.life.value > 0) return;
    await game.scenes.get(column.sceneId)?.regions.get(column.regionId)?.delete();
  });
  Hooks.on('preUpdateToken', (token, changes, options) => {
    if (('x' in changes) || ('y' in changes)) options.skskFrom = { ...centreOf(token), uuid: token.uuid };
  });
  Hooks.on('updateToken', async (token, changes, options) => {
    if (game.user.id !== game.users.activeGM?.id || !(('x' in changes) || ('y' in changes))) return;
    if (options.skskFrom?.uuid === token.uuid) await checkTraps(token, options.skskFrom);
    await syncInvestiture(token.parent);
  });
  Hooks.on('createActiveEffect', effect => {
    if (effect.flags?.sksk?.earthInvest && game.user.id === game.users.activeGM?.id) syncInvestiture();
  });
  Hooks.on('deleteActiveEffect', effect => {
    if (effect.flags?.sksk?.earthInvest && game.user.id === game.users.activeGM?.id) syncInvestiture();
  });
}
