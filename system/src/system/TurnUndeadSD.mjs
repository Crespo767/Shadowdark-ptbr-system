function normalizeName(str) {
	return String(str ?? "")
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.trim()
		.toLowerCase();
}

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

export default class TurnUndeadSD {

	static isTurnSpell(spell) {
		if (!spell) return false;
		const orig = normalizeName(spell.flags?.["shadowdark-ptbr-system"]?.originalName ?? "");
		if (orig === "turn undead" || orig === "turn unholy") return true;
		const name = normalizeName(spell.name ?? "");
		return /\bexpulsar\s+(mortos-vivos|profano)\b|\bturn\s+(undead|unholy)\b/i.test(name);
	}

	static getDisplaySpellName(spellOrName) {
		const raw = typeof spellOrName === "string"
			? spellOrName
			: (spellOrName?.name ?? "");
		const norm = normalizeName(raw);
		if (norm === "turn undead") {
			return game.i18n.localize("SHADOWDARK.chat.turn_undead.default_title");
		}
		if (norm === "turn unholy") {
			return game.i18n.localize("SHADOWDARK.chat.turn_undead.unholy_title");
		}
		return raw || game.i18n.localize("SHADOWDARK.chat.turn_undead.default_title");
	}

	static evaluateSave({ total, dc, npcLevel, casterLevel }) {
		const t = Number(total ?? 0);
		const targetDc = Number(dc ?? 11);
		const nLvl = Number(npcLevel ?? 0);
		const cLvl = Number(casterLevel ?? 1);
		if (t >= targetDc) return { outcome: "resist", cls: "is-resist" };
		if (targetDc - t >= 10 && nLvl <= cLvl) {
			return { outcome: "destroyed", cls: "is-destroyed" };
		}
		return { outcome: "flee", cls: "is-flee" };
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

	static async _waitDice3D(roll) {
		if (roll?._chatMessageId && globalThis.game?.dice3d?.waitFor3DAnimationByMessageID) {
			try {
				await globalThis.game.dice3d.waitFor3DAnimationByMessageID(roll._chatMessageId);
			}
			catch {
				// Ignore 3D dice errors and still post the prompt card
			}
		}
	}

	static async _showDice3D(rolls) {
		const list = (Array.isArray(rolls) ? rolls : [rolls]).filter(Boolean);
		if (list.length === 0) return;
		if (globalThis.game?.dice3d?.showForRoll) {
			const gmIds = this._gmWhisperIds();
			const recipients = gmIds.length ? gmIds : null;
			await Promise.all(
				list.map(async roll => {
					try {
						await globalThis.game.dice3d.showForRoll(roll, game.user, false, recipients);
					}
					catch {
						// Ignore 3D dice errors and still post the result card
					}
				})
			);
		}
		else {
			globalThis.shadowdark?.utils?.diceSound?.(true);
		}
	}

	static _collectTargets(tokensOverride = null) {
		if (Array.isArray(tokensOverride)) {
			return tokensOverride.filter(t => t?.actor?.type === "NPC");
		}
		const controlled = Array.from(globalThis.canvas?.tokens?.controlled ?? [])
			.filter(t => t?.actor?.type === "NPC");
		if (controlled.length > 0) return controlled;
		return Array.from(globalThis.game?.user?.targets ?? [])
			.filter(t => t?.actor?.type === "NPC");
	}

	static _isUnholySpell(spell) {
		if (!spell) return false;
		const orig = normalizeName(spell.flags?.["shadowdark-ptbr-system"]?.originalName ?? "");
		if (orig === "turn unholy") return true;
		const name = normalizeName(spell.name ?? "");
		return /\bexpulsar\s+profano\b|\bturn\s+unholy\b/i.test(name);
	}

	static async onSpellCast({ actor, spell, config = null, roll } = {}) {
		if (!actor || !spell || !roll || !this.isTurnSpell(spell)) return null;
		await this._waitDice3D(roll);

		const total = Number(roll.total ?? 0);
		const castDc = Number(
			config?.target ?? roll?.target ?? (10 + Number(spell.system?.tier ?? 1))
		);
		const gmIds = this._gmWhisperIds();
		const displaySpellName = this.getDisplaySpellName(spell);
		const header = escapeHtml(displaySpellName);
		const casterName = escapeHtml(actor.name ?? "");
		const isUnholy = this._isUnholySpell(spell);

		if (!roll.success) {
			const failKey = isUnholy
				? "SHADOWDARK.chat.turn_undead.fail_body_unholy"
				: "SHADOWDARK.chat.turn_undead.fail_body";
			const body = game.i18n.format(failKey, {
				name: casterName,
				total,
				castDc,
			});

			const content = `
<div class="shadowdark chat-card sd-turn-card is-fail">
	<div class="sd-turn-card-header">
		<span>${header}</span>
	</div>
	<div class="sd-turn-card-body">
		<p>${body}</p>
	</div>
</div>`;

			const message = await ChatMessage.create({
				content,
				...(gmIds.length > 0 ? { whisper: gmIds } : {}),
			});
			return { success: false, total, castDc, message };
		}

		const dc = total || 11;
		const casterLevel = Number(actor.system?.level?.value ?? 1);
		const fleeMax = Math.max(0, dc - 1);
		const destroyMax = Math.max(0, dc - 10);

		const promptKey = isUnholy
			? "SHADOWDARK.chat.turn_undead.prompt_body_unholy"
			: "SHADOWDARK.chat.turn_undead.prompt_body";
		const body = game.i18n.format(promptKey, {
			name: casterName,
			total: dc,
			castDc,
			dc,
		});
		const fleeCond = game.i18n.format("SHADOWDARK.chat.turn_undead.rule_flee_cond", {
			max: fleeMax,
		});
		const fleeEffect = game.i18n.localize("SHADOWDARK.chat.turn_undead.rule_flee_effect");
		const destroyCond = game.i18n.format("SHADOWDARK.chat.turn_undead.rule_destroy_cond", {
			max: destroyMax,
		});
		const destroyEffect = game.i18n.localize("SHADOWDARK.chat.turn_undead.rule_destroy_effect");
		const btnLabel = game.i18n.localize("SHADOWDARK.chat.turn_undead.btn_roll");

		const content = `
<div class="shadowdark chat-card sd-turn-card is-prompt">
	<div class="sd-turn-card-header">
		<span>${header}</span>
	</div>
	<div class="sd-turn-card-body">
		<p>${body}</p>
		<div class="sd-turn-rules">
			<div class="sd-turn-rule-row">
				<span class="sd-turn-rule-cond">${escapeHtml(fleeCond)}</span>
				<strong class="sd-turn-rule-flee">${escapeHtml(fleeEffect)}</strong>
			</div>
			<div class="sd-turn-rule-row">
				<span class="sd-turn-rule-cond">${escapeHtml(destroyCond)}</span>
				<strong class="sd-turn-rule-destroy">${escapeHtml(destroyEffect)}</strong>
			</div>
		</div>
		<button
			type="button"
			class="sd-turn-btn"
			data-action="turn-undead-roll"
			data-dc="${dc}"
			data-caster-level="${casterLevel}"
			data-spell-name="${escapeHtml(displaySpellName)}"
		>${escapeHtml(btnLabel)}</button>
	</div>
</div>`;

		const message = await ChatMessage.create({
			content,
			...(gmIds.length > 0 ? { whisper: gmIds } : {}),
		});
		return { success: true, dc, castDc, casterLevel, message };
	}

	static async rollSaves({ dc, casterLevel, spellName = "", tokens = null } = {}) {
		if (!globalThis.game?.user?.isGM) {
			globalThis.ui?.notifications?.error?.(
				game.i18n.localize("SHADOWDARK.error.general.gm_required")
			);
			return null;
		}

		const targets = this._collectTargets(tokens);
		if (targets.length === 0) {
			globalThis.ui?.notifications?.warn?.(
				game.i18n.localize("SHADOWDARK.chat.turn_undead.no_targets")
			);
			return null;
		}

		const rollEntries = await Promise.all(targets.map(async token => {
			const actor = token.actor;
			const cha = Number(actor.system?.abilities?.cha?.mod ?? 0);
			const roll = new Roll(cha === 0 ? "1d20" : "1d20 + @cha", cha === 0 ? {} : { cha });
			await roll.evaluate();
			return {
				name: token.name || actor.name || "",
				npcLevel: Number(actor.system?.level?.value ?? 0),
				cha,
				roll,
			};
		}));

		await this._showDice3D(rollEntries.map(e => e.roll));

		const results = rollEntries.map(e => {
			const total = Number(e.roll.total ?? 0);
			const evalRes = this.evaluateSave({ total, dc, npcLevel: e.npcLevel, casterLevel });
			return {
				name: e.name,
				npcLevel: e.npcLevel,
				total,
				outcome: evalRes.outcome,
				cls: evalRes.cls,
			};
		});

		const targetDc = Number(dc);
		const rowsHtml = results.map(r => {
			const badgeLabel = game.i18n.localize(`SHADOWDARK.chat.turn_undead.outcome_${r.outcome}`);
			const metaLabel = game.i18n.format("SHADOWDARK.chat.turn_undead.target_meta", {
				level: r.npcLevel,
				total: r.total,
				dc: targetDc,
			});
			return `<div class="sd-turn-row"><div class="sd-turn-target"><strong class="sd-turn-name">${escapeHtml(r.name)}</strong><span class="sd-turn-meta">${escapeHtml(metaLabel)}</span></div><span class="sd-turn-outcome ${r.cls}">${escapeHtml(badgeLabel)}</span></div>`;
		}).join("");

		const header = this.getDisplaySpellName(spellName);
		const gmIds = this._gmWhisperIds();

		const content = `
<div class="shadowdark chat-card sd-turn-card is-result">
	<div class="sd-turn-card-header">
		<span>${escapeHtml(header)}</span>
	</div>
	<div class="sd-turn-card-body">
		<div class="sd-turn-rows">${rowsHtml}</div>
	</div>
</div>`;

		const message = await ChatMessage.create({
			content,
			...(gmIds.length > 0 ? { whisper: gmIds } : {}),
		});

		return { dc: Number(dc), casterLevel: Number(casterLevel), results, message };
	}
}
