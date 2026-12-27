const FLAG_SCOPE = "shadowdark-ptbr-system";
const FOCUS_FLAG = "activeFocus";
const RESOLVED_FLAG = "focusPromptResolved";

function escapeHtml(val) {
	if (globalThis.foundry?.utils?.escapeHTML) {
		return globalThis.foundry.utils.escapeHTML(String(val ?? ""));
	}
	return String(val ?? "")
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");
}

export default class FocusTrackerSD {

	static get FLAG_SCOPE() {
		return FLAG_SCOPE;
	}

	static get FOCUS_FLAG() {
		return FOCUS_FLAG;
	}

	static get RESOLVED_FLAG() {
		return RESOLVED_FLAG;
	}

	static isFocusSpell(spell) {
		return spell?.system?.duration?.type === "focus";
	}

	static getActiveFocus(actor) {
		if (!actor) return null;
		const flag = typeof actor.getFlag === "function"
			? actor.getFlag(FLAG_SCOPE, FOCUS_FLAG)
			: actor.flags?.[FLAG_SCOPE]?.[FOCUS_FLAG];
		return flag && typeof flag === "object" ? flag : null;
	}

	static getSpellDc(spell, config = {}) {
		const npcDc = Number(spell?.system?.dc ?? 0);
		if (Number.isFinite(npcDc) && npcDc > 0) return npcDc;
		const tier = Number(spell?.system?.tier ?? 0);
		if (Number.isFinite(tier) && tier > 0) return 10 + tier;
		const fallbackDc = Number(config?.mainRoll?.dc ?? 11);
		return Number.isFinite(fallbackDc) && fallbackDc > 0 ? fallbackDc : 11;
	}

	static _isResponsibleGM() {
		if (!globalThis.game?.user?.isGM) return false;
		const activeGM = globalThis.game?.users?.activeGM;
		if (activeGM) return activeGM.id === globalThis.game.user.id;
		return true;
	}

