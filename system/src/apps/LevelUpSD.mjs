export default class LevelUpSD extends foundry.appv1.api.FormApplication {
	constructor(uid) {
	    super();
		this.firstrun = true;
		this.data = {};
		this.data.rolls = {
			hp: 0,
			hpEdit: false,
			talent: false,
			boon: false,
		};
		this.data.actor = game.actors.get(uid);
		this.data.talents = [];
		this.data.spells = {};
		this.data.talentsRolled = false;
		this.data.talentsChosen = false;

		for (let i = 1; i <= 5; i++) {
			this.data.spells[i] = {
				name: `${game.i18n.localize("SHADOWDARK.sheet.player.spells_tier")} ${i}`,
				max: 0,
				objects: [],
			};
		}
	}

	/** @inheritdoc */
	static get defaultOptions() {
		return foundry.utils.mergeObject(super.defaultOptions, {
			classes: ["shadowdark", "level-up"],
			height: "auto",
			width: 340,
			resizable: false,
			closeOnSubmit: true,
			submitOnChange: false,
			dragDrop: [{dropSelector: ".items"}],
		});
	}

	/** @inheritdoc */
	get template() {
		return "systems/shadowdark-ptbr-system/templates/apps/level-up.hbs";
	}

	/** @inheritdoc */
	get title() {
	    const title = game.i18n.localize("SHADOWDARK.apps.level-up.title");
		return `${title}`;
	}

	/** @inheritdoc */
	activateListeners(html) {
		super.activateListeners(html);

		html.find("[data-action='roll-hp']").click(
			event => this._onRollHP(event)
		);

		html.find("[data-action='re-roll-hp']").click(
			event => this._onReRollHP(event)
		);

		html.find("[data-action='view-boon-table']").click(
			event => this._viewBoonTable(event)
		);

		html.find("[data-action='view-talent-table']").click(
			event => this._viewTalentTable(event)
		);

		html.find("[data-action='open-spellbook']").click(
			event => this._openSpellBook(event)
		);

		html.find("[data-action='choose-spell']").click(
			event => this._onChooseSpell(event)
		);

		html.find("[data-action='delete-talent']").click(
			event => this._onDeleteTalent(event)
		);

		html.find("[data-action='delete-spell']").click(
			event => this._onDeleteSpell(event)
		);

		html.find("[data-action='roll-boon']").click(
			event => this._onRollBoon(event)
		);

		html.find("[data-action='roll-talent']").click(
			event => this._onRollTalent(event)
		);

		html.find("[data-action='finalize-level-up']").click(
			event => this._onLevelUp(event)
		);
	}

	/** @inheritdoc */
	_canDragDrop() {
		return true;
	}

	/** @override */
	async getData(options) {
		if (this.firstrun) {
			this.firstrun = false;
			this.data.class = this.data.actor.system.class
				? await fromUuid(this.data.actor.system.class)
				: null;
			this.data.talentTable = this.data.class?.system?.classTalentTable
				? await fromUuid(this.data.class.system.classTalentTable)
				: null;
			this.data.currentLevel = Number(this.data.actor.system.level.value ?? 0);
			this.data.targetLevel = this.data.currentLevel + 1;
			this.data.talentGained = (this.data.targetLevel % 2 !== 0);
			this.data.totalSpellsToChoose = 0;

			this.data.patron = this.data.actor.system.patron
				? await fromUuid(this.data.actor.system.patron)
				: null;

			this.data.boonTable = this.data.patron?.system?.boonTable
				? await fromUuid(this.data.patron.system.boonTable)
				: undefined;

			this.data.startingBoons = 0;
			const classData = this.data.class?.system;
			this.data.canRollBoons = classData?.patron?.required ?? false;

			const needsStartingBoons = this.data.canRollBoons
				&& (classData?.patron?.startingBoons ?? 0) > 0;

			if (this.data.targetLevel === 1 && needsStartingBoons) {
				this.data.startingBoons = classData.patron.startingBoons;
			}

			if (this.data.actor.system.isSpellCaster || this.data.class?.system?.isCastingClass) {
				this.data.spellcastingClass =
					this.data.class?.system?.spellcasting?.class === ""
						? this.data.actor.system.class
						: (this.data.class?.system?.spellcasting?.class || this.data.actor.system.class);

				// calculate the spells gained for the target level from the spells known table
				if (this.data.class?.system?.spellcasting?.spellsknown) {
					// setup known spells for this level
					let currentSpells = {1: 0, 2: 0, 3: 0, 4: 0, 5: 0};
					let targetSpells = {1: 0, 2: 0, 3: 0, 4: 0, 5: 0};

					if (1 <= this.data.currentLevel && this.data.currentLevel <= 10) {
						currentSpells =
							this.data.class.system.spellcasting.spellsknown[this.data.currentLevel] ?? currentSpells;
					}
					if (1 <= this.data.targetLevel && this.data.targetLevel <= 10) {
						targetSpells =
							this.data.class.system.spellcasting.spellsknown[this.data.targetLevel] ?? targetSpells;
					}

					Object.keys(targetSpells).forEach(k => {
						const curVal = Number(currentSpells?.[k]) || 0;
						const tgtVal = Number(targetSpells?.[k]) || 0;
						const gained = Math.max(0, tgtVal - curVal);
						this.data.spells[k].max = gained;
						this.data.totalSpellsToChoose += gained;
					});
				}
				else {
					ui.notifications.warn(
						game.i18n.localize("SHADOWDARK.apps.level-up.errors.missing_spells_known_table")
					);
				}

			}
		}
		this.data.talentsRolled = this.data.rolls.talent || this.data.rolls.boon;
		this.data.talentsChosen = this.data.talents.length > 0;
		this.data.rollingTalent = Boolean(this._rollingTalent);
		this.data.canLevelUp = this._canFinalizeLevelUp();

		// get HP advantage
		const hpRollKey = this.data.actor.system._getActiveEffectKeys("system.roll.hp.advantage", 0);
		this.data.hp = {
			advantage: hpRollKey.value,
			tooltips: hpRollKey.tooltips,
		};

		return this.data;
	}

	/** @override */
	async _onDrop(event) {
		// get item that was dropped based on event
		const eventData =
			foundry.applications.ux.TextEditor.implementation.getDragEventData(event);

		const itemObj = await fromUuid(eventData.uuid);

		if (itemObj && eventData.type === "Item") {
			switch (itemObj.type) {
				case "Talent":
				 	this._onDropTalent(itemObj);
					break;
				case "Spell":
					this._onDropSpell(itemObj);
					break;
				default:
					break;
			}
		}
	}

	async _viewBoonTable() {
		if (this.data.boonTable) this.data.boonTable.sheet.render(true);
	}

	async _viewTalentTable() {
		if (this.data.talentTable) this.data.talentTable.sheet.render(true);
	}

	async _openSpellBook() {
		if (this.data.spellcastingClass) {
			new shadowdark.apps.SpellBookSD(this.data.spellcastingClass).render(true);
		}
		else {
			this.data.actor.system.openSpellBook();
		}
	}

	async _onChooseSpell(event) {
		const tier = Number(event.currentTarget.dataset.tier);
		if (!tier) return;
		if (!this.data.spellcastingClass) {
			return ui.notifications.warn(
				game.i18n.localize("SHADOWDARK.apps.level-up.errors.missing_spells_known_table")
			);
		}

		const chosenSpell = await shadowdark.apps.SpellChoiceDialogSD.prompt({
			classUuid: this.data.spellcastingClass,
			tier,
			actor: this.data.actor,
			alreadySelected: this.data.spells[tier]?.objects ?? [],
		});

		if (chosenSpell) {
			this._onDropSpell(chosenSpell);
		}
	}

	async _onRollHP({isReroll = false} = {}) {
		if (!this.data.class?.system?.hitPoints) return;

		const label = isReroll
			? game.i18n.localize("SHADOWDARK.dialog.hp_re_roll.title")
			: game.i18n.localize("SHADOWDARK.dialog.hp_roll.title");

		// TODO add labels to roll
		const config = {
			skipPrompt: true,
			mainRoll: {
				formula: this.data.class.system.hitPoints,
				advantage: this.data.hp.advantage,
				label: label,
			},
			actorUuid: this.data.actor.uuid,
		};
		const result = await shadowdark.dice.rollFromConfig(config);
		if (!result) return;
		this.data.rolls.hp = result.total;
		// result.toMessage();
		ui.sidebar?.changeTab?.("chat", "primary");
		this.render();
	}

	async _onReRollHP() {
		Dialog.confirm({
			title: game.i18n.localize("SHADOWDARK.dialog.hp_re_roll.title"),
			content: game.i18n.localize("SHADOWDARK.dialog.hp_re_roll.confirm"),
			yes: () => this._onRollHP({isReroll: true}),
			no: () => null,
			defaultYes: false,
		  });
	}

	async _drawAndPromptTalent(table, { isBoon = false } = {}) {
		const draw = await table.draw({ displayChat: false });
		if (draw?.results?.length > 0 && typeof table.toMessage === "function") {
			await table.toMessage(draw.results, {
				roll: draw.roll,
				messageData: {
					speaker: ChatMessage.getSpeaker({ actor: this.data.actor }),
				},
			});
		}
		const selectedItems = await shadowdark.apps.TalentResultDialogSD.prompt({
			table,
			draw,
			isBoon,
		});

		if (selectedItems === null) {
			return { cancelled: true, addedCount: 0, hasOptions: true };
		}

		let addedCount = 0;
		for (const item of selectedItems) {
			const added = await this._onDropTalent(item, { skipRender: true });
			if (added) addedCount += 1;
		}
		return {
			cancelled: false,
			addedCount,
			hasOptions: selectedItems.length > 0,
		};
	}

	_resetTalentRollFlags() {
		this.data.rolls.talent = false;
		this.data.rolls.boon = false;
	}

	async _onRollBoon() {
		if (!this.data.boonTable) {
			return ui.notifications.warn(
				game.i18n.localize("SHADOWDARK.apps.level-up.errors.missing_boon_table")
			);
		}
		if (this._rollingTalent) return;

		this._rollingTalent = true;
		this.render();
		try {
			const outcome = await this._drawAndPromptTalent(this.data.boonTable, { isBoon: true });
			if (!outcome.cancelled && (outcome.addedCount > 0 || !outcome.hasOptions)) {
				if (this.data.targetLevel > 1) {
					this.data.rolls.talent = true;
				}
				this.data.rolls.boon = true;
			}
			else if (this.data.talents.length === 0) {
				this._resetTalentRollFlags();
			}
		}
		finally {
			this._rollingTalent = false;
			this.render(true);
		}
	}

	async _onRollTalent() {
		if (!this.data.talentTable) {
			return ui.notifications.warn(
				game.i18n.localize("SHADOWDARK.apps.level-up.errors.missing_talent_table")
			);
		}
		if (this._rollingTalent) return;

		this._rollingTalent = true;
		this.render();
		try {
			const outcome = await this._drawAndPromptTalent(this.data.talentTable);
			if (outcome.cancelled || (outcome.hasOptions && outcome.addedCount === 0)) {
				if (this.data.talents.length === 0) {
					this._resetTalentRollFlags();
				}
				return;
			}

			if (this.data.targetLevel > 1) {
				this.data.rolls.boon = true;
			}
			this.data.rolls.talent = true;

			// Humans get extra talent at level 1 with the ambitious talent
			if (this.data.targetLevel === 1) {
				let ambitious = this.data.actor.items.find(x =>
					x.name === "Ambitious"
					|| x.name === "Ambicioso"
					|| x.flags?.["shadowdark-ptbr-system"]?.originalName === "Ambitious"
				);
				if (ambitious) {
					ChatMessage.create({
						flavor: ambitious.name,
						content: `${ambitious.system.description}`,
						speaker: ChatMessage.getSpeaker({ actor: this.data.actor }),
					});
					await this._drawAndPromptTalent(this.data.talentTable);
				}
			}
		}
		finally {
			this._rollingTalent = false;
			this.render(true);
		}
	}

	async _onDropTalent(talentItem, { skipRender = false } = {}) {
		if (!this.data.talentGained || !talentItem) return false;

		// checks for effects on talent and prompts if needed
		let talentObj = await shadowdark.effects.createItemWithEffect(talentItem);
		if (!talentObj || !talentObj.system) return false;
		talentObj.system.level = this.data.targetLevel;
		talentObj.uuid = talentItem.uuid;
		this.data.talents.push(talentObj);
		if (!skipRender) this.render();
		return true;
	}

	_onDeleteTalent(event) {
		this.data.talents.splice(event.currentTarget.dataset.index, 1);
		if (this.data.talents.length === 0) {
			this._resetTalentRollFlags();
		}
		this.render();
	}

	_onDropSpell(spellObj) {
		let spellTier = spellObj.system.tier;
		// Add spell if there is room in tier and tier is between 1 and 5
		if ((spellTier >= 1 && spellTier <= 5)
				&& (this.data.spells[spellTier].objects.length < this.data.spells[spellTier].max)
		) {
			this.data.spells[spellTier].objects.push(spellObj);
		}
		else {
			ui.notifications.error(
				game.i18n.localize("SHADOWDARK.apps.level-up.spell_tier_out_of_range")
			);
			return;
		}
		this.render();
	}

	_onDeleteSpell(event) {
		// get tier and index from passed event and remove that spell from array
		let tier = event.currentTarget.dataset.tier;
		let index = event.currentTarget.dataset.index;
		this.data.spells[tier].objects.splice(index, 1);
		this.render();
	}

	_canFinalizeLevelUp() {
		const hpReady = Number(this.data.rolls?.hp) > 0;

		let talentReady = true;
		if (this.data.talentGained) {
			if (this._rollingTalent) {
				talentReady = false;
			}
			else if (this.data.canRollBoons && this.data.startingBoons > 0 && this.data.targetLevel === 1) {
				talentReady = Boolean(this.data.rolls.talent && this.data.rolls.boon);
			}
			else {
				talentReady = Boolean(
					this.data.rolls.talent
					|| this.data.rolls.boon
					|| this.data.talents.length > 0
				);
			}
		}

		let spellsReady = true;
		for (let i = 1; i <= 5; i++) {
			const maxSpells = Number(this.data.spells?.[i]?.max ?? 0);
			const chosenSpells = Number(this.data.spells?.[i]?.objects?.length ?? 0);
			if (chosenSpells < maxSpells) {
				spellsReady = false;
				break;
			}
		}

		return hpReady && talentReady && spellsReady;
	}

	_onLevelUp() {
		if (!this._canFinalizeLevelUp()) return;
		this._finalizeLevelUp();
	}

	async _finalizeLevelUp() {
		// update actor XP and level (never negative on manual level-up)
		let newXP = 0;

		// carry over XP for all levels except level 0
		if (this.data.currentLevel > 0) {
			newXP = Math.max(0, (this.data.actor.system.level.xp ?? 0) - (this.data.currentLevel * 10));
		}

		// capture pre-item AE bonus on hp.max to avoid double-counting ActiveEffects
		const aeBonusBefore = (this.data.actor.system.attributes.hp.max ?? 0)
			- (this.data.actor._source.system.attributes.hp.max ?? 0);

		// Add items first as they may include HP / Con bonuses
		const allItems = [
			...this.data.talents.map(item => (item?.toObject ? item.toObject() : item)),
		];

		// load all spells into allItems
		for (let i = 1; i <= 5; i++) {
			for (const spell of this.data.spells[i].objects) {
				allItems.push(spell?.toObject ? spell.toObject() : spell);
			}
		}

		// at level 1, ensure fixed class talents, fixed class abilities and single fixed ancestry talent are present
		if (this.data.targetLevel === 1) {
			const hasMatchingItem = candidate => {
				const candName = (candidate.name || "").toLowerCase();
				const candOrig = (candidate.flags?.["shadowdark-ptbr-system"]?.originalName || "").toLowerCase();
				const matchFn = existing => {
					const exName = (existing.name || "").toLowerCase();
					const exOrig = (existing.flags?.["shadowdark-ptbr-system"]?.originalName || "").toLowerCase();
					return (candName && exName === candName)
						|| (candOrig && exOrig === candOrig);
				};
				return this.data.actor.items.some(matchFn) || allItems.some(matchFn);
			};

			for (const uuid of (this.data.class?.system?.talents ?? [])) {
				const talentObj = await fromUuid(uuid);
				if (talentObj && !hasMatchingItem(talentObj)) {
					const prepared = await shadowdark.effects.createItemWithEffect(talentObj);
					if (prepared) allItems.push(prepared.toObject ? prepared.toObject() : prepared);
				}
			}

			for (const uuid of (this.data.class?.system?.classAbilities ?? [])) {
				const abilityObj = await fromUuid(uuid);
				if (abilityObj && !hasMatchingItem(abilityObj)) {
					allItems.push(abilityObj.toObject());
				}
			}

			if (this.data.actor.system.ancestry) {
				const ancestry = await fromUuid(this.data.actor.system.ancestry);
				const ancestryTalents = ancestry?.system?.talents ?? [];
				// Only auto-add when ancestry grants exactly 1 fixed talent (skip choice-based ancestries like Elf/Kobold)
				if (ancestryTalents.length === 1) {
					const ancTalentObj = await fromUuid(ancestryTalents[0]);
					if (ancTalentObj && !hasMatchingItem(ancTalentObj)) {
						const prepared = await shadowdark.effects.createItemWithEffect(ancTalentObj);
						if (prepared) allItems.push(prepared.toObject ? prepared.toObject() : prepared);
					}
				}
			}
		}

		// capture pre-level-up state for exact level-down history
		const prevBaseMaxHP = Number(this.data.actor._source.system.attributes.hp.max ?? 0);
		const prevCurrentHP = Number(this.data.actor.system.attributes.hp.value ?? 0);
		const prevXP = Number(this.data.actor.system.level.xp ?? 0);

		// add talents, abilities and spells to actor
		let createdItemIds = [];
		if (allItems.length > 0) {
			const createdDocs = await this.data.actor.createEmbeddedDocuments("Item", allItems);
			createdItemIds = (createdDocs ?? []).map(d => d.id).filter(Boolean);
		}

		// calculate new base HP from _source (prevents AE double-counting like Dwarf Stout +2 HP)
		const baseMaxHP = Number(this.data.actor._source.system.attributes.hp.max ?? 0);
		const currentHP = Number(this.data.actor.system.attributes.hp.value ?? 0);
		const aeBonusAfter = (this.data.actor.system.attributes.hp.max ?? 0) - baseMaxHP;
		const aeDelta = Math.max(0, aeBonusAfter - aeBonusBefore);
		const rolledHP = Number(this.data.rolls.hp ?? 0);

		let newBaseMaxHP = baseMaxHP + rolledHP;
		let newValueHP = Math.min(currentHP + rolledHP + aeDelta, newBaseMaxHP + aeBonusAfter);

		if (this.data.targetLevel === 1) {
			const hpConMod = Number(this.data.actor.system.abilities.con.mod ?? 0);
			const startingHP = Math.max(rolledHP + hpConMod, 1);
			newBaseMaxHP = startingHP;
			newValueHP = Math.max(startingHP + aeBonusAfter, 1);
		}

		// update values on actor and store level snapshot
		await this.data.actor.update({
			"system.attributes.hp.max": newBaseMaxHP,
			"system.attributes.hp.value": newValueHP,
			"system.level.value": this.data.targetLevel,
			"system.level.xp": newXP,
			[`flags.shadowdark-ptbr-system.levelHistory.${this.data.targetLevel}`]: {
				fromLevel: this.data.currentLevel,
				toLevel: this.data.targetLevel,
				prevBaseMaxHP,
				prevCurrentHP,
				prevXP,
				rolledHP,
				createdItemIds,
			},
		});

		this.close();
	}
}
