const PRESETS = [
	{ key: "normal", xp: 1 },
	{ key: "fabulous", xp: 3 },
	{ key: "legendary", xp: 10 },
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

export default class AwardXpDialogSD extends foundry.applications.api.HandlebarsApplicationMixin(
	foundry.applications.api.ApplicationV2
) {

	static get PRESETS() {
		return PRESETS;
	}

	static DEFAULT_OPTIONS = {
		id: "sd-award-xp-dialog",
		tag: "form",
		classes: ["shadowdark", "sd-dialog", "sd-award-xp-dialog"],
		window: {
			resizable: false,
		},
		position: {
			width: 380,
		},
		form: {
			closeOnSubmit: false,
		},
	};

	static PARTS = {
		form: {
			template: "systems/shadowdark-ptbr-system/templates/dialog/award-xp.hbs",
		},
	};

	constructor(options = {}) {
		super(options);
		this.amount = 3;
		this.reason = "";
		const pcs = AwardXpDialogSD.getPlayerActors();
		const hasOwned = pcs.some(p => p.hasPlayerOwner);
		this.selectedUuids = new Set(
			pcs.filter(p => !hasOwned || p.hasPlayerOwner).map(p => p.uuid)
		);
		this._listenersBound = false;
		this._submitting = false;
	}

	/** @override */
	get title() {
		return game.i18n.localize("SHADOWDARK.dialog.award_xp.title");
	}

	static getPlayerActors() {
		return Array.from(globalThis.game?.actors ?? [])
			.filter(a => a && a.type === "Player")
			.sort((a, b) => a.name.localeCompare(b.name))
			.map(a => {
				const level = Number(a.system?.level?.value ?? 0);
				const xp = Number(a.system?.level?.xp ?? 0);
				return {
					id: a.id,
					uuid: a.uuid,
					name: a.name,
					xp,
					nextLevelXp: level * 10,
					hasPlayerOwner: Boolean(a.hasPlayerOwner),
				};
			});
	}

	static prompt() {
		if (!globalThis.game?.user?.isGM) {
			globalThis.ui?.notifications?.error?.(
				game.i18n.localize("SHADOWDARK.error.general.gm_required")
			);
			return null;
		}
		const dialog = new AwardXpDialogSD();
		dialog.render({ force: true });
		return dialog;
	}

	static async awardXp({ actorUuids = [], amount = 1, reason = "" } = {}) {
		if (!globalThis.game?.user?.isGM) {
			globalThis.ui?.notifications?.error?.(
				game.i18n.localize("SHADOWDARK.error.general.gm_required")
			);
			return null;
		}

		const xpAmount = Math.floor(Number(amount));
		if (!Number.isFinite(xpAmount) || xpAmount < 1) {
			globalThis.ui?.notifications?.warn?.(
				game.i18n.localize("SHADOWDARK.dialog.award_xp.invalid_amount")
			);
			return null;
		}

		const uniqueUuids = [...new Set((Array.isArray(actorUuids) ? actorUuids : []).filter(Boolean))];
		const actors = [];
		for (const uuid of uniqueUuids) {
			const actor = await globalThis.fromUuid(uuid);
			if (actor?.type === "Player") actors.push(actor);
		}

		if (actors.length === 0) {
			globalThis.ui?.notifications?.warn?.(
				game.i18n.localize("SHADOWDARK.dialog.award_xp.no_actors")
			);
			return null;
		}

		const results = [];
		for (const actor of actors) {
			const level = Number(actor.system?.level?.value ?? 0);
			const prev = Number(actor.system?.level?.xp ?? 0);
			const after = prev + xpAmount;
			const nextLevelXp = level * 10;
			const readyToLevelUp = level > 0 && after >= nextLevelXp;
			await actor.update({ "system.level.xp": after });
			results.push({
				id: actor.id,
				uuid: actor.uuid,
				name: actor.name,
				prev,
				after,
				nextLevelXp,
				readyToLevelUp,
			});
		}

		const cleanReason = String(reason ?? "").trim();
		const header = game.i18n.localize("SHADOWDARK.chat.award_xp.header");
		const badge = `+${xpAmount} XP`;
		const levelTag = escapeHtml(game.i18n.localize("SHADOWDARK.chat.award_xp.ready_short"));

		const rowsHtml = results.map(r => {
			const lvlBadge = r.readyToLevelUp ? ` <span class="sd-xp-level-tag">${levelTag}</span>` : "";
			return `<div class="sd-xp-row"><span>${escapeHtml(r.name)}</span><span class="sd-xp-row-val">${r.after}/${r.nextLevelXp} XP${lvlBadge}</span></div>`;
		}).join("");

		const reasonHtml = cleanReason
			? `<div class="sd-xp-reason">${escapeHtml(cleanReason)}</div>`
			: "";

		const content = `
<div class="shadowdark chat-card sd-xp-card">
	<div class="sd-xp-card-header">
		<span>${escapeHtml(header)}</span>
		<span class="sd-xp-badge">${escapeHtml(badge)}</span>
	</div>
	<div class="sd-xp-card-body">
		${reasonHtml}
		<div class="sd-xp-rows ${cleanReason ? "has-reason" : ""}">${rowsHtml}</div>
	</div>
</div>`;

		const message = await ChatMessage.create({ content });
		return { amount: xpAmount, reason: cleanReason, results, message };
	}

	/** @override */
	async _prepareContext(_options) {
		const presets = PRESETS.map(p => ({
			key: p.key,
			xp: p.xp,
			label: game.i18n.format(`SHADOWDARK.dialog.award_xp.preset_${p.key}`, { xp: p.xp }),
			active: this.amount === p.xp,
		}));

		const actors = AwardXpDialogSD.getPlayerActors().map(a => ({
			...a,
			checked: this.selectedUuids.has(a.uuid),
		}));

		return {
			presets,
			amount: this.amount,
			reason: this.reason,
			actors,
			hasActors: actors.length > 0,
			canSubmit: actors.some(a => a.checked) && this.amount >= 1,
		};
	}

	/** @override */
	_onRender(_context, _options) {
		if (this._listenersBound || !this.element) return;
		this._listenersBound = true;

		this.element.addEventListener("click", event => {
			const presetBtn = event.target.closest("[data-action='set-preset']");
			if (presetBtn) {
				event.preventDefault();
				const xp = Math.max(1, Number(presetBtn.dataset.xp) || 1);
				this.amount = xp;
				this.render();
				return;
			}
			const selectAllBtn = event.target.closest("[data-action='select-all']");
			if (selectAllBtn) {
				event.preventDefault();
				this.selectedUuids = new Set(AwardXpDialogSD.getPlayerActors().map(a => a.uuid));
				this.render();
				return;
			}
			const selectNoneBtn = event.target.closest("[data-action='select-none']");
			if (selectNoneBtn) {
				event.preventDefault();
				this.selectedUuids.clear();
				this.render();
				return;
			}
			const cancelBtn = event.target.closest("[data-action='cancel']");
			if (cancelBtn) {
				event.preventDefault();
				this.close();
			}
		});

		this.element.addEventListener("input", event => {
			const el = event.target;
			if (el?.name === "amount") {
				this.amount = Math.max(1, Math.floor(Number(el.value) || 0));
			}
			else if (el?.name === "reason") {
				this.reason = el.value ?? "";
			}
		});

		this.element.addEventListener("change", event => {
			const el = event.target;
			if (el?.name === "actorUuid" && el.value) {
				if (el.checked) this.selectedUuids.add(el.value);
				else this.selectedUuids.delete(el.value);
			}
		});

		this.element.addEventListener("submit", async event => {
			event.preventDefault();
			if (this._submitting) return;
			this._submitting = true;
			try {
				const result = await AwardXpDialogSD.awardXp({
					actorUuids: [...this.selectedUuids],
					amount: this.amount,
					reason: this.reason,
				});
				if (result) await this.close();
			}
			finally {
				this._submitting = false;
			}
		});
	}
}