	static _shouldHandleDamageEvent(userId) {
		const activeGM = globalThis.game?.users?.activeGM;
		if (activeGM) return this._isResponsibleGM();
		return !globalThis.game?.user?.id || globalThis.game.user.id === userId;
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

	static async _waitDice3D(roll) {
		if (roll?._chatMessageId && globalThis.game?.dice3d?.waitFor3DAnimationByMessageID) {
			try {
				await globalThis.game.dice3d.waitFor3DAnimationByMessageID(roll._chatMessageId);
			}
			catch {
				// Ignore 3D dice errors and still post the result card
			}
		}
	}

	static async _markPromptResolved(promptMessage) {
		if (!promptMessage?.id && !promptMessage?.setFlag) return;
		const canUpdate = Boolean(
			globalThis.game?.user?.isGM
			|| promptMessage.isAuthor
			|| (promptMessage.author?.id && promptMessage.author.id === globalThis.game?.user?.id)
		);
		if (canUpdate && typeof promptMessage.setFlag === "function") {
			await promptMessage.setFlag(FLAG_SCOPE, RESOLVED_FLAG, true);
		}
		else if (promptMessage.id && globalThis.game?.socket?.emit) {
			globalThis.game.socket.emit("system.shadowdark-ptbr-system", {
				type: "resolveFocusPrompt",
				data: { messageId: promptMessage.id },
			});
		}
	}

	static async handleResolvePromptSocket(data = {}) {
		if (!this._isResponsibleGM()) return false;
		const messageId = data?.messageId;
		if (!messageId) return false;
		const msg = globalThis.game?.messages?.get?.(messageId);
		if (!msg || typeof msg.setFlag !== "function") return false;
		await msg.setFlag(FLAG_SCOPE, RESOLVED_FLAG, true);
		return true;
	}

	static _chatBaseData(actor) {
		const isNpc = actor?.type === "NPC";
		const whisperIds = isNpc ? this._gmWhisperIds() : [];
		return {
			speaker: globalThis.ChatMessage?.getSpeaker
				? globalThis.ChatMessage.getSpeaker({ actor })
				: { alias: actor?.name ?? "" },
			...(isNpc && whisperIds.length > 0 ? { whisper: whisperIds } : {}),
		};
	}

	static async _postCard({ actor, header, badge = "", body, variant = "turn", withButtons = false, dc = 11 }) {
		const badgeHtml = badge ? `<span class="sd-focus-badge">${escapeHtml(badge)}</span>` : "";
		let btnsHtml = "";
		if (withButtons) {
			const actorUuid = escapeHtml(actor?.uuid ?? actor?.id ?? "");
			const maintainLabel = game.i18n.format("SHADOWDARK.chat.focus.btn_maintain", { dc });
			const endLabel = game.i18n.localize("SHADOWDARK.chat.focus.btn_end");
			btnsHtml = `
		<div class="sd-focus-btns">
			<button type="button" class="sd-focus-btn is-primary" data-action="focus-maintain" data-actor-uuid="${actorUuid}">${escapeHtml(maintainLabel)}</button>
			<button type="button" class="sd-focus-btn is-secondary" data-action="focus-end" data-actor-uuid="${actorUuid}">${escapeHtml(endLabel)}</button>
		</div>`;
		}

		const content = `
<div class="shadowdark chat-card sd-focus-card is-${escapeHtml(variant)}">
	<div class="sd-focus-card-header">
		<span>${escapeHtml(header)}</span>
		${badgeHtml}
	</div>
	<div class="sd-focus-card-body">
		<p>${body}</p>${btnsHtml}
	</div>
</div>`;

		return await ChatMessage.create({
			content,
			...this._chatBaseData(actor),
		});
	}

	static async registerFocus(actor, spell, { triggeringItem = null, config = {} } = {}) {
		if (!actor || !spell) return null;
		const state = {
			spellUuid: spell.uuid,
			itemUuid: triggeringItem?.system?.isScroll ? null : (triggeringItem?.uuid ?? spell.uuid),
			spellName: spell.name ?? "",
			tier: Number(spell.system?.tier ?? 1),
			dc: this.getSpellDc(spell, config),
		};
		await actor.setFlag(FLAG_SCOPE, FOCUS_FLAG, state);
		return state;
	}

	static async onSpellCast({ actor, spell, triggeringItem = null, config = {}, roll = null } = {}) {
		if (!actor || !spell || !this.isFocusSpell(spell)) return null;

		if (roll?.success === true) {
			const state = await this.registerFocus(actor, spell, { triggeringItem, config });
			return { action: config?.cast?.focus ? "maintained" : "started", state };
		}

		if (roll && !roll.success && config?.cast?.focus) {
			await actor.unsetFlag(FLAG_SCOPE, FOCUS_FLAG);
			await this._waitDice3D(roll);

			if (!roll.criticalFailure) {
				await this._postCard({
					actor,
					header: game.i18n.localize("SHADOWDARK.chat.focus.ended_header"),
					badge: game.i18n.localize("SHADOWDARK.chat.focus.badge_failure"),
					body: game.i18n.format("SHADOWDARK.chat.focus.failed_body", {
						actor: escapeHtml(actor.name),
						spell: escapeHtml(spell.name),
					}),
					variant: "ended",
					withButtons: false,
				});
				return { action: "failed_ended" };
			}
			return { action: "critfail_ended" };
		}

		return null;
	}

	static async promptTurnStart(actor) {
		if (!this._isResponsibleGM()) return null;
		if (!actor) return null;
		const focus = this.getActiveFocus(actor);
		if (!focus) return null;

		const hp = Number(actor.system?.attributes?.hp?.value ?? 1);
		if (hp <= 0) {
			await this.endFocus(actor, { reason: "zeroHp" });
			return { action: "ended_zero_hp" };
		}

		const isNpc = actor.type === "NPC";
		const header = game.i18n.localize(
			isNpc
				? "SHADOWDARK.chat.focus.npc_header"
				: "SHADOWDARK.chat.focus.turn_header"
		);
		const body = game.i18n.format(
			isNpc
				? "SHADOWDARK.chat.focus.npc_body"
				: "SHADOWDARK.chat.focus.turn_body",
			{
				actor: escapeHtml(actor.name),
				spell: escapeHtml(focus.spellName),
				dc: focus.dc,
			}
		);

		const message = await this._postCard({
			actor,
			header,
			badge: `CD ${focus.dc}`,
			body,
			variant: isNpc ? "npc" : "turn",
			withButtons: true,
			dc: focus.dc,
		});
		return { action: "prompted", message };
	}

	static async onActorDamaged(actor, { prev, curr, userId } = {}) {
		if (!actor || !(Number(curr) < Number(prev))) return null;
		if (!this._shouldHandleDamageEvent(userId)) return null;
		const focus = this.getActiveFocus(actor);
		if (!focus) return null;

		if (Number(curr) <= 0) {
			await this.endFocus(actor, { reason: "zeroHp" });
			return { action: "ended_zero_hp" };
		}

		const damage = Number(prev) - Number(curr);
		const body = game.i18n.format("SHADOWDARK.chat.focus.damage_body", {
			actor: escapeHtml(actor.name),
			damage,
			spell: escapeHtml(focus.spellName),
			dc: focus.dc,
		});

		const message = await this._postCard({
			actor,
			header: game.i18n.localize("SHADOWDARK.chat.focus.damage_header"),
			badge: `CD ${focus.dc}`,
			body,
			variant: "damage",
			withButtons: true,
			dc: focus.dc,
		});
		return { action: "prompted", message };
	}

	static async maintainFocus(actor, { promptMessage = null } = {}) {
		if (!actor) return null;
		if (!(globalThis.game?.user?.isGM || actor.isOwner)) {
			globalThis.ui?.notifications?.warn?.(
				game.i18n.localize("SHADOWDARK.chat.focus.no_permission")
			);
			return null;
		}
		const focus = this.getActiveFocus(actor);
		if (!focus) {
			globalThis.ui?.notifications?.warn?.(
				game.i18n.localize("SHADOWDARK.chat.focus.no_active_focus")
			);
			await this._markPromptResolved(promptMessage);
			return null;
		}

		const cfg = {
			itemUuid: focus.itemUuid || undefined,
			cast: { focus: true },
		};
		await actor.system.castSpell(focus.spellUuid, cfg);

		if (cfg._rolled === true) {
			await this._markPromptResolved(promptMessage);
			return { rolled: true };
		}
		return { rolled: false };
	}

	static async endFocus(actor, { reason = "manual", promptMessage = null } = {}) {
		if (!actor) return null;
		if (reason === "manual" && !(globalThis.game?.user?.isGM || actor.isOwner)) {
			globalThis.ui?.notifications?.warn?.(
				game.i18n.localize("SHADOWDARK.chat.focus.no_permission")
			);
			return null;
		}

		const focus = this.getActiveFocus(actor);
		if (promptMessage) {
			await this._markPromptResolved(promptMessage);
		}
		if (!focus) return null;

		await actor.unsetFlag(FLAG_SCOPE, FOCUS_FLAG);

		const isZeroHp = reason === "zeroHp";
		const badge = game.i18n.localize(
			isZeroHp
				? "SHADOWDARK.chat.focus.badge_zero_hp"
				: "SHADOWDARK.chat.focus.badge_manual"
		);
		const body = game.i18n.format(
			isZeroHp
				? "SHADOWDARK.chat.focus.zero_hp_body"
				: "SHADOWDARK.chat.focus.manual_body",
			{
				actor: escapeHtml(actor.name),
				spell: escapeHtml(focus.spellName),
			}
		);

		const message = await this._postCard({
			actor,
			header: game.i18n.localize("SHADOWDARK.chat.focus.ended_header"),
			badge,
			body,
			variant: "ended",
			withButtons: false,
		});

		return { ended: true, reason, spellName: focus.spellName, message };
	}
}
