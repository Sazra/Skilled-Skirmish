/**
 * The areas of Chaos magic that move (helpers/spellArea.mjs, rules.drift and rules.waveMetres): the Chaossturm drifts at
 * the end of its caster's turn; the Chaoswelle covers the next band of its cone at the cast and at each of the caster's
 * turns, with a damage type rolled anew.
 */
import { stormDrift, waveBand, inBand, CHAOS_ELEMENTS } from './chaosRules.mjs';
import { metresPerUnit } from './ongoingRules.mjs';
import { tokenCentre } from './walls.mjs';
import { computeDamageBonus, computeSavingThrowValue } from './spells.mjs';
import { computeSpellAttackBonus, rollAttackPair, renderAttackPairHTML, autoResolveAttackForTargets } from './attackRolls.mjs';
import { registerPendingSaveKind, offerPendingSave } from './pendingSaves.mjs';
import { recommendSaveMode } from './rollRecommendation.mjs';
import { rollRepeatSave } from './ongoing.mjs';
import { increaseStatusStacks } from './statusEffects.mjs';
import { getActorSkillLevel } from './skills.mjs';

const L = (key, data) => (data ? game.i18n.format(`SKSK.Chaos.${key}`, data) : game.i18n.localize(`SKSK.Chaos.${key}`));
const escape = text => foundry.utils.escapeHTML(String(text ?? ''));
const line = html => `<div class="sksk-roll-line">${html}</div>`;

const areaOf = region => region.getFlag('sksk', 'area') ?? null;
/** Pixels per metre on a scene. */
const pixelsPerMetre = scene => scene.grid.size / (scene.grid.distance * metresPerUnit(scene.grid.units));

/**
 * The drifting areas of a caster move: 1d4 (stays, level, up, down), 1d8 direction, 1d10 times 2 metres.
 * @return {Promise<string[]>}   Lines for the turn-end card.
 */
export async function handleDriftingAreas(actor) {
  const scene = canvas.scene;
  const sections = [];
  for (const region of [...(scene?.regions.filter(region => areaOf(region)?.drift && areaOf(region).casterUuid === actor.uuid) ?? [])]) {
    const rolls = [];
    for (const die of ['1d4', '1d8', '1d10']) rolls.push((await new Roll(die).evaluate()).total);
    const [height, direction, speed] = rolls;
    const move = stormDrift(height, direction, speed);
    const head = `<strong>${escape(region.name)}</strong> (1d4: ${height}, 1d8: ${direction}, 1d10: ${speed})`;
    if (!move.moves) {
      sections.push(line(`${head} ${L('StormStays')}`));
      continue;
    }
    const scale = pixelsPerMetre(scene);
    const unit = metresPerUnit(scene.grid.units);
    const shapes = region.toObject().shapes;
    for (const shape of shapes) {
      shape.x = Math.round(shape.x + move.dx * scale);
      shape.y = Math.round(shape.y + move.dy * scale);
    }
    const radius = (shapes[0].radius ?? 0) / scale;
    const up = Math.max(0, (areaOf(region).height ?? 0) + move.dz);
    await region.update({
      shapes, elevation: { bottom: Math.max(0, up - radius) / unit, top: (up + radius) / unit }, 'flags.sksk.area.height': up,
    });
    sections.push(line(`${head} ${L('StormMoves', { metres: move.metres, height: up })}`));
  }
  return sections;
}

