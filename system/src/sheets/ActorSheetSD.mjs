import * as select from "../apps/CompendiumItemSelectors/_module.mjs";
import SpellMishapSD from "../system/SpellMishapSD.mjs";

export default class ActorSheetSD extends foundry.appv1.sheets.ActorSheet {
	editingHp = false;
	_hpFocusField = "value";
	_committingHp = false;

	_hiddenSectionsLut = {
		activeEffects: true,
	};

	/** @inheritdoc */
	activateListeners(html) {
		html.find("[data-action='hide-section']").click(
			event => this._onHideSection(event)
		);

		html.find("[data-action='roll-ability-check']").click(
			event => this._onRollAbilityCheck(event)
		);

		html.find("[data-action='roll-hp']")
			.click(event => {
				event.stopPropagation();
				this._onRollHP(event);
			})
			.on("dblclick", event => event.stopPropagation());

		if (this.isEditable) {
			html.find("[data-action='edit-hp']").on(
				"dblclick",
				event => this._onStartEditHp(event)
			);
		}

		if (this.editingHp) {
			const targetInput =
				html.find(`.sd-hp-box input[data-hp-field='${this._hpFocusField}']`)[0]
				|| html.find(".sd-hp-box input[data-hp-field='value']")[0];
			if (targetInput) {
				targetInput.focus();
				targetInput.select();
			}

			html.find(".sd-hp-box input[data-hp-field]").on("keydown", event => {
				if (event.key === "Enter") {
					event.preventDefault();
					this._commitEditHp(html);
				}
				else if (event.key === "Escape") {
					event.preventDefault();
					this._cancelEditHp();
				}
			});

			html.find(".sd-hp-box").on("focusout", event => {
				if (event.relatedTarget && event.currentTarget.contains(event.relatedTarget)) {
					return;
				}
				this._commitEditHp(html);
			});
		}

		html.find(".item-selector").click(
			event => this._onItemSelection(event)
		);

		html.find("[data-action='item-chat']").click(
			event => this._onItemChatClick(event)
		);

		html.find("[data-action='show-details']").click(
			event => shadowdark.utils.toggleItemDetails(event.currentTarget)
		);

		html.find("[data-action='item-attack']").click(
			event => this._onRollAttack(event)
		);

		html.find("[data-action='toggle-lost']").click(
			event => this._onToggleLost(event)
		);

		html.find("[data-action='clear-penance']").click(async event => {
			event.preventDefault();
			const itemId = event.currentTarget.dataset.itemId;
			const item = this.actor.getEmbeddedDocument("Item", itemId);
			if (item) await SpellMishapSD.clearPenance(item);
		});

		html.find("[data-action='item-create']").click(
			event => this._onItemCreate(event)
		);

		html.find(".effect-control").click(ev => {
			shadowdark.effects.onManageActiveEffect(ev, this.actor);
		});

		// Create context menu for items on both sheets
		this._itemContextMenu(html.get(0));

		// Handle default listeners last so system listeners are triggered first
		super.activateListeners(html);
	}

	// Emulate a itom drop as it was on the sheet, when dropped on the canvas
	async emulateItemDrop(data) {
		return this._onDropItem({}, data);
	}

	/** @override */
	async getData(options) {

		const context = {
			actor: this.actor,
			config: CONFIG.SHADOWDARK,
			cssClass: this.actor.isOwner ? "editable" : "locked",
			editable: this.isEditable,
			editingHp: this.editingHp,
			hiddenSections: this._hiddenSectionsLut,
			items: this.actor.items,
			maxHp: this.actor.system.attributes?.hp?.max ?? 0,
			owner: this.actor.isOwner,
			predefinedEffects: await shadowdark.effects.getPredefinedEffectsList(),
			system: this.actor.system,
		};

		context.activeEffects = this.actor.allApplicableEffects().filter(e => !e.isSuppressed);

		context.notesHTML = await foundry.applications.ux.TextEditor.implementation.enrichHTML(
			this.actor.system.notes,
			{
				secrets: this.actor.isOwner,
				async: true,
				relativeTo: this.actor,
			}
		);

		return context;
	}

	_getActorOverrides() {
		return Object.keys(foundry.utils.flattenObject(this.object.overrides || {}));
	}

