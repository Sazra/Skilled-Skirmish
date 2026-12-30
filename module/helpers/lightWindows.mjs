/**
 * The two windows of Light magic: Lichtreise (the targets become light, travel and take shape again) and Hebe Fluch auf.
 */
import { journeyCosts, journeyOutcome, curseLiftCost, JOURNEY_SIZE_COSTS } from './lightRules.mjs';
import { getActorSizeCategory } from './movement.mjs';
import { payManaCost } from './statusEffects.mjs';
import { getCurses } from './curses.mjs';
import { getOngoing } from './ongoing.mjs';
import { registerGmRelayAction, requestGmAction } from './gmRelay.mjs';
import { getActorSkillLevel, getSkillLabel } from './skills.mjs';
import { chooseGenericRollMode, evaluateD20WithMode } from './criticalRolls.mjs';

const L = (key, data) => (data ? game.i18n.format(`SKSK.Light.${key}`, data) : game.i18n.localize(`SKSK.Light.${key}`));
const escape = text => foundry.utils.escapeHTML(String(text ?? ''));
const line = html => `<div class="sksk-roll-line">${html}</div>`;
const post = (actor, html) => ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }), content: `<div class="sksk-chat-card sksk-action-card">${html}</div>` });
const button = (action, data, label) => `<button type="button" class="sksk-roll-hit-eval" data-action="${action}" data-spell="${encodeURIComponent(JSON.stringify(data))}">${label}</button>`;
const decode = element => JSON.parse(decodeURIComponent(element.dataset.spell));
const available = actor => (actor.system.mana?.value ?? 0) + Math.max(0, actor.system.life?.value ?? 0);
const option = (value, label, selected) => `<option value="${escape(value)}" ${selected ? 'selected' : ''}>${escape(label)}</option>`;

export const renderJourneyButton = item => button('lightJourney', { itemUuid: item.uuid }, L('Journey.Button'));
export const renderLiftButton = item => button('lightLift', { itemUuid: item.uuid }, L('Lift.Button'));

async function casterOf(element) {
  const item = await fromUuid(decode(element).itemUuid);
  if (!item?.actor?.isOwner) {
    ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
    return null;
  }
  return item;
}

/** A window of Light magic: a form whose read-out follows every change. */
async function lightWindow({ title, content, okLabel, refresh, read }) {
  return foundry.applications.api.DialogV2.wait({
    window: { title },
    position: { width: 520 },
    classes: ['sksk-light-window'],
    content: `<div class="sksk-light">${content}</div>`,
    buttons: [
      { action: 'ok', label: okLabel, default: true, callback: (event, ok) => read(ok.form) },
      { action: 'cancel', label: game.i18n.localize('Cancel'), callback: () => null },
    ],
    render: (event, dialog) => {
      const form = dialog.element.querySelector('form');
      const update = () => refresh(form);
      form.addEventListener('input', update);
      form.addEventListener('change', update);
      update();
    },
    rejectClose: false,
  });
}

/* ---------------------------------------- Lichtreise ---------------------------------------- */

