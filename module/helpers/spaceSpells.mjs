/**
 * Raummagie (data/spell.mjs#rules): teleports and what disturbs them, variable costs by distance, size or message, the
 * reactions that move a creature into or out of an attack, the plane a creature phases into and the Antimagiefeld. All
 * of it is driven by the data of the spells; the rules without Foundry are in spaceRules.mjs.
 */
import { getActorSkillLevel } from './skills.mjs';
import { getActorSizeCategory } from './movement.mjs';
import { getActorCreatureCategories } from './weaponProperties.mjs';
import { getActorToken } from './tokenDistance.mjs';
import { tokenCentre } from './walls.mjs';
import { metresPerUnit } from './ongoingRules.mjs';
import { isCombatActive, isActorsOwnTurn, increaseStatusStacks, setRestrainedConfig } from './statusEffects.mjs';
import { applyWounds } from './wounds.mjs';
import { applyResolvedDamageEntries } from './damageApplication.mjs';
import { rollSpellItem } from './spell-rolls.mjs';
import { requestGmAction, registerGmRelayAction } from './gmRelay.mjs';
import { formatRollCardHeading } from './rollCard.mjs';
import { timeShieldBlocks } from './timeSpells.mjs';
import {
  parseSpec, teleportCost, messageMana, sizeMana, pointAway, pointToward, firstPointInside, reflects,
} from './spaceRules.mjs';

const L = (key, data) => (data ? game.i18n.format(`SKSK.Space.${key}`, data) : game.i18n.localize(`SKSK.Space.${key}`));
const escape = text => foundry.utils.escapeHTML(String(text ?? ''));
const line = html => `<div class="sksk-roll-line">${html}</div>`;
const Dialog = () => foundry.applications.api.DialogV2;

const post = (actor, title, html) => ChatMessage.create({
  speaker: ChatMessage.getSpeaker({ actor }),
  content: `<div class="sksk-chat-card sksk-action-card">${formatRollCardHeading(title)}${html}</div>`,
});

/* -------------------------------------------- */
/*  Tokens and areas                            */
/* -------------------------------------------- */

/** The token document of an actor on the viewed Scene, or null. */
export function tokenOf(actor) {
  const scene = globalThis.canvas?.scene;
  if (!scene || !actor) return null;
  if (actor.token?.parent === scene) return actor.token;
  const token = getActorToken(actor)?.document;
  return token?.parent === scene ? token : scene.tokens.find(other => other.actor?.uuid === actor.uuid) ?? null;
}

const pixelsPerMetre = scene => scene.grid.size / (scene.grid.distance * metresPerUnit(scene.grid.units));
const metresBetween = (scene, a, b) => Math.hypot(b.x - a.x, b.y - a.y) / pixelsPerMetre(scene);

/** The running spell areas of a Scene with a flag of this kind. */
const areasWith = (scene, key) => scene?.regions.filter((region) => {
  const area = region.getFlag('sksk', 'area');
  return area?.[key] && !area.ring;
}) ?? [];

async function moveNow({ uuid, x, y }) {
  const token = await fromUuid(uuid);
  // A teleport passes no walls of water or thorns (helpers/spellArea.mjs).
  await token?.move({ x, y, action: 'displace' }, { skskTeleport: true });
}
registerGmRelayAction('spaceMove', moveNow);

/** Put the centre of a token on a point (the GM does it for a foreign token). */
export async function moveToken(token, centre) {
  const size = token.parent.grid.size;
  const [width, height] = [token.width * size, token.height * size];
  // A jump beyond the edge of the map ends at the edge; Foundry would not move the token at all.
  const map = token.parent.dimensions.sceneRect;
  const within = (value, start, room) => Math.round(Math.min(Math.max(value, start), start + Math.max(0, room)));
  const data = {
    uuid: token.uuid,
    x: within(centre.x - width / 2, map.x, map.width - width),
    y: within(centre.y - height / 2, map.y, map.height - height),
  };
  if (token.isOwner) return moveNow(data);
  return requestGmAction('spaceMove', data);
}

/* -------------------------------------------- */
/*  Disturbed teleports                         */
/* -------------------------------------------- */

