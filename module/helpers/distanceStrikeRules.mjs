/** The pure rule of a strike that hits harder the closer the target stands (Hammerarm, helpers/distanceStrike.mjs). */

/**
 * @param {number} distance   Metres to the target.
 * @param {{count?: string|number, rate?: string|number, bonus?: string}} use   count = reach (m), rate = step (m),
 *   bonus = the dice ("2d10"): that much at full reach and once more for every whole step closer.
 * @return {{inReach: boolean, reach: number, dice: string}}
 */
export function distanceStrikeValues(distance, use) {
  const reach = Number(use.count) || 10;
  const step = Number(use.rate) || 2;
  const [, number, faces] = /^\s*(\d+)d(\d+)\s*$/.exec(use.bonus || '2d10') ?? [null, 2, 10];
  const away = Math.max(0, Number(distance) || 0);
  const steps = Math.floor(Math.max(0, reach - away) / step);
  return { inReach: away <= reach, reach, dice: `${Number(number) * (1 + steps)}d${faces}` };
}
