export default class ChatSD {

	static async _renderChatMessage(
		actor,
		data,
		template,
		mode
	) {
		const html = await foundry.applications.handlebars.renderTemplate(
			template,
			data.templateData);

		if (!mode) {
			mode = game.settings.get("core", "rollMode");
		}

		const chatData = {
			content: html,
			flags: { "core.canPopout": true },
			flavor: data.flavor ?? undefined,
			rollMode: mode,
			speaker: ChatMessage.getSpeaker({
				actor: actor,
			}),
			style: data.style ?? CONST.CHAT_MESSAGE_STYLES.OTHER,
			user: game.user.id,
		};

		ChatMessage.applyRollMode(chatData, mode);

		await ChatMessage.create(chatData);
	}

	static async renderGeneralMessage(actor, data, mode) {
		this._renderChatMessage(actor, data,
			"systems/shadowdark-ptbr-system/templates/chat/general.hbs",
			mode
		);
	}

	static async showItemCard(uuid) {
		const item = await fromUuid(uuid);
		if (!item) return;

		const mode = game.settings.get("core", "rollMode");

		const chatData = {
			content: await item.system.render({expanded: true}),
			flags: { "core.canPopout": true },
			rollMode: mode,
		};

		ChatMessage.applyRollMode(chatData, mode);
		await ChatMessage.create(chatData);
	}

	static async renderItemCardMessage(actor, data, mode) {
		this._renderChatMessage(actor, data, data.template, mode);
	}

	static async renderRollRequestMessage(actor, data, mode) {
		this._renderChatMessage(actor, data,
			"systems/shadowdark-ptbr-system/templates/chat/roll-request.hbs",
			mode
		);
	}

	static async renderRollHTML(config, rolls = []) {
		if (!Array.isArray(rolls)) return;

		const actor = await fromUuid(config.actorUuid);

		const mainRoll = rolls.find(r => r && r.options.type === "main");
		const damageRoll = rolls.find(r => r && r.options.type === "damage");

		// generate template data
		const template = "systems/shadowdark-ptbr-system/templates/chat/roll-card.hbs";
		const templateData = foundry.utils.deepClone(config);

		templateData.actor = actor;

		templateData.messages = this.resolveMessages(config.messages, mainRoll);

		let resolvedItem = null;
		if (config.itemUuid) {
			let item = await fromUuid(config.itemUuid);
			if (item) {
				let subtext = item.system.subtext;

				// replace sub text if using ranged attack with melee weapon
				let attackType = config.attack?.type;

				// add any ammunition to subtext
				if (config.attack?.selectedAmmunition) {
					const ammoItem = await fromUuid(config.attack.selectedAmmunition);
					if (ammoItem) {
						subtext = subtext.concat(
							` • ${ammoItem.name} (${ammoItem.system.quantity}/${ammoItem.system.slots.per_slot})`
						);
					}
				}

				// replace item with spell item if casting from wand or scroll
				if (config.cast?.spellUuid && config.cast.spellUuid !== item.uuid) {
					subtext = `${item.name} • ${subtext}`;
					const spellItem = await fromUuid(config.cast.spellUuid);
					item = spellItem ?? item;
				}

				resolvedItem = item;
				templateData.itemHTML = await item.system.render({subtext, attackType});
			}
		}
		if (config.targetUuid) {
			templateData.target = await fromUuid(config.targetUuid);
			if (config.type !== "check") templateData.showTargets = true;
		}
		if (templateData.showTargets && templateData.target && actor) {
			const firstName = str => String(str ?? "").trim().split(/\s+/)[0] || "";
			templateData.showVsHeader = true;
			templateData.vsActorFullName = actor.name ?? "";
			templateData.vsActorShortName = firstName(actor.name);
			templateData.vsActorImg = (actor.isToken && actor.token?.texture?.src)
				|| actor.prototypeToken?.texture?.src
				|| actor.img
				|| "";
			templateData.vsTargetFullName = templateData.target.name ?? "";
			templateData.vsTargetShortName = firstName(templateData.target.name);
			templateData.vsTargetImg = templateData.target.texture?.src
				|| templateData.target.actor?.img
				|| "";
			const isSpell = Boolean(config.cast?.spellUuid);
			templateData.vsVerb = game.i18n.localize(
				isSpell
					? "SHADOWDARK.chat.roll_card.vs_verb_spell"
					: "SHADOWDARK.chat.roll_card.vs_verb_attack"
			);
		}
		templateData.cardHeaderLabel = config.heading || templateData.mainRoll?.label || "";
		if (mainRoll) {
			const isPublicDc = Boolean(
				mainRoll.options?.dc
				&& !config.attack
				&& (config.cast?.spellUuid || config.type === "check" || config.ability)
			);
			if (isPublicDc) mainRoll.options.showDc = true;
			templateData.mainRoll.html = await mainRoll.render();
			templateData.mainRoll.success = mainRoll.success;
		}
		if (damageRoll) {
			templateData.damageRoll.html = await damageRoll.render();
			const isHealing = config.cast?.damageType === "healing";
			const dmgTotal = Number(damageRoll.total ?? 0);
			templateData.applyDamageLabel = game.i18n.format(
				isHealing
					? "SHADOWDARK.chat.roll_card.apply_healing_btn"
					: "SHADOWDARK.chat.roll_card.apply_damage_btn",
				{ total: dmgTotal }
			);
			templateData.applyDamageSelectedLabel = game.i18n.format(
				isHealing
					? "SHADOWDARK.chat.roll_card.apply_healing_selected_btn"
					: "SHADOWDARK.chat.roll_card.apply_damage_selected_btn",
				{ total: dmgTotal }
			);
		}
		else if (templateData.damageRoll?.needed && mainRoll?.success !== false) {
			templateData.showRollDamageBtn = true;
		}

		return foundry.applications.handlebars.renderTemplate(
			template,
			templateData
		);
	}

