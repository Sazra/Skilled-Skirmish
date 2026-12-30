/**
 * The rules of Light magic (and the general Barrier and Resistance rules that came with it) without any Foundry access.
 */

/**
 * Temporary Resistance bonuses of one Resistance skill do not stack: only the strongest counts. What has to come off the
 * sum of all of them. Penalties (values up to 0) keep adding up.
 * @param {number[]} values
 * @return {number}
 */
export function temporaryExcess(values) {
  const bonuses = values.filter(value => value > 0);
  return bonuses.length < 2 ? 0 : bonuses.reduce((sum, value) => sum + value, 0) - Math.max(...bonuses);
}

/**
 * How much of a damage type gets at a Barrier that carries the defenses of its caster.
 * @param {{immune?: string[], resist?: Object<string, number>, weak?: Object<string, number>}} profile
 * @param {string} type
 * @param {number} [perStack]     What one instance of a Weakness counts.
 * @param {boolean} [nonMagical]  A non-magical attack (some defenses are only against those).
 * @return {number}   0 = blocked, 1 = as rolled.
 */
export function profileFraction(profile, type, perStack = 1, nonMagical = false) {
  if (type === 'aether') return 1;
  if (profile?.immune?.includes(type) || (nonMagical && profile?.nonMagicalImmune?.includes(type))) return 0;
  const level = (profile?.resist?.[type] ?? 0) + (nonMagical ? profile?.nonMagicalResist?.[type] ?? 0 : 0);
  const resistance = Math.min(99, level * 10);
  return Math.max(0, 1 + (profile?.weak?.[type] ?? 0) * Math.max(1, perStack) - resistance / 100);
}

/**
 * Damage that runs into Barrier layers with their own defenses, one after the other.
 * @param {Array<{id: string, amount: number, profile: object}>} layers   Changed in place (their remaining amount).
 * @param {string} type
 * @param {number} raw     The damage before any Resistance.
 * @param {number} [factor]   Barrier points each point of damage costs (Magiestörend and the like).
 * @return {{left: number, absorbed: number, blocked: boolean}}   left: raw damage that gets through; blocked: an
 *   immunity stopped it.
 */
export function soakLayers(layers, type, raw, factor = 1, perStack = 1, nonMagical = false) {
  let left = raw;
  let absorbed = 0;
  for (const layer of layers) {
    if (left <= 0) break;
    if (!(layer.amount > 0)) continue;
    const share = profileFraction(layer.profile, type, perStack, nonMagical);
    if (share <= 0) return { left: 0, absorbed, blocked: true };
    const hit = Math.floor(left * share);
    const needed = Math.ceil(hit * factor);
    if (needed <= layer.amount) {
      layer.amount -= needed;
      return { left: 0, absorbed: absorbed + hit, blocked: false };
    }
    absorbed += Math.floor(layer.amount / factor);
    left = Math.floor(left * (1 - layer.amount / needed));
    layer.amount = 0;
  }
  return { left, absorbed, blocked: false };
}

const DIRECTIONS = ['e', 'se', 's', 'sw', 'w', 'nw', 'n', 'ne'];

/**
 * The compass direction of an offset on the canvas (y grows southwards); "here" for none.
 * @return {string}
 */
export function compassDirection(dx, dy) {
  if (!dx && !dy) return 'here';
  const step = Math.round(Math.atan2(dy, dx) / (Math.PI / 4));
  return DIRECTIONS[(step + 8) % 8];
}

/**
 * Heiliger Hammer: so many dice of every Life die of the target.
 * @param {number[]} dice   The Life dice of the first and second class.
 * @param {number} count
 * @return {string}
 */
export function lifeDiceFormula(dice, count) {
  return dice.filter(die => die > 0).map(die => `${count}d${die}`).join(' + ');
}

/** Lichtreise: what each size costs at the start and at the end. */
export const JOURNEY_SIZE_COSTS = Object.freeze({ tiny: 50, small: 100, medium: 200, large: 300, huge: 400, gigantic: 600, titanic: 1000 });
const JOURNEY_BLOCK_KM = 300000;
const JOURNEY_BLOCK_MANA = 10;

