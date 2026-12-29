import { renderDndRollBox } from "../utils/RollBoxSD.mjs";

const FLAG_SCOPE = "shadowdark-ptbr-system";
const SOLO_FLAG = "moraleChecked";
const GROUP_FLAG = "groupMoraleChecked";
const RESOLVED_FLAG = "moraleResolved";
const MORALE_DC = 15;

function escapeHtml(val) {
	if (foundry.utils?.escapeHTML) return foundry.utils.escapeHTML(String(val ?? ""));
	return String(val ?? "")
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");
}

function formatSignedMod(mod) {
	const n = Number(mod ?? 0);
	return n >= 0 ? `+${n}` : `${n}`;
}

export default class MoraleCheckSD {

	static get FLAG_SCOPE() {
		return FLAG_SCOPE;
	}

	static get SOLO_FLAG() {
		return SOLO_FLAG;
	}

	static get GROUP_FLAG() {
		return GROUP_FLAG;
	}

	static get RESOLVED_FLAG() {
		return RESOLVED_FLAG;
	}

	static get MORALE_DC() {
		return MORALE_DC;
	}

	static _isResponsibleGM() {
		if (!globalThis.game?.user?.isGM) return false;
		const activeGM = globalThis.game?.users?.activeGM;
		if (activeGM) return activeGM.id === globalThis.game.user.id;
		return true;
	}

	static _gmWhisperIds() {
		if (typeof globalThis.ChatMessage?.getWhisperRecipients === "function") {
			const recipients = globalThis.ChatMessage.getWhisperRecipients("GM");
			if (Array.isArray(recipients) && recipients.length > 0) {
				return recipients.map(u => u.id).filter(Boolean);
			}
		}
		const users = Array.from(globalThis.game?.users ?? []);
		return users.filter(u => u?.isGM && u.id).map(u => u.id);
	}

	static _findCombatForNpc(actor) {
		if (!actor) return null;
		const combats = Array.from(globalThis.game?.combats ?? []);
		for (const combat of combats) {
			const combatants = Array.from(combat?.combatants ?? []);
			const found = combatants.some(c => {
				if (actor.isToken && actor.token?.id) {
					return c.tokenId === actor.token.id;
				}
				return c.actor === actor || (actor.id && c.actorId === actor.id);
			});
			if (found) return combat;
		}
		return null;
	}

	static _getNpcCombatants(combat) {
		return Array.from(combat?.combatants ?? []).filter(c => c?.actor?.type === "NPC");
	}

	static _isCombatantDefeated(combatant) {
		if (combatant?.defeated) return true;
		const hp = Number(combatant?.actor?.system?.attributes?.hp?.value ?? 1);
		return hp <= 0;
	}

	static _selectGroupLeader(livingCombatants) {
		if (!Array.isArray(livingCombatants) || livingCombatants.length === 0) return null;
		return [...livingCombatants].sort((a, b) => {
			const lvlA = Number(a.actor?.system?.level?.value ?? 0);
			const lvlB = Number(b.actor?.system?.level?.value ?? 0);
			if (lvlB !== lvlA) return lvlB - lvlA;
			const wisA = Number(a.actor?.system?.abilities?.wis?.mod ?? 0);
			const wisB = Number(b.actor?.system?.abilities?.wis?.mod ?? 0);
			return wisB - wisA;
		})[0];
	}

