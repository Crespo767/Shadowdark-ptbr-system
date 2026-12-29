const SYS_ID = "shadowdark-ptbr-system";

export default class PassLuckDialogSD extends foundry.applications.api.HandlebarsApplicationMixin(
	foundry.applications.api.ApplicationV2
) {

	static DEFAULT_OPTIONS = {
		id: "sd-pass-luck-dialog",
		tag: "form",
		classes: ["shadowdark", "sd-dialog", "sd-pass-luck-dialog"],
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
			template: "systems/shadowdark-ptbr-system/templates/dialog/pass-luck.hbs",
		},
	};

	constructor(actor, options = {}) {
		super(options);
		this.actor = actor;
		const recipients = PassLuckDialogSD.getRecipients(actor);
		const firstEligible = recipients.find(r => !r.disabled);
		this.selectedRecipientUuid = firstEligible?.uuid ?? "";
	}

	/** @override */
	get title() {
		return game.i18n.localize("SHADOWDARK.dialog.pass_luck.title");
	}

	static _isPulpMode() {
		return Boolean(game.settings.get(SYS_ID, "usePulpMode"));
	}

	/**
	 * Lists all other Player actors as potential recipients for a Luck Token.
	 * @param {Actor} sourceActor
	 * @returns {Array<object>}
	 */
	static getRecipients(sourceActor) {
		const isPulp = this._isPulpMode();
		const actors = Array.from(game.actors ?? [])
			.filter(a => a && a.type === "Player" && a.id !== sourceActor?.id)
			.sort((a, b) => a.name.localeCompare(b.name));

		return actors.map(a => {
			const available = Boolean(a.system?.luck?.available);
			const remaining = Number(a.system?.luck?.remaining ?? 0);
			const disabled = !isPulp && available;
			const statusLabel = isPulp
				? game.i18n.format("SHADOWDARK.dialog.pass_luck.count_badge", { count: remaining })
				: game.i18n.localize(
					available
						? "SHADOWDARK.dialog.pass_luck.has_luck"
						: "SHADOWDARK.dialog.pass_luck.no_luck_badge"
				);
			return {
				id: a.id,
				uuid: a.uuid,
				name: a.name,
				img: a.img || "icons/svg/mystery-man.svg",
				count: isPulp ? remaining : (available ? 1 : 0),
				disabled,
				statusLabel,
			};
		});
	}

	/**
	 * Credits 1 Luck Token to `toActor` and posts the transfer message in chat.
	 */
	static async applyReceiveLuck(toActor, fromActor = null, fromName = "") {
		if (!toActor) return false;
		const isPulp = this._isPulpMode();
		if (isPulp) {
			const current = Number(toActor.system?.luck?.remaining ?? 0);
			await toActor.update({ "system.luck.remaining": current + 1 });
		}
		else {
			await toActor.update({ "system.luck.available": true });
		}

		const senderName = fromName || fromActor?.name || "";
		const esc = val => (globalThis.foundry?.utils?.escapeHTML
			? globalThis.foundry.utils.escapeHTML(String(val ?? ""))
			: String(val ?? "")
				.replace(/&/g, "&amp;")
				.replace(/</g, "&lt;")
				.replace(/>/g, "&gt;")
				.replace(/"/g, "&quot;"));
		const header = game.i18n.localize("SHADOWDARK.chat.luck_token.header");
		const badge = game.i18n.localize("SHADOWDARK.chat.luck_token.badge_transferred");
		const content = `
<div class="shadowdark chat-card sd-luck-card">
	<div class="sd-luck-card-header">
		<span>${esc(header)}</span>
		<span class="sd-luck-badge">${esc(badge)}</span>
	</div>
	<div class="sd-luck-card-body">
		<div class="sd-luck-transfer">
			<span>${esc(senderName)}</span>
			<span class="sd-luck-arrow">→</span>
			<span>${esc(toActor.name)}</span>
		</div>
	</div>
</div>`;
		await ChatMessage.create({
			speaker: ChatMessage.getSpeaker({ actor: fromActor ?? toActor }),
			content,
			user: game.user?.id,
		});
		return true;
	}

	/**
	 * Handles `passLuckToken` socket event on the active GM client.
	 */
	static async handlePassLuckSocket(payload = {}) {
		const toActor = payload.toActorUuid ? await fromUuid(payload.toActorUuid) : null;
		if (!toActor) return false;
		const fromActor = payload.fromActorUuid ? await fromUuid(payload.fromActorUuid) : null;
		return await this.applyReceiveLuck(toActor, fromActor, payload.fromName || fromActor?.name || "");
	}

	/**
	 * Transfers 1 Luck Token from `fromActor` to `toActor`, routing the credit
	 * through the GM via socket when the current user doesn't own `toActor`.
	 */
	static async transferLuck(fromActor, toActor) {
		if (!fromActor?.system?.hasLuckToken) {
			ui.notifications?.warn?.(game.i18n.localize("SHADOWDARK.dialog.pass_luck.no_luck"));
			return false;
		}
		if (!toActor || toActor.type !== "Player" || toActor.id === fromActor.id) {
			return false;
		}

		const isPulp = this._isPulpMode();
		if (!isPulp && Boolean(toActor.system?.luck?.available)) {
			ui.notifications?.warn?.(
				game.i18n.format("SHADOWDARK.dialog.pass_luck.already_has_luck", { name: toActor.name })
			);
			return false;
		}

		const canUpdateTarget = Boolean(toActor.isOwner || game.user?.isGM);
		if (!canUpdateTarget) {
			const hasActiveGM = Boolean(
				game.users?.activeGM ?? game.users?.some?.(u => u.isGM && u.active)
			);
			if (!hasActiveGM || typeof game.socket?.emit !== "function") {
				ui.notifications?.warn?.(game.i18n.localize("SHADOWDARK.dialog.pass_luck.no_gm"));
				return false;
			}
			const spent = await fromActor.system.useLuckToken(false);
			if (!spent) return false;

			game.socket.emit(`system.${SYS_ID}`, {
				type: "passLuckToken",
				payload: {
					fromActorUuid: fromActor.uuid,
					fromName: fromActor.name,
					toActorUuid: toActor.uuid,
				},
			});
			return true;
		}

		const spent = await fromActor.system.useLuckToken(false);
		if (!spent) return false;

		await this.applyReceiveLuck(toActor, fromActor, fromActor.name);
		return true;
	}

	/**
	 * Opens the PassLuckDialogSD modal for `actor`.
	 */
	static prompt(actor) {
		if (!actor || !actor.isOwner) return null;
		if (!actor.system?.hasLuckToken) {
			ui.notifications?.warn?.(game.i18n.localize("SHADOWDARK.dialog.pass_luck.no_luck"));
			return null;
		}
		const recipients = this.getRecipients(actor);
		if (recipients.length === 0) {
			ui.notifications?.warn?.(game.i18n.localize("SHADOWDARK.dialog.pass_luck.no_allies"));
			return null;
		}

		const existing = Object.values(ui.windows ?? {}).find(
			w => w instanceof PassLuckDialogSD && w.actor?.id === actor.id
		);
		if (existing) {
			existing.bringToTop?.();
			return existing;
		}

		const dialog = new PassLuckDialogSD(actor);
		dialog.render({ force: true });
		return dialog;
	}

	/** @override */
	async _prepareContext(options) {
		const context = await super._prepareContext(options);
		const recipients = PassLuckDialogSD.getRecipients(this.actor).map(r => ({
			...r,
			selected: !r.disabled && r.uuid === this.selectedRecipientUuid,
		}));
		context.recipients = recipients;
		context.canConfirm = recipients.some(r => r.selected);
		context.heading = game.i18n.localize("SHADOWDARK.dialog.pass_luck.heading");
		return context;
	}

	_syncSelectionUI() {
		const rows = this.element?.querySelectorAll?.(".sd-pass-luck-row") ?? [];
		let hasSelected = false;
		rows.forEach(row => {
			const isSelected = !row.classList.contains("is-disabled")
				&& row.dataset.actorUuid === this.selectedRecipientUuid;
			row.classList.toggle("is-selected", isSelected);
			if (isSelected) hasSelected = true;
		});
		const confirmBtn = this.element?.querySelector?.(".sd-pass-luck-confirm");
		if (confirmBtn) confirmBtn.disabled = !hasSelected;
	}

	/** @override */
	_onRender(context, options) {
		super._onRender(context, options);

		this.element.querySelectorAll(".sd-pass-luck-row").forEach(row => {
			const select = () => {
				if (row.classList.contains("is-disabled")) return;
				this.selectedRecipientUuid = row.dataset.actorUuid;
				this._syncSelectionUI();
			};
			row.addEventListener("click", event => {
				event.preventDefault();
				select();
			});
			row.addEventListener("keydown", event => {
				if (event.key !== "Enter" && event.key !== " ") return;
				event.preventDefault();
				select();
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
				if (this._submitting || !this.selectedRecipientUuid) return;
				const confirmBtn = this.element.querySelector(".sd-pass-luck-confirm");
				if (confirmBtn?.disabled) return;
				this._submitting = true;
				if (confirmBtn) confirmBtn.disabled = true;
				try {
					const toActor = await fromUuid(this.selectedRecipientUuid);
					const ok = await PassLuckDialogSD.transferLuck(this.actor, toActor);
					if (ok) this.close();
				}
				finally {
					this._submitting = false;
					if (confirmBtn) confirmBtn.disabled = false;
				}
			});
		}
	}
}