	_getItemContextOptions() {
		const canEdit = function(element, actor) {
			let result = false;
			const itemId = element.dataset.itemId;

			if (game.user.isGM) {
				result = true;
			}
			else if (actor.isOwner) {
				result = actor.items.find(item => item._id === itemId)
					? true
					: false;
			}

			return result;
		};

		return [
			{
				name: game.i18n.localize("SHADOWDARK.sheet.spells.penance_clear_menu"),
				icon: '<i class="fas fa-check"></i>',
				condition: element => {
					if (!game.user?.isGM) return false;
					const item = this.actor.items.get(element.dataset.itemId);
					return Boolean(item && SpellMishapSD.hasPenance(item));
				},
				callback: element => {
					const item = this.actor.items.get(element.dataset.itemId);
					if (item) SpellMishapSD.clearPenance(item);
				},
			},
			{
				name: game.i18n.localize("SHADOWDARK.sheet.general.item_edit.title"),
				icon: '<i class="fas fa-edit"></i>',
				condition: element => canEdit(element, this.actor),
				callback: element => {
					const itemId = element.dataset.itemId;
					const item = this.actor.items.get(itemId);
					return item.sheet.render(true);
				},
			},
			{
				name: game.i18n.localize("SHADOWDARK.sheet.general.item_delete.title"),
				icon: '<i class="fas fa-trash"></i>',
				condition: element => canEdit(element, this.actor),
				callback: element => {
					const itemId = element.dataset.itemId;
					this._onItemDelete(itemId);
				},
			},
		];
	}

	_itemContextMenu(html) {
		new foundry.applications.ux.ContextMenu.implementation(
			html,
			".item",
			this._getItemContextOptions(),
			{jQuery: false}
		);
	}

	async _effectDropNotAllowed(data) {
		const item = await fromUuid(data.uuid);

		if (item.type === "Effect") {
			if (item.system.duration.type === "rounds" && !game.combat) {
				ui.notifications.warn(
					game.i18n.localize("SHADOWDARK.item.effect.warning.add_round_item_outside_combat")
				);
				return true;
			}
		}

		return false;
	}

	/** @inheritdoc */
	async _onChangeInput(event) {
		// Test for Predefiend Effects
		// Create effects when added through the predefined effects input
		if (event.target?.name === "predefinedEffects") {
			const key = event.target.value;
			return shadowdark.effects.createPredefinedEffect(this.actor, key);
		}

		await super._onChangeInput(event);
	}

	async _onDropItem(event, data) {
		if (await this._effectDropNotAllowed(data)) return false;

		return super._onDropItem(event, data);
	}

	async _onHideSection(event) {
		event.preventDefault();

		const data = event.currentTarget.dataset;
		const sectionId = data.sectionToHide;

		const hideableSection = $(this._element).find(
			`[data-hideable-section-id="${sectionId}"]`
		);

		const iconElement = event.currentTarget.querySelector("i");

		if (this._hiddenSectionsLut[sectionId]) {
			this._hiddenSectionsLut[sectionId] = !this._hiddenSectionsLut[sectionId];
		}
		else {
			this._hiddenSectionsLut[sectionId] = true;
		}

		if (this._hiddenSectionsLut[sectionId]) {
			hideableSection.slideUp(200);
			event.currentTarget.dataset.tooltip = game.i18n.localize(
				"SHADOWDARK.sheet.general.section.toggle_show"
			);
		}
		else {
			hideableSection.slideDown(200);
			event.currentTarget.dataset.tooltip = game.i18n.localize(
				"SHADOWDARK.sheet.general.section.toggle_hide"
			);
		}

		iconElement.classList.toggle("fa-caret-down");
		iconElement.classList.toggle("fa-caret-right");
	}

	_onItemDelete(itemId) {
		const itemData = this.actor.getEmbeddedDocument("Item", itemId);

		foundry.applications.handlebars.renderTemplate(
			"systems/shadowdark-ptbr-system/templates/dialog/delete-item.hbs",
			{name: itemData.name}
		).then(html => {
			new Dialog({
				title: "Confirm Deletion",
				content: html,
				buttons: {
					Yes: {
						icon: "<i class=\"fa fa-check\"></i>",
						label: `${game.i18n.localize("SHADOWDARK.dialog.general.yes")}`,
						callback: async () => {
							if (itemData.system.light?.active) {
								await itemData.parent.sheet._toggleLightSource(itemData);
							}
							await this.actor.deleteEmbeddedDocuments(
								"Item",
								[itemId]
							);
						},
					},
					Cancel: {
						icon: "<i class=\"fa fa-times\"></i>",
						label: `${game.i18n.localize("SHADOWDARK.dialog.general.cancel")}`,
					},
				},
				default: "Yes",
			}).render(true);
		});
	}

	async _onItemChatClick(event) {
		event.preventDefault();
		const el = event.target.closest("[data-item-id]");
		if (el?.dataset?.spellId) {
			shadowdark.chat.showItemCard(el.dataset.spellId);
		}
		else {
			const item = this.actor.getEmbeddedDocument("Item", el?.dataset?.itemId);
			if (!item) return;
			shadowdark.chat.showItemCard(item.uuid);
		}
	}