/** What a disturbed creature takes (the spec of the area, data/spell.mjs#rules.warpsSpace). */
async function hurt(actor, spec, names) {
  const roll = await new Roll(String(spec.damage || '4d8')).evaluate();
  const { lines } = await applyResolvedDamageEntries(actor, null, [{ damageType: 'aether', amount: roll.total }]);
  let html = line(L('Disturbed', { name: escape(actor.name), areas: escape(names) })) + await roll.render() + lines.join('');
  if (spec.wounds > 0) html += await applyWounds(actor, spec.wounds);
  if (spec.daze > 0) {
    await increaseStatusStacks(actor, 'dazed', spec.daze);
    html += line(L('Dazed', { name: escape(actor.name), stacks: spec.daze }));
  }
  return html;
}

/**
 * Where a teleport really ends: through or into an area that disturbs space the creature takes its damage, and an area
 * that catches keeps it. A change of planes on the spot passes from === to.
 * @return {Promise<{point: {x: number, y: number}, html: string}>}
 */
export async function disturb(token, from, to) {
  const scene = token.parent;
  const elevation = token._source.elevation ?? 0;
  const hits = areasWith(scene, 'warp').map((region) => {
    const at = firstPointInside(from, to, point => region.testPoint({ ...point, elevation }), scene.grid.size / 4);
    return at ? { region, at, spec: parseSpec(region.getFlag('sksk', 'area').warp) } : null;
  }).filter(Boolean);
  if (!hits.length) return { point: to, html: '' };
  const distance = hit => Math.hypot(hit.at.x - from.x, hit.at.y - from.y);
  const caught = hits.filter(hit => hit.spec.catch > 0).sort((a, b) => distance(a) - distance(b))[0];
  let point = to;
  if (caught) {
    // Half a square further, so the creature stands in the area and not on its rim.
    const inner = pointToward(caught.at, to, scene.grid.size / 2);
    point = caught.region.testPoint({ ...inner, elevation }) ? inner : caught.at;
  }
  let html = await hurt(token.actor, (caught ?? hits[0]).spec, hits.map(hit => hit.region.name).join(', '));
  if (caught) html += line(L('Caught', { name: escape(token.actor.name), area: escape(caught.region.name) }));
  return { point, html };
}

/** Teleport a token to a point, disturbances included. */
export async function teleportTo(token, to) {
  const { point, html } = await disturb(token, tokenCentre(token), to);
  await moveToken(token, point);
  return html;
}

/* -------------------------------------------- */
/*  Planning a cast                             */
/* -------------------------------------------- */

/** A click on the map (a small template shows the spot); null if closed. */
export async function pickPoint(name) {
  ui.notifications.info(L('PickPoint'));
  const scene = canvas.scene;
  const region = await canvas.regions.placeRegion({
    name, color: game.user.color?.css ?? '#8844ff', shapes: [{ type: 'circle', x: 0, y: 0, radius: scene.grid.size / 4 }],
  }, { create: false });
  const shape = region?.shapes?.[0];
  return shape ? { x: shape.x, y: shape.y } : null;
}

const rangeOf = system => (system.ranges ?? []).find(range => range.indicator === 'targeted')?.distance ?? Infinity;

/** How far the teleport may go: its own "distance:10, perPer:2" (plus so much per Perception modifier), else the range. */
const reachOf = (actor, system, spec) => (spec.distance > 0
  ? Math.max(0, spec.distance + (spec.perPer || 0) * (actor.system.attributes?.per?.mod ?? 0))
  : rangeOf(system));

/** Plans handed over by a reaction, by the uuid of the spell. */
const presets = new Map();

/**
 * Where to, and how far: by a click on the map, or as metres if the destination is not on it.
 * @return {Promise<{destination: object|null, metres: number, permanent: boolean}|null>}
 */
