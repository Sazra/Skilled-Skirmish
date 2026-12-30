/**
 * Saving throws a creature rolls itself from its turn-start card: the ones due at the start of its turn (rolled with a
 * chosen Vorteil/Neutral/Nachteil) and the ones it may buy with AP. What is offered sits in a flag of the actor until it
 * is rolled; a free one nobody clicked is rolled by itself at the end of the turn, an AP one lapses.
 *
 * No imports on purpose: the modules that own a kind of save register it at load time (circular imports).
 */

/** @type {Object<string, {suggest: Function, resolve: Function}>} */
const kinds = {};

/**
 * @param {string} kind
 * @param {object} handler
 * @param {(actor: Actor, data: object) => ("advantage"|"disadvantage"|null)} handler.suggest
 * @param {(actor: Actor, data: object, mode: string|null) => Promise<{html: string, done: boolean}>} handler.resolve
 *   mode null = nobody chose: the handler takes the automatic one.
 * @param {boolean} [handler.noMode]   A plain choice: no Vorteil/Neutral/Nachteil is asked.
 */
export function registerPendingSaveKind(kind, handler) {
  kinds[kind] = handler;
}

const stored = actor => actor.getFlag('sksk', 'pendingSaves') ?? {};

/**
 * Offer a saving throw.
 * @param {string|null} [group]   Choices of one group go together: taking one withdraws the others.
 * @return {Promise<string>}   The button for the card.
 */
export async function offerPendingSave(actor, kind, data, { label, apCost = 0, group = null }) {
  const id = foundry.utils.randomID();
  await actor.setFlag('sksk', `pendingSaves.${id}`, { kind, apCost, data, ...(group ? { group } : {}) });
  return `<button type="button" class="sksk-roll-hit-eval" data-action="rollPendingSave" data-actor-uuid="${actor.uuid}" data-pending="${id}">${label}</button>`;
}

export async function clearPendingSaves(actor) {
  if (actor.getFlag('sksk', 'pendingSaves')) await actor.unsetFlag('sksk', 'pendingSaves');
}

/**
 * The click on a card button.
 * @param {string} actorUuid
 * @param {string} id
 * @param {(suggested: string|null) => Promise<string|null>} chooseMode
 */
export async function resolvePendingSave(actorUuid, id, chooseMode) {
  const actor = await fromUuid(actorUuid);
  if (!actor) return;
  if (!actor.isOwner) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
  const entry = stored(actor)[id];
  const handler = kinds[entry?.kind];
  if (!handler) return ui.notifications.warn(game.i18n.localize('SKSK.Ongoing.SaveGone'));
  const mode = handler.noMode ? 'neutral' : await chooseMode(handler.suggest(actor, entry.data));
  if (!mode) return;
  if (!stored(actor)[id]) return ui.notifications.warn(game.i18n.localize('SKSK.Ongoing.SaveGone'));

  // A free save is used up by the roll; a bought one may be tried again as long as the AP last.
  if (!entry.apCost) await actor.unsetFlag('sksk', `pendingSaves.${id}`);
  else if (game.combat?.started) {
    const points = actor.system.actionPoints.value;
    if (points < entry.apCost) return ui.notifications.warn(game.i18n.localize('SKSK.Ongoing.NoAp'));
    await actor.update({ 'system.actionPoints.value': points - entry.apCost });
  }
  // The other choices of the same group are gone with this one.
  if (entry.group) {
    for (const [other, open] of Object.entries(stored(actor))) {
      if (open.group === entry.group) await actor.unsetFlag('sksk', `pendingSaves.${other}`);
    }
  }
  const { html, done } = await handler.resolve(actor, entry.data, mode);
  if (done && entry.apCost) await actor.unsetFlag('sksk', `pendingSaves.${id}`);
  if (!html) return;
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<div class="sksk-chat-card sksk-action-card">${html}</div>`,
  });
}

/**
 * End of the turn: roll what was offered for free and not clicked, drop the rest.
 * @return {Promise<string[]>}   Sections for the turn-end card.
 */
export async function settlePendingSaves(actor) {
  const open = Object.values(stored(actor));
  await clearPendingSaves(actor);
  const sections = [];
  for (const entry of open) {
    if (entry.apCost > 0 || !kinds[entry.kind]) continue;
    const { html } = await kinds[entry.kind].resolve(actor, entry.data, null);
    if (html) sections.push(html);
  }
  return sections;
}