/** One step of a wave: the next band of its cone is hit. */
export async function runWaveStep(region) {
  const area = areaOf(region);
  const wave = area?.wave;
  if (!wave) return;
  const scene = region.parent;
  const scale = pixelsPerMetre(scene);
  const [shape] = region.shapes;
  const step = (wave.step ?? 0) + 1;
  const band = waveBand(step, wave.metres, shape.radius / scale);
  const item = area.itemUuid ? await fromUuid(area.itemUuid) : null;
  const caster = item?.actor;
  if (!band || !caster) return region.delete();
  await region.setFlag('sksk', 'area.wave.step', step);

  // The first wave is Aether; each later one rolls its damage type.
  const typeRoll = step > 1 ? await new Roll('1d20').evaluate() : null;
  const element = typeRoll ? CHAOS_ELEMENTS[typeRoll.total - 1] : 'aether';
  const base = item.system.damages[0];
  const damage = { ...base, damageType: element };
  const roll = await new Roll(`${base.formula} + ${computeDamageBonus(damage, caster, item.system)}`, caster.getRollData()).evaluate();
  const amount = Math.floor(roll.total * (1 + (wave.overcharge ?? 0) * (item.system.overcharge?.damagePercent ?? 0) / 100));
  const entry = { damageType: element, amount, school: item.system.combinedSchool, reflectable: true };

  const targets = scene.tokens.filter(token => {
    if (!token.actor || token.actor.uuid === caster.uuid || !token.testInsideRegion(region)) return false;
    const centre = tokenCentre(token);
    return inBand(Math.hypot(centre.x - shape.x, centre.y - shape.y) / scale, band);
  }).map(token => token.actor);

  const typeName = game.i18n.localize(CONFIG.SKSK.damageTypes[element] ?? element);
  const parts = [
    line(`<strong>${escape(item.name)}</strong> – ${L('WaveBand', { from: band.from, to: band.to })}`),
    line(`${typeRoll ? `1d20: ${typeRoll.total} – ` : ''}${escape(typeName)}: ${amount}`), await roll.render(),
  ];
  const hit = [];
  if (!targets.length) parts.push(line(L('WaveNobody')));
  else {
    const options = { damageEntries: [entry], targets, isArea: true, noFp: true, onOutcome: (defender, struck) => { if (struck) hit.push(defender); } };
    if (element === 'aether') {
      // Aether needs no attack roll.
      parts.push(await autoResolveAttackForTargets(null, 'magicResistance', caster, { ...options, autoHit: true }));
    } else {
      const bonus = computeSpellAttackBonus(item.system, caster);
      const damageDice = [{ damageType: element, dieSizes: [10], school: item.system.combinedSchool }];
      const rolls = await rollAttackPair(bonus, caster);
      parts.push(await renderAttackPairHTML(rolls, 'magicResistance', caster, { damageDice, bonus, noFp: true, isArea: true }));
      parts.push(await autoResolveAttackForTargets(rolls, 'magicResistance', caster, { ...options, damageDice }));
    }
    const save = item.system.savingThrows?.[0];
    if (save) {
      const dc = computeSavingThrowValue(save, caster, wave.overcharge ?? 0, 0, item.system);
      for (const target of hit) {
        parts.push(await offerPendingSave(target, 'chaosWave', {
          name: item.name, dc, sceneId: scene.id, metres: wave.metres, origin: { x: shape.x, y: shape.y },
        }, { label: L('WaveSave', { name: escape(target.name), dc }) }));
      }
    }
  }
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor: caster }),
    content: `<div class="sksk-chat-card sksk-action-card">${parts.join('')}</div>`,
  });
}

const waveSave = data => ({
  name: data.name, entries: [], save: { testAttributes: { str: true }, testSkills: [], label: data.name, dc: data.dc },
});

/** Caught by the wave: 2 stacks of Benommenheit and pushed along with it. */
registerPendingSaveKind('chaosWave', {
  suggest: (actor, data) => recommendSaveMode(actor, {
    testAttributes: { str: true }, testSkills: [], fromSpell: true, spellName: data.name, getSkillLevel: skill => getActorSkillLevel(actor, skill),
  }),
  resolve: async (actor, data, mode) => {
    const result = await rollRepeatSave(actor, waveSave(data), mode);
    let html = line(`<strong>${escape(data.name)}</strong> – ${escape(actor.name)}`) + result.html;
    if (!result.success) {
      await increaseStatusStacks(actor, 'dazed', 2);
      const scene = game.scenes.get(data.sceneId);
      const token = scene?.tokens.find(token => token.actor?.uuid === actor.uuid);
      if (token) {
        const centre = tokenCentre(token);
        const length = Math.hypot(centre.x - data.origin.x, centre.y - data.origin.y) || 1;
        const push = data.metres * pixelsPerMetre(scene) / length;
        await token.update({
          x: Math.round(token._source.x + (centre.x - data.origin.x) * push), y: Math.round(token._source.y + (centre.y - data.origin.y) * push),
        }, { skskCarried: true });
      }
      html += line(L('WaveCarried', { name: escape(actor.name), metres: data.metres }));
    }
    return { html, done: true };
  },
});