async function chooseDestination(actor, item, spec) {
  const token = tokenOf(actor);
  const max = reachOf(actor, item.system, spec);
  const fixed = !(spec.mana > 0);
  let permanent = false;
  const content = [
    spec.manaPermanent ? `<div class="form-group"><label>${L('Permanent')}</label><input type="checkbox" name="permanent"></div>` : '',
    `<div class="form-group"><label>${L('MetresOff', { max: Number.isFinite(max) ? max : '-' })}</label><input type="number" name="metres" min="1" step="1"></div>`,
  ].join('');
  const read = (event, pressed) => ({
    action: pressed.dataset.action,
    permanent: !!pressed.form.elements.permanent?.checked,
    metres: Math.max(0, Number(pressed.form.elements.metres.value) || 0),
  });
  const buttons = [
    ...(token ? [{ action: 'pick', label: L('PickOnMap'), default: true, callback: read }] : []),
    { action: 'metres', label: L(fixed ? 'ByHand' : 'UseMetres'), default: !token, callback: read },
  ];
  const answer = await Dialog().wait({ window: { title: item.name }, content, buttons, rejectClose: false });
  if (!answer || typeof answer !== 'object') return null;
  permanent = answer.permanent;
  let destination = null;
  let metres = answer.metres;
  if (answer.action === 'pick' && token) {
    destination = await pickPoint(item.name);
    if (!destination) return null;
    metres = Math.round(metresBetween(token.parent, tokenCentre(token), destination) * 10) / 10;
  } else if (!fixed && !metres) {
    ui.notifications.warn(L('NoMetres'));
    return null;
  }
  if (metres > max + 0.5) {
    ui.notifications.warn(L('TooFar', { metres, max }));
    return null;
  }
  return { destination, metres, permanent };
}

/** The level of a spell's school, for costs by level. */
const schoolLevel = (actor, system) => (system.magicSchool ? getActorSkillLevel(actor, system.magicSchool) : 0);

/** Whether a cast of this spell needs planning (planSpaceCast). */
export const needsSpacePlan = rules => !!(rules?.teleport || rules?.sizeMana || rules?.messageCost || rules?.forcedTeleport || rules?.targetLevelMana);

/**
 * What is decided before a Raum spell is paid: destination, target or message and so its cost.
 * @return {Promise<object|null>}   null: the cast is called off. {mana, ap, lines, teleport, forced}
 */
export async function planSpaceCast(actor, item) {
  if (presets.has(item.uuid)) {
    const preset = presets.get(item.uuid);
    presets.delete(item.uuid);
    return preset;
  }
  const rules = item.system.rules;
  const plan = { mana: null, ap: null, lines: [], teleport: null, forced: null };
  if (rules.teleport) {
    const spec = parseSpec(rules.teleport);
    const chosen = await chooseDestination(actor, item, spec);
    if (!chosen) return null;
    const cost = teleportCost(spec, chosen.metres, schoolLevel(actor, item.system), chosen.permanent);
    plan.mana = cost.mana;
    plan.ap = cost.ap;
    plan.teleport = { ...chosen, move: spec.move > 0 };
    if (chosen.metres) plan.lines.push(line(L(chosen.permanent ? 'PortalPermanent' : 'Distance', { metres: chosen.metres })));
  } else if (rules.sizeMana) {
    const targets = [...(game.user.targets ?? [])].map(token => token.actor).filter(Boolean);
    if (targets.length !== 1) {
      ui.notifications.warn(game.i18n.format('SKSK.Water.NeedTarget', { name: item.name }));
      return null;
    }
    const size = getActorSizeCategory(targets[0]);
    plan.mana = sizeMana(rules.sizeMana, size);
    plan.lines.push(line(L('SizeCost', { name: escape(targets[0].name), size: game.i18n.localize(CONFIG.SKSK.sizeCategories[size] ?? size), mana: plan.mana })));
  } else if (rules.targetLevelMana) {
    // Zeitkäfig: the Mana by the level of the target.
    const targets = [...(game.user.targets ?? [])].map(token => token.actor).filter(Boolean);
    if (targets.length !== 1) {
      ui.notifications.warn(game.i18n.format('SKSK.Water.NeedTarget', { name: item.name }));
      return null;
    }
    const level = Math.max(1, targets[0].system.resources?.level?.value ?? 1);
    plan.mana = rules.targetLevelMana * level;
    plan.lines.push(line(game.i18n.format('SKSK.Time.LevelCost', { name: escape(targets[0].name), level, mana: plan.mana })));
  } else if (rules.messageCost) {
    const spec = parseSpec(rules.messageCost);
    const answer = await Dialog().wait({
      window: { title: item.name },
      content: `<div class="form-group"><label>${L('MessageLength')}</label><input type="number" name="letters" min="0" step="1" value="5"></div>`
        + `<div class="form-group"><label>${L('RiftDuration')}</label><input type="number" name="seconds" min="0.5" step="0.5" value="0.5"></div>`,
      buttons: [{ action: 'ok', label: L('Confirm'), default: true, callback: (event, pressed) => ({ length: Number(pressed.form.elements.letters.value), seconds: Number(pressed.form.elements.seconds.value) }) }],
      rejectClose: false,
    });
    if (!answer || typeof answer !== 'object') return null;
    plan.mana = messageMana(spec, answer.length, answer.seconds);
    plan.lines.push(line(L('Message', { length: answer.length, seconds: answer.seconds })));
  }
  if (rules.forcedTeleport) {
    const spec = parseSpec(rules.forcedTeleport);
    const step = item.system.extraManaCosts?.[0]?.manaCost ?? 0;
    const max = item.system.extraManaCosts?.[0]?.maxRepeats ?? 0;
    const answer = await Dialog().wait({
      window: { title: item.name },
      content: `<div class="form-group"><label>${L('ExtraSteps', { mana: step })}</label><input type="number" name="steps" min="0" max="${max}" step="1" value="0"></div>`
        + `<div class="form-group"><label>${L('Direction')}</label><select name="toward"><option value="0">${L('Away')}</option><option value="1">${L('Toward')}</option></select></div>`,
      buttons: [{ action: 'ok', label: L('Confirm'), default: true, callback: (event, pressed) => ({ steps: Math.min(max, Math.max(0, Math.floor(Number(pressed.form.elements.steps.value)) || 0)), toward: pressed.form.elements.toward.value === '1' }) }],
      rejectClose: false,
    });
    if (!answer || typeof answer !== 'object') return null;
    const metres = (spec.distance || 0) + (spec.perExtra || 0) * answer.steps;
    plan.forced = { steps: answer.steps, metres, toward: answer.toward };
    await item.setFlag('sksk', 'forced', { metres, toward: answer.toward });
    plan.lines.push(line(L(answer.toward ? 'ForcedToward' : 'ForcedAway', { metres })));
  }
  return plan;
}