/**
 * The three payments of a Lichtreise: turning the targets into light, the way (per started 300000 km and target) and
 * turning them back.
 * @param {string[]} sizes   One size category per target.
 * @param {number} km
 * @return {{start: number, travel: number, end: number, total: number, blocks: number}}
 */
export function journeyCosts(sizes, km) {
  const start = sizes.reduce((sum, size) => sum + (JOURNEY_SIZE_COSTS[size] ?? JOURNEY_SIZE_COSTS.medium), 0);
  const blocks = Math.ceil(Math.max(0, km) / JOURNEY_BLOCK_KM);
  const travel = blocks * JOURNEY_BLOCK_MANA * sizes.length;
  return { start, travel, end: start, total: start * 2 + travel, blocks };
}

/**
 * How far a Lichtreise gets with what the caster can pay: "fail" (nothing happens), "destroyed" (the targets are lost)
 * or "arrived"; paid is what is spent.
 * @param {{start: number, travel: number, end: number, total: number}} costs
 * @param {number} available
 * @return {{outcome: string, paid: number}}
 */
export function journeyOutcome(costs, available) {
  if (available < costs.start) return { outcome: 'fail', paid: 0 };
  if (available < costs.total) return { outcome: 'destroyed', paid: available };
  return { outcome: 'arrived', paid: costs.total };
}

/** A curse without a level of its own counts as level 10. */
export const CURSE_LEVEL_DEFAULT = 10;

/**
 * Hebe Fluch auf: the Mana for one curse.
 * @param {object} options
 * @param {number} options.base       The base Mana cost of the curse.
 * @param {"creature"|"suspend"|"remove"} options.mode
 * @param {number} [options.rounds]   For "suspend".
 * @param {number} [options.helpers]
 * @param {boolean} [options.circle]  The helpers are part of the circle.
 * @param {number} [options.level]    The level of the curse (0 = none given).
 * @param {number} [options.skill]    The caster's level in Light magic.
 * @return {{mana: number, saveBonus: number, level: number, missing: number}}
 */
export function curseLiftCost({ base, mode, rounds = 1, helpers = 0, circle = false, level = 0, skill = 0 }) {
  const curseLevel = level > 0 ? level : CURSE_LEVEL_DEFAULT;
  const times = mode === 'suspend' ? Math.max(1, rounds) : (mode === 'remove' ? 20 : 2);
  const missing = Math.max(0, curseLevel - skill);
  const helped = circle ? 1 : 1 + 0.5 * Math.max(0, helpers);
  return { mana: Math.ceil(base * times * helped * 2 ** missing), saveBonus: 2 * Math.max(0, helpers), level: curseLevel, missing };
}

/**
 * Richten: what a saving throw leaves of the damage. A creature weak to the element dies on a failed save and takes the
 * whole damage on a success; any other takes it whole on a failure and half on a success.
 * @param {Array<object>} entries   The damage entries of the spell (onSave is replaced).
 * @param {boolean} weak
 * @param {boolean} success
 * @return {Array<object>}
 */
export function judgementEntries(entries, weak, success) {
  const judged = entries.filter(entry => entry.judgement);
  if (!judged.length) return entries;
  const rest = entries.filter(entry => !entry.judgement);
  if (!weak) return [...rest, ...judged.map(entry => ({ ...entry, onSave: 'half' }))];
  if (success) return [...rest, ...judged.map(entry => ({ ...entry, onSave: 'full' }))];
  // Who cannot die on the spot still takes the damage.
  return [...rest, ...judged.map(entry => ({ ...entry, onSave: 'none', skipIfKilled: true })), { damageType: 'kill', amount: 1, onSave: 'none' }];
}

/**
 * "restrained:50" -> {status: "restrained", percent: 50}.
 * @return {{status: string, percent: number}|null}
 */
export function parseStatusBonus(text) {
  const [status, percent] = String(text ?? '').split(':').map(part => part.trim());
  return status && Number(percent) > 0 ? { status, percent: Number(percent) } : null;
}
