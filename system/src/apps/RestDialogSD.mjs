import SpellMishapSD from "../system/SpellMishapSD.mjs";
import TurnUndeadSD from "../system/TurnUndeadSD.mjs";

export default class RestDialogSD extends foundry.applications.api.HandlebarsApplicationMixin(
	foundry.applications.api.ApplicationV2
) {

	static DEFAULT_OPTIONS = {
		id: "sd-rest-dialog",
		tag: "form",
		classes: ["shadowdark", "sd-dialog", "sd-rest-dialog"],
		window: {
			resizable: false,
		},
		position: {
			width: 390,
		},
		form: {
			closeOnSubmit: false,
		},
	};

	static PARTS = {
		form: {
			template: "systems/shadowdark-ptbr-system/templates/dialog/rest.hbs",
		},
	};

	constructor(actor, initialMode = "ration", options = {}) {
		super(options);
		this.actor = actor;
		this.mode = initialMode;
	}

	/** @override */
	get title() {
		return game.i18n.localize("SHADOWDARK.dialog.rest.title");
	}

	/**
	 * Determines whether an embedded item counts as a consumable ration.
	 * @param {Item} item
	 * @returns {boolean}
	 */
	static isRationItem(item) {
		if (!item || item.type !== "Basic") return false;
		if (Number(item.system?.quantity ?? 0) <= 0) return false;
		const origName = item.flags?.["shadowdark-ptbr-system"]?.originalName;
		if (origName === "Rations") return true;
		const normalized = String(item.name ?? "")
			.normalize("NFD")
			.replace(/[\u0300-\u036f]/g, "")
			.trim();
		return /\brac(?:ao|oes)\b|\brations?\b/i.test(normalized);
	}

	/**
	 * Finds all carried (non-stashed) ration stacks ordered smallest-first so partial
	 * stacks are depleted cleanly before full ones.
	 * @param {Actor} actor
	 * @returns {{ items: Item[], totalRations: number }}
	 */
	static findRations(actor) {
		const items = Array.from(actor?.items ?? [])
			.filter(i => this.isRationItem(i) && !i.system?.stashed)
			.sort((a, b) => Number(a.system?.quantity ?? 0) - Number(b.system?.quantity ?? 0));
		const totalRations = items.reduce((sum, i) => sum + Number(i.system?.quantity ?? 0), 0);
		return { items, totalRations };
	}

	/**
	 * Computes what HP, spells, class abilities, and rations will change for `mode`.
	 * @param {Actor} actor
	 * @param {"ration"|"inn"|"none"} [mode="ration"]
	 * @returns {object}
	 */
	static computeRestPlan(actor, mode = "ration") {
		const safeMode = ["ration", "inn", "none"].includes(mode) ? mode : "ration";
		const rations = this.findRations(actor);

		const hpCurrent = Number(actor?.system?.attributes?.hp?.value ?? 0);
		const hpMax = Number(actor?.system?.attributes?.hp?.max ?? 0);
		const healsHp = safeMode === "ration" || safeMode === "inn";
		const hpAfter = healsHp ? Math.max(hpCurrent, hpMax) : hpCurrent;
		const hpGained = Math.max(0, hpAfter - hpCurrent);

		const allItems = Array.from(actor?.items ?? []);
		const lostSpells = allItems
			.filter(i => i.type === "Spell" && Boolean(i.system?.lost) && !SpellMishapSD.hasPenance(i))
			.map(i => ({
				id: i.id,
				name: i.name,
				img: i.img,
			}));

		const penanceSpells = allItems
			.filter(i => i.type === "Spell" && SpellMishapSD.hasPenance(i))
			.map(i => ({
				id: i.id,
				name: i.name,
				img: i.img,
			}));

		const abilitiesToRestore = allItems
			.filter(i => {
				if (i.type !== "Class Ability") return false;
				const isLost = Boolean(i.system?.lost);
				const hasMissingUses = Boolean(i.system?.limitedUses)
					&& Number(i.system?.uses?.available ?? 0) < Number(i.system?.uses?.max ?? 0);
				return isLost || hasMissingUses;
			})
			.map(i => ({
				id: i.id,
				name: i.name,
				img: i.img,
				lost: Boolean(i.system?.lost),
				limitedUses: Boolean(i.system?.limitedUses),
				available: Number(i.system?.uses?.available ?? 0),
				max: Number(i.system?.uses?.max ?? 0),
			}));

		const rationToConsume = safeMode === "ration" ? (rations.items[0] ?? null) : null;
		const hasRation = rations.totalRations > 0;
		const canConfirm = safeMode !== "ration" || hasRation;

		return {
			mode: safeMode,
			hpCurrent,
			hpMax,
			healsHp,
			hpAfter,
			hpGained,
			lostSpells,
			penanceSpells,
			abilitiesToRestore,
			totalRations: rations.totalRations,
			hasRation,
			rationToConsume,
			rationsAfter: safeMode === "ration" && hasRation
				? Math.max(0, rations.totalRations - 1)
				: rations.totalRations,
			canConfirm,
		};
	}

	/**
	 * Applies an 8-hour rest to `actor`, updating HP, spells, class abilities, rations,
	 * and posting a summary card to chat.
	 * @param {Actor} actor
	 * @param {"ration"|"inn"|"none"} [mode="ration"]
	 * @returns {Promise<object|null>}
	 */
	static async applyRest(actor, mode = "ration") {
		const plan = this.computeRestPlan(actor, mode);
		if (plan.mode === "ration" && !plan.rationToConsume) {
			ui.notifications?.warn?.(game.i18n.localize("SHADOWDARK.dialog.rest.no_rations_warning"));
			return null;
		}

		// 1) Update actor HP when the rest mode heals
		if (plan.healsHp && plan.hpAfter !== plan.hpCurrent) {
			await actor.update({ "system.attributes.hp.value": plan.hpAfter });
		}

		// 2) Restore lost spells, class abilities, and decrement/delete ration stack
		const itemUpdates = [];
		const itemDeletes = [];

		for (const spell of plan.lostSpells) {
			itemUpdates.push({
				_id: spell.id,
				"system.lost": false,
			});
		}

		for (const ability of plan.abilitiesToRestore) {
			const update = { _id: ability.id };
			if (ability.lost) update["system.lost"] = false;
			if (ability.limitedUses) update["system.uses.available"] = ability.max;
			itemUpdates.push(update);
		}

		if (plan.mode === "ration" && plan.rationToConsume) {
			const qty = Number(plan.rationToConsume.system?.quantity ?? 0);
			if (qty > 1) {
				itemUpdates.push({
					_id: plan.rationToConsume.id,
					"system.quantity": qty - 1,
				});
			}
			else {
				itemDeletes.push(plan.rationToConsume.id);
			}
		}

		if (itemUpdates.length > 0) {
			await actor.updateEmbeddedDocuments("Item", itemUpdates);
		}
		if (itemDeletes.length > 0) {
			await actor.deleteEmbeddedDocuments("Item", itemDeletes);
		}

		// 3) Post chat summary card
		const esc = val => (foundry.utils?.escapeHTML
			? foundry.utils.escapeHTML(String(val ?? ""))
			: String(val ?? "")
				.replace(/&/g, "&amp;")
				.replace(/</g, "&lt;")
				.replace(/>/g, "&gt;")
				.replace(/"/g, "&quot;"));

		const modeLabel = game.i18n.localize(`SHADOWDARK.dialog.rest.mode_${plan.mode}`);
		const header = game.i18n.localize("SHADOWDARK.chat.rest.header");
		const hpLabel = game.i18n.localize("SHADOWDARK.chat.rest.hp_short");
		const hpVal = plan.healsHp
			? `${plan.hpCurrent}/${plan.hpMax} → ${plan.hpAfter}/${plan.hpMax}`
			: `${plan.hpCurrent}/${plan.hpMax} (${game.i18n.localize("SHADOWDARK.dialog.rest.hp_no_heal")})`;

		const kvRows = [
			`<div class="sd-rest-row"><span class="sd-rest-label">${esc(hpLabel)}</span><span class="sd-rest-val">${esc(hpVal)}</span></div>`,
		];
		if (plan.mode === "ration") {
			kvRows.push(
				`<div class="sd-rest-row"><span class="sd-rest-label">${esc(game.i18n.localize("SHADOWDARK.dialog.rest.rations_label"))}</span><span class="sd-rest-val">${plan.totalRations} → ${plan.rationsAfter}</span></div>`
			);
		}

		const sections = [];
		if (plan.lostSpells.length > 0) {
			const chips = plan.lostSpells
				.map(s => `<span class="sd-rest-chip">${esc(TurnUndeadSD.getDisplaySpellName(s))}</span>`)
				.join("");
			sections.push(
				`<div class="sd-rest-section"><div class="sd-rest-sec-head">${esc(game.i18n.localize("SHADOWDARK.chat.rest.spells_restored_label"))}</div><div class="sd-rest-chips">${chips}</div></div>`
			);
		}
		if (plan.penanceSpells.length > 0) {
			const chips = plan.penanceSpells
				.map(s => `<span class="sd-rest-chip is-blocked">${esc(TurnUndeadSD.getDisplaySpellName(s))}</span>`)
				.join("");
			sections.push(
				`<div class="sd-rest-section"><div class="sd-rest-sec-head is-blocked">${esc(game.i18n.localize("SHADOWDARK.dialog.rest.spells_blocked_label"))}</div><div class="sd-rest-chips">${chips}</div></div>`
			);
		}
		if (plan.abilitiesToRestore.length > 0) {
			const chips = plan.abilitiesToRestore
				.map(a => `<span class="sd-rest-chip is-ability">${esc(a.name)}</span>`)
				.join("");
			sections.push(
				`<div class="sd-rest-section"><div class="sd-rest-sec-head">${esc(game.i18n.localize("SHADOWDARK.chat.rest.abilities_short"))}</div><div class="sd-rest-chips">${chips}</div></div>`
			);
		}

		const content = `
<div class="shadowdark chat-card sd-rest-card">
	<div class="sd-rest-card-header">
		<span>${esc(header)}</span>
		<span class="sd-rest-badge">${esc(modeLabel)}</span>
	</div>
	<div class="sd-rest-card-body">
		<div class="sd-rest-kv">${kvRows.join("")}</div>
		${sections.join("")}
	</div>
</div>`;

		await ChatMessage.create({
			speaker: ChatMessage.getSpeaker({ actor }),
			content,
		});

		ui.notifications?.info?.(
			game.i18n.format("SHADOWDARK.dialog.rest.success", { name: actor.name })
		);

		return plan;
	}

	/**
	 * Opens the RestDialogSD modal for the given actor.
	 * @param {Actor} actor
	 */
	static prompt(actor) {
		if (!actor || !actor.isOwner) return null;

		const existing = Object.values(ui.windows ?? {}).find(
			w => w instanceof RestDialogSD && w.actor?.id === actor.id
		);
		if (existing) {
			existing.bringToTop?.();
			return existing;
		}

		const dialog = new RestDialogSD(actor, "ration");
		dialog.render({ force: true });
		return dialog;
	}

	/** @override */
	async _prepareContext(options) {
		const context = await super._prepareContext(options);
		const plan = RestDialogSD.computeRestPlan(this.actor, this.mode);

		context.mode = plan.mode;
		context.isRationMode = plan.mode === "ration";
		context.isInnMode = plan.mode === "inn";
		context.isNoneMode = plan.mode === "none";

		context.rationsBadge = game.i18n.format("SHADOWDARK.dialog.rest.rations_badge", {
			count: plan.totalRations,
		});
		context.hasRation = plan.hasRation;
		context.canConfirm = plan.canConfirm;

		context.modeHint = (plan.mode === "ration" && !plan.hasRation)
			? game.i18n.localize("SHADOWDARK.dialog.rest.no_rations_warning")
			: game.i18n.localize(`SHADOWDARK.dialog.rest.hint_${plan.mode}`);
		context.hintIsWarning = (plan.mode === "ration" && !plan.hasRation) || plan.mode === "none";

		context.healsHp = plan.healsHp;
		context.hpSummary = plan.healsHp
			? `${plan.hpCurrent}/${plan.hpMax} → ${plan.hpAfter}/${plan.hpMax}`
			: `${plan.hpCurrent}/${plan.hpMax} (${game.i18n.localize("SHADOWDARK.dialog.rest.hp_no_heal")})`;

		context.hasLostSpells = plan.lostSpells.length > 0;
		context.hasPenanceSpells = plan.penanceSpells.length > 0;
		context.hasAnySpellItems = context.hasLostSpells || context.hasPenanceSpells;
		context.lostSpells = plan.lostSpells;
		context.penanceSpells = plan.penanceSpells;
		context.spellsSummary = context.hasLostSpells
			? game.i18n.format("SHADOWDARK.dialog.rest.spells_restored", { count: plan.lostSpells.length })
			: game.i18n.localize("SHADOWDARK.dialog.rest.none_pending");
		context.spellsList = plan.lostSpells.map(s => s.name).join(", ");

		context.hasAbilitiesToRestore = plan.abilitiesToRestore.length > 0;
		context.abilitiesSummary = context.hasAbilitiesToRestore
			? game.i18n.format("SHADOWDARK.dialog.rest.abilities_restored", { count: plan.abilitiesToRestore.length })
			: game.i18n.localize("SHADOWDARK.dialog.rest.none_pending");
		context.abilitiesList = plan.abilitiesToRestore
			.map(a => a.limitedUses ? `${a.name} (${a.available}/${a.max} → ${a.max}/${a.max})` : a.name)
			.join(", ");

		context.rationsSummary = (plan.mode === "ration" && plan.hasRation)
			? `${plan.totalRations} → ${plan.rationsAfter}`
			: (plan.mode === "ration"
				? game.i18n.localize("SHADOWDARK.dialog.rest.rations_missing")
				: game.i18n.localize("SHADOWDARK.dialog.rest.rations_not_consumed"));

		return context;
	}

	/** @override */
	_onRender(context, options) {
		super._onRender(context, options);

		this.element.querySelectorAll("[data-mode]").forEach(btn => {
			btn.addEventListener("click", event => {
				event.preventDefault();
				const newMode = event.currentTarget.dataset.mode;
				if (!newMode || newMode === this.mode) return;
				this.mode = newMode;
				this.render(true);
			});
		});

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
				const submitBtn = this.element.querySelector(".sd-rest-confirm");
				if (submitBtn?.disabled) return;
				this._submitting = true;
				if (submitBtn) submitBtn.disabled = true;
				try {
					const result = await RestDialogSD.applyRest(this.actor, this.mode);
					if (result) this.close();
				}
				finally {
					this._submitting = false;
					if (submitBtn) submitBtn.disabled = false;
				}
			});
		}
	}
}