	static async _rollAndWait(roll) {
		await roll.evaluate();
		const whisperIds = this._gmWhisperIds();
		if (globalThis.game?.dice3d?.showForRoll) {
			try {
				await globalThis.game.dice3d.showForRoll(roll, game.user, false, whisperIds.length > 0 ? whisperIds : null);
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

	static async _postWhisperCard({ actor, header, badge = "", rollBoxHtml = "", body, variant = "prompt", buttons = false, mode = "solo" }) {
		const badgeHtml = badge ? `<span class="sd-morale-badge">${escapeHtml(badge)}</span>` : "";
		let buttonsHtml = "";
		if (buttons) {
			const uuid = escapeHtml(actor?.uuid ?? actor?.id ?? "");
			const rollLabel = escapeHtml(game.i18n.localize("SHADOWDARK.chat.morale.btn_roll"));
			const ignoreLabel = escapeHtml(game.i18n.localize("SHADOWDARK.chat.morale.btn_ignore"));
			buttonsHtml = `
				<div class="sd-morale-btns">
					<button type="button" class="sd-morale-btn" data-action="morale-roll" data-actor-uuid="${uuid}" data-morale-mode="${escapeHtml(mode)}">
						${rollLabel}
					</button>
					<button type="button" class="sd-morale-btn is-secondary" data-action="morale-ignore" data-actor-uuid="${uuid}" data-morale-mode="${escapeHtml(mode)}">
						${ignoreLabel}
					</button>
				</div>
			`;
		}

		const content = `
			<div class="sd-morale-card is-${variant}">
				<div class="sd-morale-card-hdr">
					<span>${escapeHtml(header)}</span>
					${badgeHtml}
				</div>
				<div class="sd-morale-card-body">
					${rollBoxHtml}
					<p>${body}</p>
					${buttonsHtml}
				</div>
			</div>
		`;

		const whisper = this._gmWhisperIds();
		const messageData = {
			speaker: actor ? ChatMessage.getSpeaker({ actor }) : {},
			content,
		};
		if (whisper.length > 0) messageData.whisper = whisper;
		return ChatMessage.create(messageData);
	}

	static async onNpcHpChanged(actor, { prev, curr } = {}) {
		if (!actor || actor.type !== "NPC" || !this._isResponsibleGM()) return false;
		if (curr <= 0 && prev > 0) {
			const combat = this._findCombatForNpc(actor);
			if (combat) return await this.checkGroupTrigger(combat);
			return false;
		}
		return await this.checkSoloTrigger(actor, { prev, curr });
	}

	static async checkSoloTrigger(actor, { prev, curr } = {}) {
		if (!actor || actor.type !== "NPC" || !this._isResponsibleGM()) return false;

		const maxHp = Number(actor.system?.attributes?.hp?.max ?? 0);
		if (maxHp <= 0) return false;

		const alreadyChecked = Boolean(
			typeof actor.getFlag === "function"
				? actor.getFlag(FLAG_SCOPE, SOLO_FLAG)
				: actor.flags?.[FLAG_SCOPE]?.[SOLO_FLAG]
		);

		if (curr >= maxHp) {
			if (alreadyChecked) {
				if (typeof actor.unsetFlag === "function") {
					await actor.unsetFlag(FLAG_SCOPE, SOLO_FLAG);
				}
				else {
					await actor.update?.({ [`flags.${FLAG_SCOPE}.-=${SOLO_FLAG}`]: null });
				}
			}
			return false;
		}

		// When in combat with 2+ NPCs, group morale rules apply instead of solo 50% HP
		const combat = this._findCombatForNpc(actor);
		if (combat && this._getNpcCombatants(combat).length >= 2) {
			return false;
		}

		if (!(prev > maxHp / 2 && curr > 0 && curr <= maxHp / 2)) return false;
		if (alreadyChecked) return false;

		if (typeof actor.setFlag === "function") {
			await actor.setFlag(FLAG_SCOPE, SOLO_FLAG, true);
		}
		else {
			await actor.update?.({ [`flags.${FLAG_SCOPE}.${SOLO_FLAG}`]: true });
		}

		const wisMod = formatSignedMod(actor.system?.abilities?.wis?.mod ?? 0);
		const body = escapeHtml(
			game.i18n.format("SHADOWDARK.chat.morale.solo_prompt", {
				name: actor.name,
				hp: curr,
				maxHp,
				wis: wisMod,
				dc: MORALE_DC,
			})
		);

		await this._postWhisperCard({
			actor,
			header: game.i18n.localize("SHADOWDARK.chat.morale.solo_title"),
			body,
			variant: "prompt",
			buttons: true,
			mode: "solo",
		});

		return true;
	}

	static async checkGroupTrigger(combat) {
		if (!combat || !this._isResponsibleGM()) return false;

		const alreadyChecked = Boolean(
			typeof combat.getFlag === "function"
				? combat.getFlag(FLAG_SCOPE, GROUP_FLAG)
				: combat.flags?.[FLAG_SCOPE]?.[GROUP_FLAG]
		);
		if (alreadyChecked) return false;

		const npcs = this._getNpcCombatants(combat);
		if (npcs.length < 2) return false;

		const defeated = npcs.filter(c => this._isCombatantDefeated(c));
		const living = npcs.filter(c => !this._isCombatantDefeated(c));
		if (living.length === 0) return false;
		if (defeated.length < Math.ceil(npcs.length / 2)) return false;

		const leader = this._selectGroupLeader(living)?.actor;
		if (!leader) return false;

		if (typeof combat.setFlag === "function") {
			await combat.setFlag(FLAG_SCOPE, GROUP_FLAG, true);
		}
		else {
			await combat.update?.({ [`flags.${FLAG_SCOPE}.${GROUP_FLAG}`]: true });
		}

		const wisMod = formatSignedMod(leader.system?.abilities?.wis?.mod ?? 0);
		const level = Number(leader.system?.level?.value ?? 1);
		const body = escapeHtml(
			game.i18n.format("SHADOWDARK.chat.morale.group_prompt", {
				defeated: defeated.length,
				total: npcs.length,
				leader: leader.name,
				level,
				wis: wisMod,
				dc: MORALE_DC,
			})
		);

		await this._postWhisperCard({
			actor: leader,
			header: game.i18n.localize("SHADOWDARK.chat.morale.group_title"),
			body,
			variant: "prompt",
			buttons: true,
			mode: "group",
		});

		return true;
	}

	static async rollMorale(actor, { mode = "solo", promptMessage = null } = {}) {
		if (!globalThis.game?.user?.isGM || !actor) return null;

		const wisMod = Number(actor.system?.abilities?.wis?.mod ?? 0);
		const formula = wisMod === 0 ? "1d20" : (wisMod > 0 ? `1d20 + ${wisMod}` : `1d20 - ${Math.abs(wisMod)}`);
		const roll = new Roll(formula);
		await this._rollAndWait(roll);

		const total = Number(roll.total ?? 0);
		const d20Total = Number(roll.dice?.[0]?.total ?? (total - wisMod));
		const success = d20Total === 20 ? true : (d20Total === 1 ? false : total >= MORALE_DC);

		if (promptMessage && typeof promptMessage.setFlag === "function") {
			await promptMessage.setFlag(FLAG_SCOPE, RESOLVED_FLAG, true);
		}

		const isGroup = mode === "group";
		const headerKey = success
			? (isGroup ? "SHADOWDARK.chat.morale.hold_title_group" : "SHADOWDARK.chat.morale.hold_title")
			: (isGroup ? "SHADOWDARK.chat.morale.flee_title_group" : "SHADOWDARK.chat.morale.flee_title");
		const bodyKey = success
			? (isGroup ? "SHADOWDARK.chat.morale.hold_body_group" : "SHADOWDARK.chat.morale.hold_body")
			: (isGroup ? "SHADOWDARK.chat.morale.flee_body_group" : "SHADOWDARK.chat.morale.flee_body");

		const body = escapeHtml(
			game.i18n.format(bodyKey, {
				name: actor.name,
				total,
				formula,
				dc: MORALE_DC,
			})
		);

		const rollBoxHtml = renderDndRollBox({
			formula: `${formula} · CD ${MORALE_DC}`,
			total,
			state: success ? "success" : "failure",
			critical: d20Total === 20 || d20Total === 1,
		});

		await this._postWhisperCard({
			actor,
			header: game.i18n.localize(headerKey),
			rollBoxHtml,
			body,
			variant: success ? "hold" : "flee",
			buttons: false,
			mode,
		});

		return { roll, total, success, mode };
	}

	static async ignoreMorale(actor, { mode = "solo", promptMessage = null } = {}) {
		if (!globalThis.game?.user?.isGM) return false;

		if (promptMessage && typeof promptMessage.setFlag === "function") {
			await promptMessage.setFlag(FLAG_SCOPE, RESOLVED_FLAG, true);
		}

		const isGroup = mode === "group";
		const headerKey = isGroup ? "SHADOWDARK.chat.morale.ignored_title_group" : "SHADOWDARK.chat.morale.ignored_title";
		const body = isGroup
			? escapeHtml(game.i18n.localize("SHADOWDARK.chat.morale.ignored_body_group"))
			: escapeHtml(game.i18n.format("SHADOWDARK.chat.morale.ignored_body", { name: actor?.name ?? "" }));

		await this._postWhisperCard({
			actor,
			header: game.i18n.localize(headerKey),
			badge: game.i18n.localize("SHADOWDARK.chat.morale.ignored_badge"),
			body,
			variant: "ignored",
			buttons: false,
			mode,
		});

		return true;
	}
}
