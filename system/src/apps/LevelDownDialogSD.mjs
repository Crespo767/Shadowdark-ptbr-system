export default class LevelDownDialogSD extends foundry.applications.api.HandlebarsApplicationMixin(
	foundry.applications.api.ApplicationV2
) {

	static DEFAULT_OPTIONS = {
		id: "sd-level-down-dialog",
		tag: "form",
		classes: ["shadowdark", "sd-dialog", "sd-level-down-dialog"],
		window: {
			resizable: false,
		},
		position: {
			width: 420,
		},
		form: {
			closeOnSubmit: false,
		},
	};

	static PARTS = {
		form: {
			template: "systems/shadowdark-ptbr-system/templates/dialog/level-down.hbs",
		},
	};

	constructor(actor, initialPlan, options = {}) {
		super(options);
		this.actor = actor;
		this.plan = initialPlan;
		this.targetLevel = initialPlan.targetLevel;
	}

	/** @override */
	get title() {
		return game.i18n.localize("SHADOWDARK.dialog.level_down.title");
	}

	/**
	 * Computes what HP, XP, items, and history entries will change when reverting
	 * `actor` down to `targetLevel`. Uses saved `levelHistory` snapshots when available
	 * and falls back cleanly for legacy characters without snapshots.
	 * @param {Actor} actor
	 * @param {number} targetLevel
	 * @returns {Promise<object>}
	 */
	static async computeRevertPlan(actor, targetLevel) {
		const currentLevel = Number(actor.system?.level?.value ?? 0);
		const safeTarget = Math.max(0, Math.min(currentLevel - 1, Number(targetLevel)));
		const history = actor.getFlag?.("shadowdark-ptbr-system", "levelHistory") ?? {};
		const allItems = Array.from(actor.items ?? []);
		const itemsById = new Map(allItems.map(i => [i.id, i]));
		const removeIds = new Set();
		const historyKeysToDelete = [];

		// 1) Remove exact createdItemIds recorded in snapshots above targetLevel
		for (const [key, snap] of Object.entries(history)) {
			const snapLevel = Number(snap?.toLevel ?? key);
			if (snapLevel > safeTarget) {
				historyKeysToDelete.push(key);
				for (const itemId of (snap?.createdItemIds ?? [])) {
					if (itemsById.has(itemId)) {
						removeIds.add(itemId);
					}
				}
			}
		}

		// 2) Fallback for legacy levels without snapshot data
		for (const item of allItems) {
			if (removeIds.has(item.id)) continue;
			if (item.type === "Talent" && Number(item.system?.level ?? 0) > safeTarget) {
				removeIds.add(item.id);
				continue;
			}
			if (safeTarget === 0) {
				if (item.type === "Class Ability" || item.type === "Spell") {
					removeIds.add(item.id);
				}
				else if (
					item.type === "Talent"
					&& (item.system?.talentClass === "class" || item.system?.talentClass === "ancestry")
				) {
					removeIds.add(item.id);
				}
			}
		}

		// Trim excess spells per tier when reverting to targetLevel > 0 on legacy characters
		if (safeTarget > 0) {
			let actorClass = null;
			if (actor.system?.getClass) {
				actorClass = await actor.system.getClass();
			}
			else if (actor.system?.class) {
				actorClass = await fromUuid(actor.system.class);
			}

			const spellsKnownTable = actorClass?.system?.spellcasting?.spellsknown?.[safeTarget];
			if (spellsKnownTable) {
				for (let tier = 1; tier <= 5; tier++) {
					const allowedMax = Math.max(0, Number(spellsKnownTable[tier] ?? 0));
					const remainingTierSpells = allItems.filter(
						i => i.type === "Spell"
							&& Number(i.system?.tier) === tier
							&& !removeIds.has(i.id)
					);
					if (remainingTierSpells.length > allowedMax) {
						const excess = remainingTierSpells.slice(allowedMax);
						for (const sp of excess) {
							removeIds.add(sp.id);
						}
					}
				}
			}
		}

		// 3) Compute restored base HP and XP
		const currentBaseMaxHP = Number(
			actor._source?.system?.attributes?.hp?.max
			?? actor.system?.attributes?.hp?.max
			?? 0
		);
		const exactSnap = history[String(safeTarget + 1)];
		let newBaseMaxHP = currentBaseMaxHP;
		let newXP = 0;
		let usedLegacyEstimate = false;

		if (exactSnap && typeof exactSnap.prevBaseMaxHP === "number") {
			newBaseMaxHP = Math.max(1, Number(exactSnap.prevBaseMaxHP));
			newXP = Math.max(0, Number(exactSnap.prevXP ?? 0));
			usedLegacyEstimate = false;
		}
		else if (safeTarget === 0) {
			const conMod = Number(actor.system?.abilities?.con?.mod ?? 0);
			newBaseMaxHP = Math.max(1, conMod);
			newXP = 0;
			usedLegacyEstimate = true;
		}
		else {
			let allRolledKnown = true;
			let totalRolled = 0;
			for (let lvl = safeTarget + 1; lvl <= currentLevel; lvl++) {
				const snap = history[String(lvl)];
				if (snap && typeof snap.rolledHP === "number") {
					totalRolled += snap.rolledHP;
				}
				else {
					allRolledKnown = false;
					break;
				}
			}

			if (allRolledKnown && currentLevel > safeTarget) {
				newBaseMaxHP = Math.max(1, currentBaseMaxHP - totalRolled);
			}
			else if (currentLevel > 0) {
				newBaseMaxHP = Math.max(1, Math.round(currentBaseMaxHP * (safeTarget / currentLevel)));
			}
			newXP = 0;
			usedLegacyEstimate = true;
		}

		const itemsToRemove = allItems
			.filter(i => removeIds.has(i.id))
			.map(i => ({
				id: i.id,
				name: i.name,
				img: i.img || "icons/svg/item-bag.svg",
				type: i.type,
				typeLabel: game.i18n?.has?.(`TYPES.Item.${i.type}`)
					? game.i18n.localize(`TYPES.Item.${i.type}`)
					: i.type,
			}));

		return {
			currentLevel,
			targetLevel: safeTarget,
			currentBaseMaxHP,
			newBaseMaxHP,
			newXP,
			itemsToRemove,
			historyKeysToDelete,
			usedLegacyEstimate,
		};
	}

	/**
	 * Applies the level revert plan directly to the actor.
	 * @param {Actor} actor
	 * @param {number} targetLevel
	 * @returns {Promise<object|null>}
	 */
	static async applyRevert(actor, targetLevel) {
		const plan = await this.computeRevertPlan(actor, targetLevel);

		const idsToDelete = plan.itemsToRemove
			.map(i => i.id)
			.filter(id => (actor.items?.has ? actor.items.has(id) : true));
		if (idsToDelete.length > 0) {
			await actor.deleteEmbeddedDocuments(
				"Item",
				idsToDelete
			);
		}

		const aeBonusAfter = Number(actor.system?.attributes?.hp?.max ?? 0)
			- Number(actor._source?.system?.attributes?.hp?.max ?? 0);
		const newEffectiveMax = Math.max(1, plan.newBaseMaxHP + aeBonusAfter);
		const currentValue = Number(actor.system?.attributes?.hp?.value ?? newEffectiveMax);
		const clampedValue = Math.min(Math.max(1, currentValue), newEffectiveMax);

		const updateData = {
			"system.level.value": plan.targetLevel,
			"system.level.xp": plan.newXP,
			"system.attributes.hp.max": plan.newBaseMaxHP,
			"system.attributes.hp.value": clampedValue,
		};
		for (const key of plan.historyKeysToDelete) {
			updateData[`flags.shadowdark-ptbr-system.levelHistory.-=${key}`] = null;
		}

		await actor.update(updateData);

		ui.notifications?.info?.(
			game.i18n.format("SHADOWDARK.dialog.level_down.success", {
				name: actor.name,
				level: plan.targetLevel,
			})
		);

		return plan;
	}

	/**
	 * Opens the LevelDownDialogSD modal for the given actor.
	 * @param {Actor} actor
	 */
	static async prompt(actor) {
		const currentLevel = Number(actor?.system?.level?.value ?? 0);
		if (!actor || currentLevel <= 0) return null;

		// Reuse existing window for same actor if open
		const existing = Object.values(ui.windows ?? {}).find(
			w => w instanceof LevelDownDialogSD && w.actor?.id === actor.id
		);
		if (existing) {
			existing.bringToTop?.();
			return existing;
		}

		const initialPlan = await this.computeRevertPlan(actor, currentLevel - 1);
		const dialog = new LevelDownDialogSD(actor, initialPlan);
		dialog.render({ force: true });
		return dialog;
	}

	/** @override */
	async _prepareContext(options) {
		const context = await super._prepareContext(options);
		const currentLevel = this.plan.currentLevel;

		const levelOptions = [];
		for (let lvl = currentLevel - 1; lvl >= 0; lvl--) {
			levelOptions.push({
				value: lvl,
				label: game.i18n.format("SHADOWDARK.dialog.level_down.level_option", { level: lvl }),
				selected: lvl === this.targetLevel,
			});
		}

		context.currentBadge = game.i18n.format("SHADOWDARK.dialog.level_down.current_badge", {
			level: currentLevel,
		});
		context.levelOptions = levelOptions;
		context.currentBaseMaxHP = this.plan.currentBaseMaxHP;
		context.newBaseMaxHP = this.plan.newBaseMaxHP;
		context.itemsToRemove = this.plan.itemsToRemove;
		context.itemsToRemoveLabel = game.i18n.format(
			"SHADOWDARK.dialog.level_down.items_to_remove",
			{ count: this.plan.itemsToRemove.length }
		);
		context.usedLegacyEstimate = this.plan.usedLegacyEstimate;

		return context;
	}

	/** @override */
	_onRender(context, options) {
		super._onRender(context, options);

		const selectEl = this.element.querySelector('select[name="targetLevel"]');
		if (selectEl) {
			selectEl.addEventListener("change", async event => {
				const newTarget = Number(event.currentTarget.value);
				this.targetLevel = newTarget;
				this.plan = await LevelDownDialogSD.computeRevertPlan(this.actor, newTarget);
				this.render(true);
			});
		}

		const cancelBtn = this.element.querySelector('[data-action="cancel"]');
		if (cancelBtn) {
			cancelBtn.addEventListener("click", event => {
				event.preventDefault();
				this.close();
			});
		}

		if (!this._submitBound) {
			this._submitBound = true;
			this.element.addEventListener("submit", async event => {
				event.preventDefault();
				if (this._submitting) return;
				this._submitting = true;
				const submitBtn = this.element.querySelector(".sd-ld-confirm");
				if (submitBtn) submitBtn.disabled = true;
				try {
					await LevelDownDialogSD.applyRevert(this.actor, this.targetLevel);
					this.close();
				}
				finally {
					this._submitting = false;
					if (submitBtn) submitBtn.disabled = false;
				}
			});
		}
	}
}