	_onItemSelection(event) {
		event.preventDefault();

		const itemType = event.currentTarget.dataset.options;

		switch (itemType) {
			case "ancestry":
				new select.AncestrySelector(this.actor).render(true);
				break;
			case "background":
				new select.BackgroundSelector(this.actor).render(true);
				break;
			case "class":
				new select.ClassSelector(this.actor).render(true);
				break;
			case "deity":
				new select.DeitySelector(this.actor).render(true);
				break;
			case "language":
				new select.LanguageSelector(this.actor).render(true);
				break;
			case "patron":
				new select.PatronSelector(this.actor).render(true);
				break;
		}
	}

	async _onRollHP(event) {
		event.preventDefault();
		this.actor.system.rollHP();
	}

	async _onRollAbilityCheck(event) {
		event.preventDefault();
		let ability = event.currentTarget.dataset.ability;
		if (!ability) return;
		// skip roll prompt if shift clicked
		const skipPrompt = event.shiftKey ? true : false;
		this.actor.system.rollStatCheck(ability, {skipPrompt});
	}

	async _onRollAttack(event) {
		event.preventDefault();
		const itemId = event.currentTarget.dataset.itemId;
		const data = {
			skipPrompt: event.shiftKey, // skip roll prompt if shift clicked
		};
		if (event.currentTarget.dataset.attackType) {
			data.attack = {type: event.currentTarget.dataset.attackType};
		}
		this.actor.system.rollAttack(itemId, data);
	}

	async _onToggleLost(event) {
		event.preventDefault();
		const itemId = event.currentTarget.dataset.itemId;
		const item = this.actor.getEmbeddedDocument("Item", itemId);
		const wandSpellUuid = event.currentTarget.dataset.wandSpellUuid;

		if (wandSpellUuid) {
			item.system.toggleSpellLost(wandSpellUuid);
		}
		else {
			if (item && SpellMishapSD.hasPenance(item) && item.system.lost) {
				if (!game.user.isGM) {
					ui.notifications?.warn?.(
						game.i18n.localize("SHADOWDARK.chat.spell_mishap.blocked_by_penance_toggle")
					);
					return;
				}
				this.actor.updateEmbeddedDocuments("Item", [
					{
						"_id": itemId,
						"system.lost": false,
						"flags.shadowdark-ptbr-system.-=penance": null,
					},
				]);
				return;
			}
			this.actor.updateEmbeddedDocuments("Item", [
				{
					"_id": itemId,
					"system.lost": !item.system.lost,
				},
			]);
		}
	}

	async _onItemCreate(event) {
		event.preventDefault();
		const itemType = event.currentTarget.dataset.itemType;

		const itemData = {
			name: `New ${itemType}`,
			type: itemType,
			system: {},
		};

		switch (itemType) {
			case "Basic":
				if (event.currentTarget.dataset.itemTreasure) {
					itemData.system.treasure = true;
				}
				break;
			case "Spell":
				itemData.system.tier =
					event.currentTarget.dataset.spellTier || 1;
				break;
			case "Talent":
				itemData.system.talentClass =
					event.currentTarget.dataset.talentClass || "level";
				break;
		}

		const [newItem] = await this.actor.createEmbeddedDocuments("Item", [itemData]);
		newItem.sheet.render(true);
	}

	_onStartEditHp(event) {
		if (!this.isEditable || this.editingHp) return;
		if (event.target.closest("[data-action='roll-hp']")) return;
		this._hpFocusField = event.target.closest("[data-hp-field]")?.dataset.hpField || "value";
		this.editingHp = true;
		this.render();
	}

	_cancelEditHp() {
		if (!this.editingHp) return;
		this.editingHp = false;
		this.render();
	}

	async _commitEditHp(html) {
		if (!this.editingHp || this._committingHp) return;
		this._committingHp = true;
		try {
			const curVal = Number(this.actor.system.attributes?.hp?.value ?? 0);
			const curMax = Number(this.actor.system.attributes?.hp?.max ?? 0);
			const valRaw = html.find(".sd-hp-box input[data-hp-field='value']").val();
			const maxRaw = html.find(".sd-hp-box input[data-hp-field='max']").val();
			const parsedVal = parseInt(valRaw, 10);
			const parsedMax = parseInt(maxRaw, 10);
			const newVal = Number.isNaN(parsedVal) ? curVal : Math.max(0, parsedVal);
			const newMax = Number.isNaN(parsedMax) ? curMax : Math.max(0, parsedMax);
			this.editingHp = false;
			if (newVal !== curVal || newMax !== curMax) {
				await this.actor.update({
					"system.attributes.hp.value": newVal,
					"system.attributes.hp.max": newMax,
				});
			}
			else {
				this.render();
			}
		}
		finally {
			this._committingHp = false;
		}
	}

	_sortAllItems(context) {
		// Pre-sort all items so that when they are filtered into their relevant
		// categories they are already sorted alphabetically (case-sensitive)
		return Array.from(context.items ?? []).sort(
			(a, b) => a.name.localeCompare(b.name)
		);
	}
}
