/** The dropdowns and the owner's picks of a Blutlinie's sheet (rules: helpers/bloodlines.mjs#lineRankBonuses). */
import { splitGroups, speciesVampireRank, effectiveRank, VAMPIRE_RANKS, bloodGrade, isLearnableAtLevel, OPEN_CHOICE_KEYS } from './bloodlines.mjs';
import { getSkillBonusChoices, getActorSkillLevel, findSkillDefinition } from './skills.mjs';

/** The skills an open choice ("learnable"/"known") can name: those with levels, plus Glück. */
function openChoiceSkills() {
  const groups = ['weapons', 'armors', 'production', 'rogue', 'magicSchools', 'magic', 'fighter', 'misc', 'attribute', 'resistances'];
  const keys = groups.flatMap(group => Object.keys(CONFIG.SKSK.skills[group] ?? {}));
  return [...keys, 'luck'].filter(key => (findSkillDefinition(key)?.maxLevel ?? 0) >= 5);
}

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
  const owner = item.actor;
  const grade = bloodGrade(owner?.system?.bloodlineExtraCharges, owner?.system?.bloodlineBoost);
  const found = new Map();
  for (const entry of item.system.rankBonuses ?? []) {
    const keys = splitGroups(entry.keys);
    if ((keys.length < 2 && !entry.each) || !entry.choice || (entry.rank && entry.rank !== rank)) continue;
    if (entry.variant && entry.variant !== item.system.variant) continue;
    if (grade < (entry.minGrade ?? 0) || grade > (entry.maxGrade ?? 3)) continue;
    const picked = item.system.picks?.[entry.choice] ?? {};
    if (entry.each) {
      found.set(`${entry.choice}#${entry.type}`, eachPick(entry, keys, picked, owner, labelOf));
      continue;
    }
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

/** The dropdowns of an "each" entry: one per skill that may be picked; a stored pick always stays in its list. */
function eachPick(entry, keys, picked, actor, labelOf) {
  const open = keys.find(key => OPEN_CHOICE_KEYS.includes(key));
  const level = actor?.system?.resources?.level?.value ?? 0;
  const base = !open ? keys : openChoiceSkills().filter((key) => {
    if (open === 'known') return getActorSkillLevel(actor, key) >= 1;
    return isLearnableAtLevel(key, findSkillDefinition(key)?.maxLevel, level);
  });
  const type = entry.type === 'attribute' ? 'attribute' : 'skill';
  const count = Math.max(1, entry.targets ?? 1);
  const slots = Array.from({ length: count }, (_, index) => {
    const slot = `p${index + 1}`;
    const selected = picked[slot] ?? '';
    const list = selected && !base.includes(selected) ? [...base, selected] : base;
    const choices = Object.fromEntries(list.map(key => [key, labelOf(type, key)]).sort((a, b) => a[1].localeCompare(b[1])));
    return { key: slot, selected, choices: { '': '—', ...choices } };
  });
  const format = { bonus: entry.type === 'fpPercent' ? `+${entry.bonus} %` : `+${entry.bonus}`, count };
  const label = entry.type === 'fpExtra' || entry.type === 'fpPercent' ? 'SKSK.Bloodline.PickFp' : 'SKSK.Bloodline.PickEach';
  return { choice: entry.choice, each: true, label: game.i18n.format(label, format), slots };
}
