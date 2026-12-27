/**
 * Natural weapons of a self effect (data/selfEffect.mjs, Kampfwandlung): the merge of several picked variants into one effect,
 * and the unarmed attacks a running effect adds. Only pure code, so shapeRules.mjs can use it without an import cycle.
 */

/**
 * The self effect to place for the picked variants: their changes and reminders together, their attacks, an attack's
 * damage die replaced where another picked variant says so. Duration and the like stay the ability's own.
 * @param {object} effect      The ability's self effect.
 * @param {object[]} variants  The picked variants.
 * @return {object}
 */
export function mergeSelfEffectVariants(effect, variants) {
  const lines = key => [effect[key], ...variants.map(variant => variant[key])].map(text => String(text ?? '').trim()).filter(Boolean).join('\n');
  const dice = new Map(variants.filter(variant => variant.attackDie?.attack && variant.attackDie.formula)
    .map(variant => [variant.attackDie.attack, variant.attackDie.formula]));
  const attacks = variants.filter(variant => variant.attack?.name).map(variant => ({
    name: variant.attack.name, formula: dice.get(variant.attack.name) ?? variant.attack.formula ?? '',
    strikes: variant.attack.strikes ?? '', noReaction: !!variant.attack.noReaction,
  }));
  return {
    ...effect, variants: [], changes: lines('changes'), reminder: lines('reminder'), attacks,
    nameSuffix: variants.map(variant => variant.label).filter(Boolean).join(', '),
  };
}

/**
 * The own unarmed attacks plus those of running self effects. An added attack works like the first own one (attributes, AP,
 * damage type) with its own name and, if it has one, its own damage.
 * @param {object[]} own       The actor's unarmed attacks.
 * @param {Iterable<{disabled?: boolean, duration?: object, flags?: object}>} effects   The actor's effects.
 * @return {object[]}
 */
export function withGrantedAttacks(own, effects) {
  const granted = [];
  for (const effect of effects ?? []) {
    if (effect.disabled || effect.duration?.expired) continue;
    granted.push(...(effect.flags?.sksk?.selfEffect?.attacks ?? []));
  }
  if (!granted.length || !own.length) return own;
  const base = own[0];
  return [...own, ...granted.map(attack => ({
    ...base, name: attack.name, formula: attack.formula || base.formula, strikes: attack.strikes, noReaction: attack.noReaction,
    granted: true, wounds: 0, saveStatus: '', saveDc: '',
  }))];
}