export async function lightJourneyFromChat(element) {
  const item = await casterOf(element);
  if (!item) return;
  const caster = item.actor;
  const targeted = [...(game.user.targets ?? [])].map(token => token.document);
  const tokens = targeted.length ? targeted : canvas.scene?.tokens.filter(token => token.actor?.uuid === caster.uuid).slice(0, 1) ?? [];
  if (!tokens.length) return ui.notifications.warn(L('Journey.NoTarget'));
  const sizes = Object.entries(CONFIG.SKSK.sizeCategories);
  const rows = tokens.map((token, index) => `<div class="sksk-light-target">
      <img src="${escape(token.texture.src)}" alt=""><span>${escape(token.name)}</span>
      <select name="size${index}">${sizes.map(([key, label]) => option(key, `${game.i18n.localize(label)} (${JOURNEY_SIZE_COSTS[key]} MP)`, key === getActorSizeCategory(token.actor))).join('')}</select>
    </div>`).join('');
  const content = `<p class="sksk-light-intro">${L('Journey.Intro')}</p>
    <div class="sksk-light-way">
      <div class="sksk-light-step"><i class="fa-solid fa-person"></i><span>${L('Journey.Start')}</span><strong data-out="start"></strong></div>
      <div class="sksk-light-beam"><span></span></div>
      <div class="sksk-light-step"><i class="fa-solid fa-sun"></i><span>${L('Journey.Travel')}</span><strong data-out="travel"></strong></div>
      <div class="sksk-light-beam"><span></span></div>
      <div class="sksk-light-step"><i class="fa-solid fa-person-rays"></i><span>${L('Journey.End')}</span><strong data-out="end"></strong></div>
    </div>
    ${rows}
    <div class="form-group"><label>${L('Journey.Distance')}</label><input type="number" name="km" value="1" min="0" step="1"></div>
    <div class="form-group"><label>${L('Journey.Destination')}</label><select name="where">
      ${option('map', L('Journey.OnMap'), true)}${option('away', L('Journey.Elsewhere'))}</select></div>
    <div class="form-group" data-row="place"><label>${L('Journey.Place')}</label><input type="text" name="place"></div>
    <p class="sksk-light-total" data-out="total"></p>
    <p class="sksk-light-state" data-out="state"></p>`;
  const read = form => ({
    sizes: tokens.map((token, index) => form.elements[`size${index}`].value), km: Number(form.elements.km.value) || 0,
    where: form.elements.where.value, place: form.elements.place.value,
  });
  const refresh = form => {
    const values = read(form);
    const costs = journeyCosts(values.sizes, values.km);
    const { outcome } = journeyOutcome(costs, available(caster));
    const out = key => form.querySelector(`[data-out="${key}"]`);
    for (const key of ['start', 'travel', 'end']) out(key).textContent = `${costs[key]} MP`;
    out('total').textContent = L('Journey.Total', { total: costs.total, mana: caster.system.mana.value, life: Math.max(0, caster.system.life.value) });
    out('state').textContent = L(`Journey.State.${outcome === 'arrived' && costs.total > caster.system.mana.value ? 'life' : outcome}`);
    out('state').dataset.state = outcome;
    form.querySelector('[data-row="place"]').hidden = values.where !== 'away';
  };
  const values = await lightWindow({ title: item.name, content, okLabel: L('Journey.Cast'), refresh, read });
  if (!values || typeof values !== 'object') return;
  const costs = journeyCosts(values.sizes, values.km);
  const { outcome, paid } = journeyOutcome(costs, available(caster));
  const names = tokens.map(token => escape(token.name)).join(', ');
  if (outcome === 'fail') return post(caster, line(`<strong>${escape(item.name)}</strong>`) + line(L('Journey.Failed', { cost: costs.start })));
  if (outcome === 'destroyed') {
    const sure = await foundry.applications.api.DialogV2.confirm({
      window: { title: item.name }, content: `<p><strong>${L('Journey.ConfirmDestroy', { names, total: costs.total })}</strong></p>`, rejectClose: false,
    });
    if (!sure) return;
  }
  // The place on the map is chosen before anything is paid.
  let point = null;
  if (outcome === 'arrived' && values.where === 'map') {
    ui.notifications.info(L('Journey.ClickPlace'));
    const region = await canvas.regions.placeRegion({ name: item.name, color: '#fff2a8', shapes: [{ type: 'circle', x: 0, y: 0, radius: canvas.scene.grid.size / 2 }] }, { create: false });
    if (!region) return;
    point = { x: region.shapes[0].x, y: region.shapes[0].y };
  }
  await payManaCost(caster, paid);
  const data = { sceneId: tokens[0].parent.id, tokenIds: tokens.map(token => token.id), point };
  const action = outcome === 'destroyed' ? 'lightDestroy' : point ? 'lightMove' : null;
  if (action) {
    if (game.user.isGM) await (action === 'lightDestroy' ? destroy(data) : arrive(data));
    else requestGmAction(action, data);
  }
  const way = values.where === 'away' && values.place ? L('Journey.To', { place: escape(values.place) }) : '';
  await post(caster, line(`<strong>${escape(item.name)}</strong>`) + line(L('Journey.Paid', { paid, km: values.km }))
    + line(`<strong>${L(outcome === 'destroyed' ? 'Journey.Destroyed' : 'Journey.Arrived', { names })}</strong> ${way}`));
}

