/** The dropdowns and the owner's picks of a Blutlinie's sheet (rules: helpers/bloodlines.mjs#lineRankBonuses). */
import { splitGroups, speciesVampireRank, effectiveRank, VAMPIRE_RANKS } from './bloodlines.mjs';
import { getSkillBonusChoices } from './skills.mjs';

/** "" (none) and the vampire ranks, lowest first. */
export function vampireRankChoices() {
  return { '': '—', ...Object.fromEntries([...VAMPIRE_RANKS].reverse().map(({ rank }) => [rank, `SKSK.Vampire.Rank.${rank}`])) };
}

/**
 * The bonuses of an owned line the owner has to choose: those of the current rank (and variant) with several keys.
 * @param {Item} item
 * @param {Iterable<object>} items   The owner's items.
 * @return {Array<{choice: string, label: string, single: boolean, selected: string, choices: object, options: object[]}>}
 */
export function bloodlinePicks(item, items) {
  const rank = speciesVampireRank(items) ? effectiveRank(item, items) : 'general';
  const skills = getSkillBonusChoices();
  const labelOf = (type, key) => game.i18n.localize(type === 'attribute' ? CONFIG.SKSK.attributes[key] ?? key : skills[key] ?? key);
  const found = new Map();
  for (const entry of item.system.rankBonuses ?? []) {
    const keys = splitGroups(entry.keys);
    if (keys.length < 2 || !entry.choice || (entry.rank && entry.rank !== rank)) continue;
    if (entry.variant && entry.variant !== item.system.variant) continue;
    const picked = item.system.picks?.[entry.choice] ?? {};
    const single = (entry.targets ?? 0) <= 1;
    const names = keys.map(key => labelOf(entry.type, key));
    found.set(entry.choice, {
      choice: entry.choice,
      label: single
        ? game.i18n.format('SKSK.Vampire.PickOne', { bonus: entry.bonus, keys: names.join(' / ') })
        : game.i18n.format('SKSK.Vampire.PickPoints', { bonus: entry.bonus, targets: entry.targets, max: entry.max || entry.bonus }),
      single,
      selected: picked.selected ?? '',
      choices: { '': '—', ...Object.fromEntries(keys.map((key, index) => [key, names[index]])) },
      options: keys.map((key, index) => ({ key, label: names[index], points: picked[key] ?? 0 })),
    });
  }
  return [...found.values()];
}
