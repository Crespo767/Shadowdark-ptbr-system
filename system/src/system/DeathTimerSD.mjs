import { renderDndRollBox } from "../utils/RollBoxSD.mjs";

const FLAG_SCOPE = "shadowdark-ptbr-system";
const FLAG_KEY = "deathTimer";

function escapeHtml(val) {
	if (foundry.utils?.escapeHTML) return foundry.utils.escapeHTML(String(val ?? ""));
	return String(val ?? "")
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");
}

function roundLabel(rounds) {
	const key = rounds === 1
		? "SHADOWDARK.chat.death_timer.round_singular"
		: "SHADOWDARK.chat.death_timer.round_plural";
	return game.i18n.format(key, { rounds });
}

export default class DeathTimerSD {

	static getState(actor) {
		return actor?.getFlag?.(FLAG_SCOPE, FLAG_KEY) ?? null;
	}

	static _findActorCombatants(actor) {
		const combats = game.combats ?? [];
		const matches = [];
		for (const combat of combats) {
			for (const combatant of (combat.combatants ?? [])) {
				const combatantActor = combatant.actor;
				if (!combatantActor) continue;
				if (combatantActor === actor || combatantActor.id === actor.id || combatantActor.uuid === actor.uuid) {
					matches.push(combatant);
				}
			}
		}
		return matches;
	}

	static _buildActionButtons(actor) {
		const uuid = escapeHtml(actor.uuid ?? actor.id ?? "");
		const rollLabel = escapeHtml(game.i18n.localize("SHADOWDARK.chat.death_timer.btn_roll_d20"));
		const stabilizeLabel = escapeHtml(game.i18n.localize("SHADOWDARK.chat.death_timer.btn_stabilize"));
		return `
			<div class="sd-death-card-btns">
				<button type="button" class="sd-death-btn" data-action="death-timer-roll" data-actor-uuid="${uuid}">
					${rollLabel}
				</button>
				<button type="button" class="sd-death-btn is-secondary" data-action="death-timer-stabilize" data-actor-uuid="${uuid}">
					${stabilizeLabel}
				</button>
			</div>
		`;
	}

	static async _postCard({ actor, header, badge = "", rollBoxHtml = "", body, variant = "dying", buttons = false, rolls = [] }) {
		const badgeHtml = badge ? `<span class="sd-death-badge">${escapeHtml(badge)}</span>` : "";
		const buttonsHtml = buttons ? this._buildActionButtons(actor) : "";
		const content = `
			<div class="sd-death-card is-${variant}">
				<div class="sd-death-card-hdr">
					<span>${escapeHtml(header)}</span>
					${badgeHtml}
				</div>
				<div class="sd-death-card-body">
					${rollBoxHtml}
					<p>${body}</p>
					${buttonsHtml}
				</div>
			</div>
		`;
		const messageData = {
			speaker: ChatMessage.getSpeaker({ actor }),
			content,
		};
		if (rolls.length > 0) messageData.rolls = rolls;
		return ChatMessage.create(messageData);
	}

	/**
	 * Evaluates a Roll and plays the 3D dice animation (Dice So Nice!) when
	 * available BEFORE the single result card is posted, without creating a
	 * second raw roll message in chat.
	 * @param {Roll} roll
	 * @returns {Promise<Roll>}
	 */
	static async _rollAndWait(roll) {
		await roll.evaluate();
		if (globalThis.game?.dice3d?.showForRoll) {
			try {
				await globalThis.game.dice3d.showForRoll(roll, game.user, true);
			}
			catch {
				// Ignore 3D dice errors and still post the result card
			}
		}
		else {
			globalThis.shadowdark?.utils?.diceSound?.(true);
		}
		return roll;
	}