/** The targets take shape again around the chosen point. */
async function arrive({ sceneId, tokenIds, point }) {
  const scene = game.scenes.get(sceneId);
  const size = scene?.grid.size;
  if (!scene) return;
  const columns = Math.ceil(Math.sqrt(tokenIds.length));
  const updates = tokenIds.map(id => scene.tokens.get(id)).filter(Boolean).map((token, index) => ({
    _id: token.id,
    x: Math.round(point.x + (index % columns) * size - (token.width * size) / 2),
    y: Math.round(point.y + Math.floor(index / columns) * size - (token.height * size) / 2),
  }));
  await scene.updateEmbeddedDocuments('Token', updates, { animate: false, skskCarried: true });
}
registerGmRelayAction('lightMove', arrive);

/** The Mana ran out on the way: nothing of the targets remains. */
async function destroy({ sceneId, tokenIds }) {
  const scene = game.scenes.get(sceneId);
  for (const id of tokenIds) await scene?.tokens.get(id)?.actor?.update({ 'system.life.value': 0, 'system.negativeLife.value': 0 });
}
registerGmRelayAction('lightDestroy', destroy);

/* ---------------------------------------- Hebe Fluch auf ---------------------------------------- */

/** A curse on a creature with what its spell says about it. */
async function curseInfo(effect) {
  const data = getOngoing(effect);
  const spell = data?.spellUuid ? await fromUuid(data.spellUuid) : null;
  return {
    id: effect.id, name: effect.name, dc: data.curse.dc, base: spell?.system.manaCost ?? 0, level: spell?.system.spellLevel ?? 0,
    attributes: Object.entries(data.curse.testAttributes ?? {}).filter(([, on]) => on).map(([key]) => key),
    skills: data.curse.testSkills ?? [],
  };
}

