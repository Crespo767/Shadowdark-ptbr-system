import { renderDndRollBox } from "../utils/RollBoxSD.mjs";

const SYS_ID = "shadowdark-ptbr-system";

const TIERS = [
	{ cost: 30, bonus: 0, label: "30 PO" },
	{ cost: 100, bonus: 1, label: "100 PO" },
	{ cost: 300, bonus: 2, label: "300 PO" },
	{ cost: 600, bonus: 3, label: "600 PO" },
	{ cost: 900, bonus: 4, label: "900 PO" },
	{ cost: 1200, bonus: 5, label: "1.200 PO" },
	{ cost: 1800, bonus: 6, label: "1.800 PO" },
];

const OUTCOMES = [
	{ min: 1, max: 1, xp: 2, lossPct: 0, grantLuck: false, textKey: "SHADOWDARK.chat.carousing.outcome_1" },
	{ min: 2, max: 2, xp: 2, lossPct: 20, grantLuck: false, textKey: "SHADOWDARK.chat.carousing.outcome_2" },
	{ min: 3, max: 3, xp: 3, lossPct: 15, grantLuck: false, textKey: "SHADOWDARK.chat.carousing.outcome_3" },
	{ min: 4, max: 4, xp: 3, lossPct: 10, grantLuck: false, textKey: "SHADOWDARK.chat.carousing.outcome_4" },
	{ min: 5, max: 5, xp: 3, lossPct: 10, grantLuck: false, textKey: "SHADOWDARK.chat.carousing.outcome_5" },
	{ min: 6, max: 6, xp: 4, lossPct: 5, grantLuck: false, textKey: "SHADOWDARK.chat.carousing.outcome_6" },
	{ min: 7, max: 7, xp: 4, lossPct: 0, grantLuck: false, textKey: "SHADOWDARK.chat.carousing.outcome_7" },
	{ min: 8, max: 8, xp: 4, lossPct: 0, grantLuck: true, textKey: "SHADOWDARK.chat.carousing.outcome_8" },
	{ min: 9, max: 9, xp: 5, lossPct: 0, grantLuck: false, textKey: "SHADOWDARK.chat.carousing.outcome_9" },
	{ min: 10, max: 10, xp: 5, lossPct: 0, grantLuck: true, textKey: "SHADOWDARK.chat.carousing.outcome_10" },
	{ min: 11, max: 11, xp: 5, lossPct: 0, grantLuck: false, textKey: "SHADOWDARK.chat.carousing.outcome_11" },
	{ min: 12, max: 12, xp: 5, lossPct: 0, grantLuck: false, textKey: "SHADOWDARK.chat.carousing.outcome_12" },
	{ min: 13, max: 13, xp: 6, lossPct: 0, grantLuck: false, textKey: "SHADOWDARK.chat.carousing.outcome_13" },
	{ min: 14, max: Infinity, xp: 6, lossPct: 0, grantLuck: false, textKey: "SHADOWDARK.chat.carousing.outcome_14" },
];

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

function formatGp(val) {
	return `${Math.max(0, Math.floor(Number(val ?? 0))).toLocaleString("pt-BR")} PO`;
}

