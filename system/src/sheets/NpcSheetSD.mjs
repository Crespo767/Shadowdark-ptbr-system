import ActorSheetSD from "./ActorSheetSD.mjs";

export default class NpcSheetSD extends ActorSheetSD {

	/** @inheritdoc */
	static get defaultOptions() {
		return foundry.utils.mergeObject(super.defaultOptions, {
			classes: ["shadowdark", "sheet", "npc"],
			scrollY: ["section.SD-content-body"],
			width: 600,
			height: 730,
			resizable: true,
			tabs: [
				{
					navSelector: ".SD-nav",
					contentSelector: ".SD-content-body",
					initial: "tab-abilities",
				},
			],
		});
	}

	/** @inheritdoc */
	get template() {
		return "systems/shadowdark-ptbr-system/templates/actors/npc.hbs";
	}

	/** @inheritdoc */
	activateListeners(html) {
		html.find("[data-action='display-feature']").click(
			event => this._displayFeature(event)
		);

		html.find("[data-action='focus-npc-spell']").click(
			event => this._onCastSpell(event, { focus: true })
		);

		html.find("[data-action='cast-npc-spell']").click(
			event => this._onCastSpell(event)
		);

		html.find(".toggle-lost").click(
			event => this._onToggleLost(event)
		);

		// Handle default listeners last so system listeners are triggered first
		super.activateListeners(html);
	}

	/** @override */
	async getData(options) {
		const context = await super.getData(options);

		// Ability Scores
		for (const [key, ability] of Object.entries(this.actor.system.abilities)) {
			const labelKey = `SHADOWDARK.ability_${key}`;
			ability.label = `${game.i18n.localize(labelKey)}`;
		}

		await this._prepareItems(context);

		const npcLevel = this.actor.system.level?.value;
		const levelLabel = (npcLevel !== undefined && npcLevel !== null && npcLevel !== "")
			? `${game.i18n.localize("SHADOWDARK.sheet.actor.level")} ${npcLevel}`
			: "";
		const alignmentKey = this.actor.system.alignment;
		const rawAlignment = alignmentKey ? (CONFIG.SHADOWDARK.ALIGNMENTS?.[alignmentKey] ?? "") : "";
		const alignmentLabel = rawAlignment ? game.i18n.localize(rawAlignment) : "";
		context.headerSubtitle = [levelLabel, alignmentLabel].filter(Boolean).join(" · ");

		return context;
	}

	async _prepareItems(context) {
		const attacks = [];
		const specials = [];
		const spells = [];
		const features = [];

		const effects = {
			effect: {
				label: game.i18n.localize("SHADOWDARK.item.effect.category.effect"),
				items: [],
			},
			condition: {
				label: game.i18n.localize("SHADOWDARK.item.effect.category.condition"),
				items: [],
			},
		};

		for (const i of this._sortAllItems(context)) {
			// Push Attacks
			if (i.type === "NPC Attack") {
				const display = await this.actor.system.buildNpcAttackDisplays(i._id);
				attacks.push({itemId: i._id, display});
			}

			// Push Specials
			else if (i.type === "NPC Special Attack") {
				const display = await this.actor.system.buildNpcSpecialDisplays(i._id);
				specials.push({itemId: i._id, display});
			}

			// Push Features
			else if (i.type === "NPC Feature") {
				// TODO remove jQuery
				const rawDescription = i.system.description ?? "";
				const plainDescription = rawDescription.trim().startsWith("<")
					? jQuery(rawDescription).text()
					: rawDescription;
				const description =
					(await foundry.applications.ux.TextEditor.implementation.enrichHTML(
						plainDescription,
						{
							async: true,
						}
					)).trim();

				features.push({
					itemId: i._id,
					img: i.img,
					name: i.name,
					description,
				});
			}

			// Push Spells
			else if (i.type === "Spell") {
				// TODO remove jQuery
				i.description =
					await foundry.applications.ux.TextEditor.implementation.enrichHTML(
						jQuery(i.system.description).text(),
						{
							async: true,
						}
					);

				spells.push(i);
			}

			// Push Effects
			else if (i.type === "Effect") {
				const category = i.system.category;
				effects[category].items.push(i);
			}
		}

		context.attacks = attacks;
		context.specials = specials;
		context.spells = spells;
		context.features = features;
		context.effects = effects;
	}

	async _displayFeature(event) {
		event.preventDefault();
		const item = this.actor.items.get(event.currentTarget?.dataset?.itemId);
		return shadowdark.chat.showItemCard(item.uuid);
	}

	async _onCastSpell(event, options={}) {
		event.preventDefault();

		const itemUuid = event.currentTarget.dataset.itemUuid;
		const config = {
			skipPrompt: event.shiftKey,
			cast: { focus: options.focus ?? false },
		};
		this.actor.system.castSpell(itemUuid, config);
	}

	async _onDropItem(event, data) {
		// get uuid of dropped item
		const droppedItem = await fromUuid(data.uuid);

		// if it's an spell, else return as normal
		if (droppedItem.type === "Spell") {
			// add new spell to NPC
			this.actor.createEmbeddedDocuments("Item", [droppedItem]);
		}
		else {
			super._onDropItem(event, data);
		}
	}

}