/**
 * After the cast is paid: carry out its teleport. A cast that still has to be finished offers it as a button.
 * @return {Promise<string>}
 */
export async function resolveSpaceCast(actor, item, plan, deferred = false) {
  const teleport = plan?.teleport;
  if (!teleport?.move) return '';
  if (deferred) {
    const data = { spellUuid: item.uuid, max: teleport.metres };
    return `<button type="button" class="sksk-roll-hit-eval" data-action="spaceTeleport" data-payload="${encodeURIComponent(JSON.stringify(data))}">${L('TeleportButton')}</button>`;
  }
  const token = tokenOf(actor);
  if (!token || !teleport.destination) return line(L('MoveByHand'));
  return line(L('Teleported', { name: escape(actor.name) })) + await teleportTo(token, teleport.destination);
}

/** The button of a teleport whose cast had to be finished first. */
export async function teleportFromChat(element) {
  const { spellUuid, max } = JSON.parse(decodeURIComponent(element.dataset.payload));
  const spell = await fromUuid(spellUuid);
  const actor = spell?.actor;
  if (!actor?.isOwner) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
  const token = tokenOf(actor);
  if (!token) return ui.notifications.warn(L('NoToken'));
  const destination = await pickPoint(spell.name);
  if (!destination) return;
  const metres = metresBetween(token.parent, tokenCentre(token), destination);
  if (max > 0 && metres > max + 0.5) return ui.notifications.warn(L('TooFar', { metres: Math.round(metres), max }));
  const html = line(L('Teleported', { name: escape(actor.name) })) + await teleportTo(token, destination);
  return post(actor, spell.name, html);
}

/* -------------------------------------------- */
/*  Dislokationswelle                           */
/* -------------------------------------------- */

/** Whether a solid obstacle (a wall of the Scene) stands on the straight way. */
const hitsWall = (from, to) => !!CONFIG.Canvas.polygonBackends.move.testCollision(from, to, { type: 'move', mode: 'any' });

/**
 * A creature that failed its save against a spell with rules.forcedTeleport is moved away from or towards the caster;
 * into a wall it is stuck there.
 * @return {Promise<string>}
 */