	/**
	 * Starts the official Shadowdark Death Timer (1d4 + CON mod, minimum 1 round)
	 * when a Player drops to 0 HP.
	 * @param {Actor} actor
	 * @returns {Promise<object|null>}
	 */
	static async startTimer(actor) {
		if (!actor || actor.type !== "Player") return null;

		const existing = this.getState(actor);
		if (existing?.status === "dying" && Number(existing.rounds) > 0) {
			return existing;
		}

		const conMod = Number(actor.system?.abilities?.con?.mod ?? 0);
		const roll = new Roll("1d4 + @con", { con: conMod });
		await this._rollAndWait(
			roll,
			actor,
			game.i18n.localize("SHADOWDARK.chat.death_timer.roll_flavor_start")
		);
		const rounds = Math.max(1, Number(roll.total ?? 1));

		const state = {
			status: "dying",
			rounds,
			initial: rounds,
		};

		await actor.setFlag(FLAG_SCOPE, FLAG_KEY, state);

		if (typeof actor.toggleStatusEffect === "function") {
			await actor.toggleStatusEffect("unconscious", { active: true, overlay: true });
		}

		const label = roundLabel(rounds);
		const startFormula = conMod === 0
			? "1d4"
			: (conMod > 0 ? `1d4 + ${conMod}` : `1d4 - ${Math.abs(conMod)}`);
		const body = escapeHtml(
			game.i18n.format("SHADOWDARK.chat.death_timer.started_body", {
				name: actor.name,
				rounds: label,
				con: conMod >= 0 ? `+${conMod}` : `${conMod}`,
			})
		);

		await this._postCard({
			actor,
			header: game.i18n.localize("SHADOWDARK.chat.death_timer.title"),
			rollBoxHtml: renderDndRollBox({
				formula: startFormula,
				total: rounds,
				state: "failure",
			}),
			body,
			variant: "dying",
			buttons: true,
		});

		return state;
	}

	/**
	 * Decrements a dying Player's Death Timer at the start of their turn in Combat.
	 * @param {Actor} actor
	 * @returns {Promise<object|null>}
	 */
	static async tickTurn(actor) {
		if (!actor || actor.type !== "Player") return null;

		const state = this.getState(actor);
		if (state?.status !== "dying") return null;

		const nextRounds = Math.max(0, Number(state.rounds ?? 1) - 1);

		if (nextRounds <= 0) {
			const deadState = {
				status: "dead",
				rounds: 0,
				initial: Number(state.initial ?? 1),
			};
			await actor.setFlag(FLAG_SCOPE, FLAG_KEY, deadState);

			if (typeof actor.toggleStatusEffect === "function") {
				await actor.toggleStatusEffect("dead", { active: true, overlay: true });
			}
			for (const combatant of this._findActorCombatants(actor)) {
				await combatant.update({ defeated: true });
			}

			await this._postCard({
				actor,
				header: game.i18n.localize("SHADOWDARK.chat.death_timer.died_title"),
				body: escapeHtml(game.i18n.format("SHADOWDARK.chat.death_timer.died", { name: actor.name })),
				variant: "dead",
				buttons: false,
			});

			return deadState;
		}

		const nextState = {
			status: "dying",
			rounds: nextRounds,
			initial: Number(state.initial ?? nextRounds),
		};
		await actor.setFlag(FLAG_SCOPE, FLAG_KEY, nextState);

		const label = roundLabel(nextRounds);
		await this._postCard({
			actor,
			header: game.i18n.localize("SHADOWDARK.chat.death_timer.turn_title"),
			body: escapeHtml(
				game.i18n.format("SHADOWDARK.chat.death_timer.turn_body", {
					name: actor.name,
					rounds: label,
				})
			),
			variant: "dying",
			buttons: true,
		});

		return nextState;
	}

	/**
	 * Rolls the dying Player's d20 recovery check. Natural 20 restores 1 HP immediately.
	 * @param {Actor} actor
	 * @returns {Promise<{ roll: Roll, revived: boolean }|null>}
	 */
	static async rollDeathSave(actor) {
		const state = this.getState(actor);
		if (!actor || state?.status !== "dying") {
			ui.notifications?.warn?.(game.i18n.localize("SHADOWDARK.chat.death_timer.not_dying"));
			return null;
		}

		const roll = new Roll("1d20");
		await this._rollAndWait(
			roll,
			actor,
			game.i18n.localize("SHADOWDARK.chat.death_timer.roll_flavor_save")
		);
		const total = Number(roll.total ?? 0);

		if (total === 20) {
			await actor.update({ "system.attributes.hp.value": 1 });
			await this._postCard({
				actor,
				header: game.i18n.localize("SHADOWDARK.chat.death_timer.nat20_title"),
				rollBoxHtml: renderDndRollBox({
					formula: "1d20",
					total: 20,
					state: "success",
					critical: true,
				}),
				body: escapeHtml(game.i18n.format("SHADOWDARK.chat.death_timer.nat20_body", { name: actor.name })),
				variant: "success",
				buttons: false,
			});
			return { roll, revived: true };
		}

		const label = roundLabel(Number(state.rounds ?? 1));
		await this._postCard({
			actor,
			header: game.i18n.localize("SHADOWDARK.chat.death_timer.save_fail_title"),
			rollBoxHtml: renderDndRollBox({
				formula: "1d20",
				total,
				state: "failure",
				critical: total === 1,
			}),
			body: escapeHtml(
				game.i18n.format("SHADOWDARK.chat.death_timer.save_fail_body", {
					name: actor.name,
					total,
					rounds: label,
				})
			),
			variant: "dying",
			buttons: false,
		});

		return { roll, revived: false };
	}