	static async renderRollMessage(config, rolls=[]) {

		const content = await ChatSD.renderRollHTML(config, rolls);
		const actor = await fromUuid(config.actorUuid);

		// Create Chat Message
		const chatData = {
			content,
			flags: {
				"core.canPopout": true,
				"shadowdark-ptbr-system": {
					rollConfig: config,
				},
			},
			speaker: ChatMessage.getSpeaker({
				actor,
			}),
			rolls,
			user: game.user.id,
		};
		if (config.rollMode) {
			ChatMessage.applyRollMode(chatData, config.rollMode);
		}

		return chatData;
	}

	static _buildNarrativeSummary({ actor, item, target, config, mainRoll, damageRoll } = {}) {
		const esc = val => (globalThis.foundry?.utils?.escapeHTML
			? globalThis.foundry.utils.escapeHTML(String(val ?? ""))
			: String(val ?? "")
				.replace(/&/g, "&amp;")
				.replace(/</g, "&lt;")
				.replace(/>/g, "&gt;")
				.replace(/"/g, "&quot;"));

		const actorName = actor?.name ? `<strong>${esc(actor.name)}</strong>` : "";
		if (!actorName) return "";

		const targetLink = target?.name
			? `<a class="target sd-roll-target-link" data-action="focus-target" data-target-uuid="${esc(target.uuid ?? "")}" data-actor-uuid="${esc(target.actor?.uuid ?? "")}">${esc(target.name)}</a>`
			: "";

		const isSpell = Boolean(config?.cast?.spellUuid);
		const spellName = item?.name ? `<strong>${esc(item.name)}</strong>` : "";

		if (isSpell && spellName) {
			if (targetLink) {
				return game.i18n.format("SHADOWDARK.chat.roll_card.summary_spell_target", {
					actor: actorName,
					spell: spellName,
					target: targetLink,
				});
			}
			return game.i18n.format("SHADOWDARK.chat.roll_card.summary_spell", {
				actor: actorName,
				spell: spellName,
			});
		}

		// Attack (short: "XX atacou YY.")
		if (targetLink) {
			return game.i18n.format("SHADOWDARK.chat.roll_card.summary_attack_target", {
				actor: actorName,
				target: targetLink,
			});
		}

		return "";
	}

	static resolveMessages(messages, roll) {
		if (!messages || !roll) return [];
		let keys;
		if (roll.criticalSuccess)      keys = ["any", "success", "criticalSuccess"];
		else if (roll.criticalFailure) keys = ["any", "failure", "criticalFailure"];
		else if (roll.success)         keys = ["any", "success"];
		else                           keys = ["any", "failure"];

		return keys.flatMap(key => messages[key] ?? []);
	}
}