export async function forcedTeleport(item, target) {
  const forced = item.getFlag?.('sksk', 'forced');
  const from = tokenOf(target);
  const caster = tokenOf(item.actor);
  if (!forced || !from || !caster || from === caster) return forced ? line(L('MoveByHand')) : '';
  const scene = from.parent;
  const start = tokenCentre(from);
  const pixels = forced.metres * pixelsPerMetre(scene);
  const to = forced.toward ? pointToward(start, tokenCentre(caster), pixels, scene.grid.size) : pointAway(start, tokenCentre(caster), pixels);
  let html = line(L(forced.toward ? 'ForcedToward' : 'ForcedAway', { metres: forced.metres }));
  const solid = hitsWall(start, to);
  html += await teleportTo(from, to);
  if (solid) html += await embed(target, item);
  return html;
}

/** Stuck in an obstacle: restrained, and it crushes at every turn start while that lasts. */
async function embed(actor, item) {
  const answer = await Dialog().wait({
    window: { title: item.name },
    content: `<p>${L('EmbedPrompt', { name: escape(actor.name) })}</p><div class="form-group"><label>${L('MaterialBonus')}</label><input type="number" name="bonus" min="0" step="1" value="0"></div>`,
    buttons: [
      { action: 'ok', label: L('Embed'), default: true, callback: (event, pressed) => ({ bonus: Math.max(0, Math.floor(Number(pressed.form.elements.bonus.value)) || 0) }) },
      { action: 'no', label: L('NotSolid'), callback: () => ({ bonus: null }) },
    ],
    rejectClose: false,
  });
  if (!answer || typeof answer !== 'object' || answer.bonus === null) return '';
  const dc = 10 + answer.bonus;
  const damage = Math.max(5, 5 * answer.bonus);
  await increaseStatusStacks(actor, 'restrained', 1);
  await setRestrainedConfig(actor, { dc, source: item.name });
  await actor.createEmbeddedDocuments('ActiveEffect', [{ name: L('Embedded', { damage }), img: item.img, flags: { sksk: { embedded: { damage } } } }]);
  return line(L('EmbeddedIn', { name: escape(actor.name), dc, damage }));
}

/* -------------------------------------------- */
/*  Planes (Phasing)                            */
/* -------------------------------------------- */

const phasingEffect = actor => actor.effects.find(effect => !effect.disabled && effect.flags?.sksk?.phasing);
/** Whether the creature is wholly in the other plane right now. */
export const isPhasedOut = actor => !!actor?.effects.some(effect => effect.flags?.sksk?.phasedOut) && !!phasingEffect(actor);

/**
 * Turn end: a phasing creature passes over completely; turn start: it comes back. Changing planes inside an area that
 * disturbs space hurts like a teleport.
 * @return {Promise<string[]>}
 */
export async function handlePlaneTurn(actor, phase) {
  const sections = [];
  const phasing = phasingEffect(actor);
  const out = actor.effects.filter(effect => effect.flags?.sksk?.phasedOut);
  const leaving = phase === 'turnEnd' && phasing && !out.length;
  const returning = out.length && (phase === 'turnStart' || !phasing);
  if (returning) await actor.deleteEmbeddedDocuments('ActiveEffect', out.map(effect => effect.id));
  if (leaving) {
    const plane = game.i18n.localize(`SKSK.Space.Plane.${phasing.flags.sksk.phasing}`);
    await actor.createEmbeddedDocuments('ActiveEffect', [{ name: L('PhasedOut', { plane }), img: phasing.img, flags: { sksk: { phasedOut: true } } }]);
    sections.push(line(L('PhasedOutLine', { name: escape(actor.name), plane })));
  }
  if (returning) sections.push(line(L('PhasedBack', { name: escape(actor.name) })));
  const token = tokenOf(actor);
  if (token && (leaving || returning)) {
    const at = tokenCentre(token);
    const { html } = await disturb(token, at, at);
    if (html) sections.push(html);
  }
  return sections;
}

/** The crushing of an obstacle the creature is still held in. */
export async function handleEmbeddedTurnStart(actor) {
  const sections = [];
  for (const effect of actor.effects.filter(other => other.flags?.sksk?.embedded)) {
    if (!actor.statuses.has('restrained')) {
      await effect.delete();
      continue;
    }
    const { lines } = await applyResolvedDamageEntries(actor, null, [{ damageType: 'blunt', amount: effect.flags.sksk.embedded.damage }]);
    sections.push(line(escape(effect.name)) + lines.join(''));
  }
  return sections;
}