export default class CarousingDialogSD extends foundry.applications.api.HandlebarsApplicationMixin(
	foundry.applications.api.ApplicationV2
) {

	static get TIERS() {
		return TIERS;
	}

	static get OUTCOMES() {
		return OUTCOMES;
	}

	static DEFAULT_OPTIONS = {
		id: "sd-carousing-dialog",
		tag: "form",
		classes: ["shadowdark", "sd-dialog", "sd-carousing-dialog"],
		window: {
			resizable: false,
		},
		position: {
			width: 360,
		},
		form: {
			closeOnSubmit: false,
		},
	};

	static PARTS = {
		form: {
			template: "systems/shadowdark-ptbr-system/templates/dialog/carousing.hbs",
		},
	};

	constructor(actor, options = {}) {
		super(options);
		this.actor = actor;
		const gp = Number(actor?.system?.coins?.gp ?? 0);
		const affordable = TIERS.filter(t => gp >= t.cost);
		this.selectedCost = affordable.length > 0 ? affordable[affordable.length - 1].cost : null;
		this._listenersBound = false;
		this._submitting = false;
	}

	/** @override */
	get title() {
		return game.i18n.localize("SHADOWDARK.dialog.carousing.title");
	}

	static _isPulpMode() {
		try {
			return Boolean(game.settings?.get?.(SYS_ID, "usePulpMode"));
		}
		catch {
			return false;
		}
	}

	static getOutcome(total) {
		const n = Math.floor(Number(total ?? 1));
		return OUTCOMES.find(o => n >= o.min && n <= o.max) ?? OUTCOMES[0];
	}

	static prompt(actor) {
		if (!actor || actor.type !== "Player") return null;
		if (!(globalThis.game?.user?.isGM || actor.isOwner)) {
			globalThis.ui?.notifications?.warn?.(
				game.i18n.localize("SHADOWDARK.dialog.carousing.no_permission")
			);
			return null;
		}
		const dialog = new CarousingDialogSD(actor);
		dialog.render({ force: true });
		return dialog;
	}

	static async _showDice3D(roll) {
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
	}

	static async executeCarousing(actor, tierCost, { forcedRoll = null } = {}) {
		if (!actor || actor.type !== "Player") return null;
		if (!(globalThis.game?.user?.isGM || actor.isOwner)) {
			globalThis.ui?.notifications?.warn?.(
				game.i18n.localize("SHADOWDARK.dialog.carousing.no_permission")
			);
			return null;
		}

		const tier = TIERS.find(t => t.cost === Number(tierCost));
		if (!tier) return null;

		const currentGp = Math.max(0, Math.floor(Number(actor.system?.coins?.gp ?? 0)));
		if (currentGp < tier.cost) {
			globalThis.ui?.notifications?.warn?.(
				game.i18n.format("SHADOWDARK.dialog.carousing.insufficient_gold", { cost: tier.label })
			);
			return null;
		}

		const roll = forcedRoll ?? new Roll(tier.bonus > 0 ? "1d8 + @bonus" : "1d8", { bonus: tier.bonus });
		if (!roll._evaluated) {
			await roll.evaluate();
		}
		await this._showDice3D(roll);

		const total = Number(roll.total ?? 1);
		const outcome = this.getOutcome(total);

		const gpAfterCost = currentGp - tier.cost;
		const lossGp = outcome.lossPct > 0 ? Math.floor((gpAfterCost * outcome.lossPct) / 100) : 0;
		const finalGp = Math.max(0, gpAfterCost - lossGp);

		const level = Number(actor.system?.level?.value ?? 0);
		const currentXp = Number(actor.system?.level?.xp ?? 0);
		const newXp = currentXp + outcome.xp;
		const nextLevelXp = level * 10;
		const readyToLevelUp = level > 0 && newXp >= nextLevelXp;

		const updateData = {
			"system.coins.gp": finalGp,
			"system.level.xp": newXp,
		};

		let luckGranted = false;
		let luckAlreadyOwned = false;
		if (outcome.grantLuck) {
			const isPulp = this._isPulpMode();
			if (isPulp) {
				const rem = Number(actor.system?.luck?.remaining ?? 0);
				updateData["system.luck.available"] = true;
				updateData["system.luck.remaining"] = rem + 1;
				luckGranted = true;
			}
			else if (!actor.system?.luck?.available) {
				updateData["system.luck.available"] = true;
				luckGranted = true;
			}
			else {
				luckAlreadyOwned = true;
			}
		}

		await actor.update(updateData);

		const formulaLabel = tier.bonus > 0 ? `1d8 + ${tier.bonus}` : "1d8";
		const header = game.i18n.localize("SHADOWDARK.chat.carousing.header");
		const rollBoxHtml = renderDndRollBox({
			formula: formulaLabel,
			total,
		});
		const outcomeText = game.i18n.localize(outcome.textKey);
		const xpBadge = game.i18n.format("SHADOWDARK.chat.carousing.xp_badge", {
			xp: outcome.xp,
			current: newXp,
			next: nextLevelXp,
		});
		const xpTagHtml = `<span class="sd-carousing-tag is-xp">${escapeHtml(xpBadge)}</span>`;
		const extraBadges = [];
		if (readyToLevelUp) {
			extraBadges.push(`<span class="sd-carousing-tag is-level">${escapeHtml(game.i18n.localize("SHADOWDARK.chat.carousing.ready_level_up"))}</span>`);
		}
		if (lossGp > 0) {
			const lossLabel = game.i18n.format("SHADOWDARK.chat.carousing.loss_badge", {
				loss: formatGp(lossGp),
				pct: outcome.lossPct,
			});
			extraBadges.push(`<span class="sd-carousing-tag is-loss">${escapeHtml(lossLabel)}</span>`);
		}
		if (luckGranted) {
			extraBadges.push(`<span class="sd-carousing-tag is-luck">${escapeHtml(game.i18n.localize("SHADOWDARK.chat.carousing.luck_badge"))}</span>`);
		}
		else if (luckAlreadyOwned) {
			extraBadges.push(`<span class="sd-carousing-tag is-neutral">${escapeHtml(game.i18n.localize("SHADOWDARK.chat.carousing.luck_already"))}</span>`);
		}

		const xpLabel = game.i18n.localize("SHADOWDARK.chat.carousing.label_xp_gained");
		const goldLabel = game.i18n.localize("SHADOWDARK.chat.carousing.label_gold_spent");
		const goldSummary = game.i18n.format("SHADOWDARK.chat.carousing.gold_summary", {
			cost: tier.label,
			balance: formatGp(finalGp),
		});
		const extraTagsHtml = extraBadges.length > 0
			? `<div class="sd-carousing-extra-tags">${extraBadges.join("")}</div>`
			: "";

		const content = `
<div class="shadowdark chat-card sd-carousing-card">
	<div class="sd-carousing-card-header">
		<span>${escapeHtml(header)}</span>
	</div>
	<div class="sd-carousing-card-body">
		${rollBoxHtml}
		<p class="sd-carousing-text">${escapeHtml(outcomeText)}</p>
		<div class="sd-carousing-meta">
			<div class="sd-carousing-meta-row">
				<span class="sd-carousing-meta-label">${escapeHtml(xpLabel)}</span>
				${xpTagHtml}
			</div>
			<div class="sd-carousing-meta-row">
				<span class="sd-carousing-meta-label">${escapeHtml(goldLabel)}</span>
				<span class="sd-carousing-meta-val">${escapeHtml(goldSummary)}</span>
			</div>
			${extraTagsHtml}
		</div>
	</div>
</div>`;

		const speaker = globalThis.ChatMessage?.getSpeaker
			? globalThis.ChatMessage.getSpeaker({ actor })
			: { alias: actor.name };

		const message = await ChatMessage.create({ content, speaker });

		return {
			tier,
			total,
			outcome,
			lossGp,
			finalGp,
			newXp,
			readyToLevelUp,
			luckGranted,
			luckAlreadyOwned,
			message,
		};
	}

	/** @override */
	async _prepareContext(_options) {
		const gp = Math.max(0, Math.floor(Number(this.actor?.system?.coins?.gp ?? 0)));
		const level = Number(this.actor?.system?.level?.value ?? 0);
		const xp = Number(this.actor?.system?.level?.xp ?? 0);
		const nextLevelXp = level * 10;

		const tiers = TIERS.map((t, idx) => ({
			cost: t.cost,
			bonus: t.bonus,
			label: t.label,
			disabled: gp < t.cost,
			selected: this.selectedCost === t.cost,
			fullWidth: idx === TIERS.length - 1,
		}));

		const selectedTier = TIERS.find(t => t.cost === this.selectedCost) ?? null;
		const canSubmit = Boolean(selectedTier && gp >= selectedTier.cost);
		const submitLabel = canSubmit
			? game.i18n.format("SHADOWDARK.dialog.carousing.submit_btn", { cost: selectedTier.label })
			: game.i18n.localize("SHADOWDARK.dialog.carousing.insufficient_btn");

		return {
			actorName: this.actor?.name ?? "",
			gpLabel: formatGp(gp),
			xp,
			nextLevelXp,
			tiers,
			canSubmit,
			submitLabel,
			submitting: this._submitting,
		};
	}

	/** @override */
	_onRender(_context, _options) {
		if (this._listenersBound || !this.element) return;
		this._listenersBound = true;

		this.element.addEventListener("click", event => {
			const tierBtn = event.target.closest("[data-action='select-tier']");
			if (tierBtn && !tierBtn.disabled) {
				event.preventDefault();
				const cost = Number(tierBtn.dataset.cost);
				if (Number.isFinite(cost)) {
					this.selectedCost = cost;
					this.render();
				}
				return;
			}
			const cancelBtn = event.target.closest("[data-action='cancel']");
			if (cancelBtn) {
				event.preventDefault();
				this.close();
			}
		});

		this.element.addEventListener("submit", async event => {
			event.preventDefault();
			if (this._submitting || !this.selectedCost) return;
			this._submitting = true;
			try {
				const result = await CarousingDialogSD.executeCarousing(this.actor, this.selectedCost);
				if (result) await this.close();
			}
			finally {
				this._submitting = false;
			}
		});
	}
}