	/**
	 * Rolls INT DC 15 to stabilize a dying Player at 0 HP.
	 * @param {Actor} targetActor
	 * @param {Actor|null} [helperActor=null]
	 * @returns {Promise<{ roll: Roll, stabilized: boolean }|null>}
	 */
	static _formatStabilizeBody(targetActor, helperName, total, stabilized) {
		const targetName = String(targetActor?.name ?? "").trim();
		const isSelf = !helperName || String(helperName).trim() === targetName;
		const key = stabilized
			? (isSelf
				? "SHADOWDARK.chat.death_timer.stabilized_body_self"
				: "SHADOWDARK.chat.death_timer.stabilized_body")
			: (isSelf
				? "SHADOWDARK.chat.death_timer.stabilize_fail_body_self"
				: "SHADOWDARK.chat.death_timer.stabilize_fail_body");
		return escapeHtml(game.i18n.format(key, {
			helper: helperName,
			name: targetActor.name,
			total,
		}));
	}

	static async applyStabilized(targetActor, { helperName, total, initial, formula = "1d20 · CD 15", critical = false } = {}) {
		const state = this.getState(targetActor);
		if (!targetActor || state?.status !== "dying") return false;

		await targetActor.setFlag(FLAG_SCOPE, FLAG_KEY, {
			status: "stabilized",
			rounds: 0,
			initial: Number(initial ?? state.initial ?? 1),
		});

		await this._postCard({
			actor: targetActor,
			header: game.i18n.localize("SHADOWDARK.chat.death_timer.stabilized_title"),
			rollBoxHtml: renderDndRollBox({
				formula,
				total,
				state: "success",
				critical: Boolean(critical),
			}),
			body: this._formatStabilizeBody(targetActor, helperName, total, true),
			variant: "stable",
			buttons: false,
		});

		return true;
	}

	static async handleStabilizeSocket(payload = {}) {
		const targetActor = payload.targetActorUuid
			? await fromUuid(payload.targetActorUuid)
			: null;
		if (!targetActor) return false;
		return await this.applyStabilized(targetActor, payload);
	}