/* -------------------------------------------- */
/*  Antimagiefeld                               */
/* -------------------------------------------- */

/** Whether the creature stands in an Antimagiefeld. */
export function inAntimagic(actor) {
  const token = tokenOf(actor);
  return !!token && areasWith(token.parent, 'antimagic').some(region => token.testInsideRegion(region));
}

/** Mana gathered inside the body works in the field: the Kampfkunst spells on oneself. */
export const antimagicAllows = system => system.magicSchool === 'martialArts'
  && (system.ranges ?? []).every(range => range.indicator === 'self');

/** The spell an Active Effect came from, or null. */
function sourceSpell(effect) {
  if (!effect.origin) return null;
  let source = null;
  try { source = fromUuidSync(effect.origin); } catch (error) { return null; }
  const item = source?.documentName === 'Item' ? source : source?.parent?.documentName === 'Item' ? source.parent : null;
  return item?.type === 'spell' ? item : null;
}

/** Put the spell effects of a creature to sleep inside the field and wake them outside. */
async function syncCreature(actor, inside) {
  const updates = [];
  for (const effect of actor.effects) {
    const asleep = !!effect.flags?.sksk?.suppressed;
    if (inside && !asleep && !effect.disabled) {
      const spell = sourceSpell(effect);
      if (spell && !antimagicAllows(spell.system) && !spell.system.rules?.antimagic) updates.push({ _id: effect.id, disabled: true, 'flags.sksk.suppressed': true });
    } else if (!inside && asleep) updates.push({ _id: effect.id, disabled: false, 'flags.sksk.suppressed': false });
  }
  if (updates.length) await actor.updateEmbeddedDocuments('ActiveEffect', updates);
  // Undead: Nachteil on Strength, Dexterity and Constitution while inside (a suggestion).
  const weakness = actor.effects.find(effect => effect.flags?.sksk?.antimagicUndead);
  if (inside && !weakness && getActorCreatureCategories(actor).has('undead')) {
    await actor.createEmbeddedDocuments('ActiveEffect', [{
      name: L('Weakened'), img: 'icons/magic/death/skull-horned-goat-pentagram-red.webp', flags: { sksk: { antimagicUndead: true } },
      system: { changes: ['str', 'dex', 'con'].map(key => ({ key: `system.attributeRollAdvantage.${key}`, type: 'add', value: '-1', phase: 'initial', priority: 20 })) },
    }]);
  } else if (!inside && weakness) await weakness.delete();
}

async function syncAntimagic(scene) {
  if (!scene || game.user.id !== game.users.activeGM?.id) return;
  const fields = areasWith(scene, 'antimagic');
  for (const token of scene.tokens) {
    if (!token.actor) continue;
    await syncCreature(token.actor, fields.some(region => token.testInsideRegion(region)));
  }
}

export function registerAntimagicHooks() {
  const isField = region => !!region.getFlag('sksk', 'area')?.antimagic;
  Hooks.on('createRegion', region => isField(region) && syncAntimagic(region.parent));
  Hooks.on('deleteRegion', region => isField(region) && syncAntimagic(region.parent));
  Hooks.on('updateRegion', (region, changes) => isField(region) && changes.shapes && syncAntimagic(region.parent));
  Hooks.on('updateToken', (token, changes) => (('x' in changes) || ('y' in changes)) && syncAntimagic(token.parent));
  Hooks.on('createActiveEffect', (effect) => {
    const actor = effect.parent?.documentName === 'Actor' ? effect.parent : null;
    if (actor && !effect.flags?.sksk?.antimagicUndead && game.user.id === game.users.activeGM?.id && inAntimagic(actor)) syncCreature(actor, true);
  });
}

/* -------------------------------------------- */
/*  Attacks: reactions and what meets them      */
/* -------------------------------------------- */

/** How far an attack reaches, in metres. */
async function attackRange(damageDice) {
  for (const die of damageDice) {
    if (die.spellRange > 0) return die.spellRange;
    const weapon = die.weaponUuid ? await fromUuid(die.weaponUuid) : null;
    const properties = weapon?.system.effectiveProperties ?? [];
    const value = key => Number.parseFloat(properties.find(entry => entry.property === key)?.value) || 0;
    if (value('ranged')) return value('ranged');
    if (value('reach')) return value('reach');
  }
  return 2;
}