export async function liftCurseFromChat(element) {
  const item = await casterOf(element);
  if (!item) return;
  const caster = item.actor;
  const target = [...(game.user.targets ?? [])].map(token => token.actor).find(Boolean) ?? null;
  const curses = await Promise.all(getCurses(target).map(curseInfo));
  const attributes = Object.entries(CONFIG.SKSK.attributes);
  const skill = getActorSkillLevel(caster, 'light');
  const content = `<p class="sksk-light-intro">${L('Lift.Intro')}</p>
    <div class="sksk-light-seal"><i class="fa-solid fa-link-slash"></i></div>
    <div class="form-group"><label>${L('Lift.Curse')}</label><select name="curse">
      ${curses.map((curse, index) => option(String(index), `${target.name}: ${curse.name}`, index === 0)).join('')}
      ${option('', L('Lift.Other'), !curses.length)}</select></div>
    <div class="form-group"><label>${L('Lift.Mode')}</label><select name="mode">
      ${option('creature', L('Lift.Creature'), true)}${option('suspend', L('Lift.Suspend'))}${option('remove', L('Lift.Remove'))}</select></div>
    <div class="form-group" data-row="rounds"><label>${L('Lift.Rounds')}</label><input type="number" name="rounds" value="1" min="1"></div>
    <div class="form-group"><label>${L('Lift.Base')}</label><input type="number" name="base" value="0" min="0"></div>
    <div class="form-group"><label>${L('Lift.Level')}</label><input type="number" name="level" value="0" min="0" max="10"></div>
    <div class="form-group"><label>${L('Lift.Dc')}</label><input type="number" name="dc" value="10" min="0"></div>
    <div class="form-group" data-row="attribute"><label>${L('Lift.Attribute')}</label><select name="attribute">
      ${attributes.map(([key, label]) => option(key, game.i18n.localize(label), key === 'aur')).join('')}</select></div>
    <div class="form-group"><label>${L('Lift.Helpers')}</label><input type="number" name="helpers" value="0" min="0"></div>
    <div class="form-group"><label>${L('Lift.Circle')}</label><input type="checkbox" name="circle"></div>
    <p class="sksk-light-total" data-out="total"></p>
    <p class="sksk-light-state" data-out="state"></p>`;
  const read = form => ({
    curse: form.elements.curse.value === '' ? null : curses[Number(form.elements.curse.value)], mode: form.elements.mode.value,
    rounds: Number(form.elements.rounds.value) || 1, base: Number(form.elements.base.value) || 0, level: Number(form.elements.level.value) || 0,
    dc: Number(form.elements.dc.value) || 0, attribute: form.elements.attribute.value,
    helpers: Number(form.elements.helpers.value) || 0, circle: form.elements.circle.checked,
  });
  let shown = null;
  const refresh = form => {
    // A chosen curse fills in what is known of it.
    const choice = form.elements.curse.value;
    if (choice !== shown) {
      shown = choice;
      const curse = choice === '' ? null : curses[Number(choice)];
      if (curse) Object.assign(form.elements.base, { value: curse.base });
      if (curse) Object.assign(form.elements.level, { value: curse.level });
      if (curse) Object.assign(form.elements.dc, { value: curse.dc });
    }
    const values = read(form);
    const cost = curseLiftCost({ ...values, skill });
    const out = key => form.querySelector(`[data-out="${key}"]`);
    out('total').textContent = L('Lift.Total', { mana: cost.mana, own: caster.system.mana.value });
    out('state').textContent = L('Lift.State', { level: cost.level, hours: cost.level, bonus: cost.saveBonus, missing: cost.missing });
    out('state').dataset.state = cost.mana > available(caster) ? 'destroyed' : cost.mana > caster.system.mana.value ? 'fail' : 'arrived';
    form.querySelector('[data-row="rounds"]').hidden = values.mode !== 'suspend';
    form.querySelector('[data-row="attribute"]').hidden = !!values.curse;
  };
  const values = await lightWindow({ title: item.name, content, okLabel: L('Lift.Cast'), refresh, read });
  if (!values || typeof values !== 'object') return;
  const cost = curseLiftCost({ ...values, skill });
  if (cost.mana > available(caster)) return ui.notifications.warn(L('Lift.NotEnough', { mana: cost.mana }));
  if (cost.mana > caster.system.mana.value) {
    const sure = await foundry.applications.api.DialogV2.confirm({
      window: { title: item.name }, content: `<p>${L('ReleaseFromLife', { cost: cost.mana, mana: caster.system.mana.value })}</p>`, rejectClose: false,
    });
    if (!sure) return;
  }
  // The caster has to pass the curse's own saving throw, with Vorteil.
  const mode = await chooseGenericRollMode('advantage');
  if (!mode) return;
  await payManaCost(caster, cost.mana);
  const tested = values.curse
    ? [...values.curse.attributes.map(key => caster.system.attributes?.[key]?.mod ?? 0), ...values.curse.skills.map(key => getActorSkillLevel(caster, key))]
    : [caster.system.attributes?.[values.attribute]?.mod ?? 0];
  const bonus = (tested.length ? Math.max(...tested) : 0) + cost.saveBonus + (caster.system.saveBonusVsMagic ?? 0) + (caster.system.saveBonusAll ?? 0);
  const { roll, criticalType } = await evaluateD20WithMode(`1d20 + ${bonus}`, caster.getRollData(), mode);
  const success = criticalType === 'success' || (criticalType !== 'failure' && roll.total >= values.dc);
  const name = values.curse?.name ?? L('Lift.Other');
  if (success && values.curse) {
    const effect = target.effects.get(values.curse.id);
    if (effect && target.isOwner) await effect.delete();
    else if (effect) requestGmAction('endCurse', { actorUuid: target.uuid, effectId: effect.id });
  }
  const result = success ? L(`Lift.Done.${values.mode}`, { curse: escape(name), rounds: values.rounds }) : L('Lift.Failed', { curse: escape(name) });
  await post(caster, line(`<strong>${escape(item.name)}</strong>`) + line(L('Lift.Roll', { mana: cost.mana, dc: values.dc }))
    + await roll.render() + line(`<strong>${result}</strong>`));
}