	static async rollStabilize(targetActor, helperActor = null) {
		const state = this.getState(targetActor);
		if (!targetActor || state?.status !== "dying") {
			ui.notifications?.warn?.(game.i18n.localize("SHADOWDARK.chat.death_timer.not_dying"));
			return null;
		}

		const isSameActor = (a, b) => Boolean(a && b && (a === b || (a.id && b.id && a.id === b.id) || (a.uuid && b.uuid && a.uuid === b.uuid)));
		let helper = null;

		if (helperActor) {
			if (isSameActor(helperActor, targetActor)) {
				ui.notifications?.warn?.(
					game.i18n.localize("SHADOWDARK.chat.death_timer.cannot_self_stabilize")
				);
				return null;
			}
			helper = helperActor;
		}
		else {
			const controlledActors = (globalThis.canvas?.tokens?.controlled ?? [])
				.map(t => t?.actor)
				.filter(Boolean);
			const otherControlled = controlledActors.find(a => !isSameActor(a, targetActor));
			const hasSelfControlled = controlledActors.some(a => isSameActor(a, targetActor));

			if (otherControlled) {
				helper = otherControlled;
			}
			else if (hasSelfControlled) {
				if (game.user?.isGM) {
					ui.notifications?.warn?.(
						game.i18n.format("SHADOWDARK.chat.death_timer.select_ally_token", { name: targetActor.name })
					);
				}
				else {
					ui.notifications?.warn?.(
						game.i18n.localize("SHADOWDARK.chat.death_timer.cannot_self_stabilize")
					);
				}
				return null;
			}
			else if (game.user?.character) {
				if (isSameActor(game.user.character, targetActor)) {
					if (!game.user?.isGM) {
						ui.notifications?.warn?.(
							game.i18n.localize("SHADOWDARK.chat.death_timer.cannot_self_stabilize")
						);
						return null;
					}
				}
				else {
					helper = game.user.character;
				}
			}
		}

		const helperName = helper?.name ?? game.i18n.localize("SHADOWDARK.chat.death_timer.default_helper");
		const intMod = Number(helper?.system?.abilities?.int?.mod ?? 0);

		const roll = new Roll("1d20 + @int", { int: intMod });
		await this._rollAndWait(
			roll,
			helper ?? targetActor,
			game.i18n.format("SHADOWDARK.chat.death_timer.roll_flavor_stabilize", { name: targetActor.name })
		);
		const total = Number(roll.total ?? 0);
		const d20Total = Number(roll.dice?.[0]?.total ?? (total - intMod));
		const stabilizeFormula = intMod === 0
			? "1d20 · CD 15"
			: (intMod > 0 ? `1d20 + ${intMod} · CD 15` : `1d20 - ${Math.abs(intMod)} · CD 15`);

		if (total >= 15) {
			if (targetActor.isOwner || game.user?.isGM) {
				await this.applyStabilized(targetActor, {
					helperName,
					total,
					initial: state.initial,
					formula: stabilizeFormula,
					critical: d20Total === 20,
				});
			}
			else {
				const hasActiveGM = Boolean(
					game.users?.activeGM ?? game.users?.some?.(u => u.isGM && u.active)
				);
				if (hasActiveGM && typeof game.socket?.emit === "function") {
					game.socket.emit("system.shadowdark-ptbr-system", {
						type: "deathTimerStabilize",
						payload: {
							targetActorUuid: targetActor.uuid,
							helperName,
							total,
							initial: Number(state.initial ?? 1),
							formula: stabilizeFormula,
							critical: d20Total === 20,
						},
					});
				}
				else {
					ui.notifications?.warn?.(
						game.i18n.localize("SHADOWDARK.chat.death_timer.stabilize_no_gm")
					);
					await this._postCard({
						actor: targetActor,
						header: game.i18n.localize("SHADOWDARK.chat.death_timer.stabilized_title"),
						rollBoxHtml: renderDndRollBox({
							formula: stabilizeFormula,
							total,
							state: "success",
							critical: d20Total === 20,
						}),
						body: this._formatStabilizeBody(targetActor, helperName, total, true),
						variant: "stable",
						buttons: false,
					});
				}
			}

			return { roll, stabilized: true };
		}

		await this._postCard({
			actor: targetActor,
			header: game.i18n.localize("SHADOWDARK.chat.death_timer.stabilize_fail_title"),
			rollBoxHtml: renderDndRollBox({
				formula: stabilizeFormula,
				total,
				state: "failure",
				critical: d20Total === 1,
			}),
			body: this._formatStabilizeBody(targetActor, helperName, total, false),
			variant: "dying",
			buttons: false,
		});

		return { roll, stabilized: false };
	}

	/**
	 * Clears the Death Timer and related status effects when a Player recovers above 0 HP.
	 * @param {Actor} actor
	 * @returns {Promise<boolean>}
	 */
	static async clearTimer(actor) {
		if (!actor) return false;
		const existing = this.getState(actor);
		if (!existing) return false;

		if (typeof actor.unsetFlag === "function") {
			await actor.unsetFlag(FLAG_SCOPE, FLAG_KEY);
		}
		else {
			await actor.update({ [`flags.${FLAG_SCOPE}.-=${FLAG_KEY}`]: null });
		}

		if (typeof actor.toggleStatusEffect === "function") {
			await actor.toggleStatusEffect("unconscious", { active: false });
			await actor.toggleStatusEffect("dead", { active: false });
		}
		for (const combatant of this._findActorCombatants(actor)) {
			if (combatant.defeated) {
				await combatant.update({ defeated: false });
			}
		}

		return true;
	}
}