/** The attack malus of the areas the straight way of a ranged or spell attack passes (Raumzerrung). */
export function spaceAttackMalus(attacker, defender, damageDice) {
  if (!damageDice?.some(die => die.ranged || die.school)) return { malus: 0, name: '' };
  const from = tokenOf(attacker);
  const to = tokenOf(defender);
  if (!from || !to) return { malus: 0, name: '' };
  const scene = from.parent;
  let best = { malus: 0, name: '' };
  for (const region of areasWith(scene, 'malus')) {
    const inside = point => region.testPoint({ ...point, elevation: from._source.elevation ?? 0 });
    const malus = region.getFlag('sksk', 'area').malus;
    if (malus > best.malus && firstPointInside(tokenCentre(from), tokenCentre(to), inside, scene.grid.size / 4)) best = { malus, name: region.name };
  }
  return best;
}

const reactionSpell = (actor, kind) => actor?.items.find(item => item.type === 'spell' && item.system.rules?.reaction === kind) ?? null;

/** A reaction can be paid: in a Combat only outside the own turn. */
function canReact(actor, spell) {
  if (!actor?.isOwner) return false;
  if (!isCombatActive()) return true;
  const rp = spell.system.rpCost || spell.system.apCost || 0;
  return !isActorsOwnTurn(actor) && (actor.system.reactionPoints?.value ?? 0) >= rp;
}

/** Cast a reaction spell with what was already decided; true if it went through. */
async function castReaction(spell, plan) {
  presets.set(spell.uuid, plan);
  const card = await rollSpellItem(spell, 0, 0, -1, [], plan.mana);
  presets.delete(spell.uuid);
  return card?.documentName === 'ChatMessage';
}

/** Choose one token of a list; null if declined. */
async function chooseToken(title, text, tokens, preferred = null) {
  const options = tokens.map(token => `<option value="${token.id}" ${token === preferred ? 'selected' : ''}>${escape(token.name)}</option>`).join('');
  const id = await Dialog().wait({
    window: { title },
    content: `<p>${text}</p><div class="form-group"><select name="token">${options}</select></div>`,
    buttons: [
      { action: 'ok', label: L('Use'), callback: (event, pressed) => pressed.form.elements.token.value },
      { action: 'no', label: L('Decline'), default: true, callback: () => '' },
    ],
    rejectClose: false,
  });
  return tokens.find(token => token.id === id) ?? null;
}

/** Rückschritt: step away from a creature; the attack misses if that takes the defender out of its reach. */
async function offerBackstep({ defender, attacker, damageDice, isArea }) {
  const spell = reactionSpell(defender, 'backstep');
  const token = tokenOf(defender);
  if (!spell || !token || !canReact(defender, spell)) return null;
  const scene = token.parent;
  const others = scene.tokens.filter(other => other.actor && other !== token);
  if (!others.length) return null;
  const metres = reachOf(defender, spell.system, parseSpec(spell.system.rules.teleport));
  if (!Number.isFinite(metres)) return null;
  const second = await chooseToken(spell.name, L('BackstepPrompt', { name: escape(defender.name), metres }), others, tokenOf(attacker));
  if (!second) return null;
  const start = tokenCentre(token);
  const destination = pointAway(start, tokenCentre(second), metres * pixelsPerMetre(scene));
  if (!await castReaction(spell, { mana: null, ap: null, lines: [], teleport: { move: false }, forced: null })) return null;
  let html = line(L('Backstepped', { name: escape(defender.name), metres, from: escape(second.name) })) + await teleportTo(token, destination);
  const from = tokenOf(attacker);
  let missed = false;
  if (isArea) {
    missed = !!await Dialog().confirm({ window: { title: spell.name }, content: `<p>${L('OutOfArea', { name: escape(defender.name) })}</p>`, rejectClose: false });
  } else if (from) {
    missed = metresBetween(scene, tokenCentre(from), tokenCentre(token)) > await attackRange(damageDice) + 0.5;
  }
  html += line(L(missed ? 'OutOfReach' : 'StillInReach'));
  return missed ? { kind: 'failed', failText: L('AttackFails'), html } : { kind: 'none', html };
}

/** Sündenbock: swap places with the attacked ally (or, attacked oneself, with any ally); who ends up there is hit. */
async function offerScapegoat({ defender }) {
  const attacked = tokenOf(defender);
  if (!attacked) return null;
  const scene = attacked.parent;
  const casters = [defender, ...scene.tokens.filter(token => token.actor && token.actor !== defender && token.disposition === attacked.disposition).map(token => token.actor)];
  for (const caster of casters) {
    const spell = reactionSpell(caster, 'scapegoat');
    const own = tokenOf(caster);
    if (!spell || !own || !canReact(caster, spell)) continue;
    const partners = caster === defender
      ? scene.tokens.filter(token => token.actor && token !== own && token.disposition === own.disposition)
      : [attacked];
    if (!partners.length) continue;
    const con = actor => actor.system.attributes?.con?.value ?? 0;
    const partner = await chooseToken(spell.name, L(caster === defender ? 'ScapegoatSelf' : 'ScapegoatAlly', {
      caster: escape(caster.name), defender: escape(defender.name), con: con(caster),
    }), partners);
    if (!partner) continue;
    const mana = con(caster) + con(partner.actor);
    if (!await castReaction(spell, { mana, ap: null, lines: [], teleport: null, forced: null })) continue;
    const [a, b] = [tokenCentre(own), tokenCentre(partner)];
    let html = line(L('Swapped', { caster: escape(own.name), partner: escape(partner.name) })) + await teleportTo(own, b) + await teleportTo(partner, a);
    const victim = caster === defender ? partner.actor : caster;
    html += line(L('Scapegoat', { name: escape(victim.name) }));
    return { kind: 'redirect', target: victim, autoHit: true, html };
  }
  return null;
}

/** Umleitung (the spell): a ranged attack goes back to its attacker, or past the caster. */
async function reflectAttack({ defender, attacker, damageDice, lineProjectile }) {
  if (!((Number(defender.system.spellRedirect) || 0) > 0) || !attacker || attacker === defender) return null;
  if (!lineProjectile && !damageDice.some(die => die.ranged)) return null;
  const from = tokenOf(attacker);
  const to = tokenOf(defender);
  const distance = from && to ? metresBetween(to.parent, tokenCentre(to), tokenCentre(from)) : 0;
  if (reflects(await attackRange(damageDice), distance)) {
    return { kind: 'redirect', target: attacker, keepRoll: true, html: line(L('Reflected', { name: escape(defender.name), attacker: escape(attacker.name) })) };
  }
  return { kind: 'failed', failText: L('AttackFails'), html: line(L('LedAway', { name: escape(defender.name) })) };
}

/**
 * What meets an attack before the reactions of items (helpers/reactions.mjs): the other plane, the Antimagiefeld,
 * Umleitung, Sündenbock and Rückschritt. null: nothing of it applies.
 * @return {Promise<object|null>}   {kind: "none"|"failed"|"redirect", html, target?, autoHit?, keepRoll?, failText?}
 */
export async function offerSpaceReactions({ defender, attacker, damageDice = [], isArea = false, lineProjectile = false, comparisonType }) {
  if (!defender) return null;
  const stuck = timeShieldBlocks(attacker, defender, damageDice);
  if (stuck) return { kind: 'failed', failText: L('AttackFails'), html: stuck };
  if (isPhasedOut(defender)) {
    const reaches = game.user.isGM && await Dialog().confirm({
      window: { title: L('PhaseTitle') }, content: `<p>${L('PhasePrompt', { name: escape(defender.name) })}</p>`, rejectClose: false,
    });
    if (!reaches) return { kind: 'failed', failText: L('AttackFails'), html: line(L('OtherPlane', { name: escape(defender.name) })) };
  }
  const spellAttack = damageDice.some(die => die.school && die.school !== 'martialArts') || (comparisonType === 'magicResistance' && !damageDice.some(die => die.weaponUuid));
  if (spellAttack && inAntimagic(defender)) {
    return { kind: 'failed', failText: L('AttackFails'), html: line(L('AntimagicAttack', { name: escape(defender.name) })) };
  }
  return await reflectAttack({ defender, attacker, damageDice, lineProjectile })
    ?? await offerScapegoat({ defender })
    ?? await offerBackstep({ defender, attacker, damageDice, isArea });
}
