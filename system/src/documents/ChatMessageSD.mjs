import SolodarkSD from "../apps/SoloDarkSD.mjs";
import DeathTimerSD from "../system/DeathTimerSD.mjs";
import FocusTrackerSD from "../system/FocusTrackerSD.mjs";
import SpellMishapSD from "../system/SpellMishapSD.mjs";
import MoraleCheckSD from "../system/MoraleCheckSD.mjs";
import TurnUndeadSD from "../system/TurnUndeadSD.mjs";
import { EDITORIAL_PROSE_SELECTOR, hyphenatePtBrElement } from "../utils/HyphenatePtBr.mjs";
export default class ChatMessageSD extends ChatMessage {

	_addEventHandlers(html) {
		// solo dark prompt
		const rollPromptButton = html.querySelector("button[data-action=roll-prompt]");
		if (rollPromptButton) {
			rollPromptButton.addEventListener("click", SolodarkSD.rollPrompt);
		}
		// roll damage
		const damageButton = html.querySelector('[data-action="rollDamage"]');
		if (damageButton) {
			damageButton.addEventListener("click", event => this._onRollDamage(event, damageButton));
		}

		html.querySelectorAll('[data-action="openItemDescription"]').forEach(el => {
			el.addEventListener("click", event => this._onOpenItemDescription(event, el));
		});

		const expandDescription = html.querySelector('[data-action="expandDescription"]');
		if (expandDescription) {
			expandDescription.addEventListener("click", event => this._onExpandDescription(event));
		}

		// reroll
		html.querySelectorAll('[data-action="reroll"]').forEach(btn => {
			btn.addEventListener("click", event => this._onReroll(event, btn));
		});

		// apply damage
		html.querySelectorAll('[data-action="apply-damage"]').forEach(btn => {
			if (this.getFlag("shadowdark-ptbr-system", "damageApplied")) {
				btn.classList.add("damage-applied");
				if (btn.classList.contains("sd-roll-apply-btn")) {
					btn.textContent = game.i18n.localize("SHADOWDARK.chat.roll_card.damage_applied_btn");
				}
			}
			btn.addEventListener("click", event => this._onApplyDamage(event, btn));
		});

		// click target
		html.querySelectorAll('[data-action="focus-target"]').forEach(el => {
			el.addEventListener("click", event => this._onFocusTarget(event));
			el.addEventListener("dblclick", event => this._onOpenTargetSheet(event));
		});

		// death timer buttons
		html.querySelectorAll('[data-action="death-timer-roll"]').forEach(btn => {
			btn.addEventListener("click", async event => {
				event.preventDefault();
				const actorUuid = btn.dataset.actorUuid;
				if (!actorUuid) return;
				const actor = await fromUuid(actorUuid);
				if (!actor?.isOwner) {
					ui.notifications?.warn?.(game.i18n.localize("SHADOWDARK.chat.death_timer.no_permission"));
					return;
				}
				btn.disabled = true;
				try {
					await DeathTimerSD.rollDeathSave(actor);
				}
				finally {
					btn.disabled = false;
				}
			});
		});

		html.querySelectorAll('[data-action="death-timer-stabilize"]').forEach(btn => {
			btn.addEventListener("click", async event => {
				event.preventDefault();
				const actorUuid = btn.dataset.actorUuid;
				if (!actorUuid) return;
				const actor = await fromUuid(actorUuid);
				if (!actor) return;
				btn.disabled = true;
				try {
					await DeathTimerSD.rollStabilize(actor);
				}
				finally {
					btn.disabled = false;
				}
			});
		});

		// clear divine spell penance (GM only)
		html.querySelectorAll('[data-action="clear-spell-penance"]').forEach(btn => {
			btn.addEventListener("click", async event => {
				event.preventDefault();
				const spellUuid = btn.dataset.spellUuid;
				if (!spellUuid) return;
				const spell = await fromUuid(spellUuid);
				if (!spell) return;
				btn.disabled = true;
				try {
					await SpellMishapSD.clearPenance(spell);
				}
				finally {
					btn.disabled = false;
				}
			});
		});

		// morale check buttons (GM only)
		const disableMoraleButtons = () => {
			html.querySelectorAll('[data-action="morale-roll"], [data-action="morale-ignore"]').forEach(b => {
				b.disabled = true;
			});
		};
		html.querySelectorAll('[data-action="morale-roll"]').forEach(btn => {
			btn.addEventListener("click", async event => {
				event.preventDefault();
				const actorUuid = btn.dataset.actorUuid;
				const mode = btn.dataset.moraleMode || "solo";
				if (!actorUuid) return;
				const actor = await fromUuid(actorUuid);
				if (!actor) return;
				disableMoraleButtons();
				await MoraleCheckSD.rollMorale(actor, { mode, promptMessage: this });
			});
		});
		html.querySelectorAll('[data-action="morale-ignore"]').forEach(btn => {
			btn.addEventListener("click", async event => {
				event.preventDefault();
				const actorUuid = btn.dataset.actorUuid;
				const mode = btn.dataset.moraleMode || "solo";
				const actor = actorUuid ? await fromUuid(actorUuid) : null;
				disableMoraleButtons();
				await MoraleCheckSD.ignoreMorale(actor, { mode, promptMessage: this });
			});
		});

		// focus maintenance buttons
		const setFocusButtonsDisabled = disabled => {
			html.querySelectorAll('[data-action="focus-maintain"], [data-action="focus-end"]').forEach(b => {
				b.disabled = disabled;
			});
		};
		html.querySelectorAll('[data-action="focus-maintain"]').forEach(btn => {
			btn.addEventListener("click", async event => {
				event.preventDefault();
				const actorUuid = btn.dataset.actorUuid;
				if (!actorUuid) return;
				const actor = await fromUuid(actorUuid);
				if (!actor) return;
				setFocusButtonsDisabled(true);
				const res = await FocusTrackerSD.maintainFocus(actor, { promptMessage: this });
				if (!res?.rolled) setFocusButtonsDisabled(false);
			});
		});
		html.querySelectorAll('[data-action="focus-end"]').forEach(btn => {
			btn.addEventListener("click", async event => {
				event.preventDefault();
				const actorUuid = btn.dataset.actorUuid;
				if (!actorUuid) return;
				const actor = await fromUuid(actorUuid);
				if (!actor) return;
				setFocusButtonsDisabled(true);
				const res = await FocusTrackerSD.endFocus(actor, { reason: "manual", promptMessage: this });
				if (!res) setFocusButtonsDisabled(false);
			});
		});

		// turn undead saves button (GM only)
		html.querySelectorAll('[data-action="turn-undead-roll"]').forEach(btn => {
			btn.addEventListener("click", async event => {
				event.preventDefault();
				const dc = Number(btn.dataset.dc ?? 11);
				const casterLevel = Number(btn.dataset.casterLevel ?? 1);
				const spellName = btn.dataset.spellName ?? "";
				btn.disabled = true;
				try {
					await TurnUndeadSD.rollSaves({ dc, casterLevel, spellName });
				}
				finally {
					btn.disabled = false;
				}
			});
		});

		// generator / solodark / mishap roll drawer toggle
		html.querySelectorAll('[data-action="toggle-gen-drawer"]').forEach(btn => {
			btn.addEventListener("click", event => {
				event.preventDefault();
				const card = btn.closest(".sd-gen-card, .sd-mishap-card");
				const drawer = card?.querySelector(".sd-gen-drawer");
				if (!drawer) return;
				const isOpen = drawer.classList.toggle("is-open");
				btn.classList.toggle("is-open", isOpen);
				btn.setAttribute("aria-expanded", String(isOpen));
			});
		});

		// open RollTable sheet from chat card
		html.querySelectorAll('[data-action="open-roll-table"]').forEach(btn => {
			btn.addEventListener("click", async event => {
				event.preventDefault();
				const uuid = btn.dataset.tableUuid;
				if (!uuid) return;
				const doc = await fromUuid(uuid);
				doc?.sheet?.render(true);
			});
		});
	}

	/** @override */
	async renderHTML(options={}) {
    	const html = await super.renderHTML(options);
		this._updateChatHeader(html);
		await this._applyVisibilityRules(html);
		this._applyEditorialTypography(html);
		this._addEventHandlers(html);
		return html;
	}

	_applyEditorialTypography(html) {
		if (!html) return;
		hyphenatePtBrElement(html, EDITORIAL_PROSE_SELECTOR);
	}

	getRoll(type=null) {
		return this.rolls.find(r => r.options?.type === type);
	}

	get rollConfig() {
		return this.getFlag("shadowdark-ptbr-system", "rollConfig")
			?? this.flags?.shadowdark?.rollConfig;
	}

	async _applyVisibilityRules(html) {
		const canReroll = game.user.isGM || game.user.id === this.author?.id;
		if (!canReroll) {
			html.querySelectorAll('[data-action="reroll"]').forEach(btn => btn.remove());
		}
		if (this.getFlag("shadowdark-ptbr-system", "focusPromptResolved")) {
			html.querySelectorAll('[data-action="focus-maintain"], [data-action="focus-end"]').forEach(btn => {
				btn.disabled = true;
			});
		}
		if (game.user.isGM) {
			const damageTypeKey = this.rollConfig?.cast?.damageType === "healing"
				? "SHADOWDARK.chat_card.context.healing"
				: "SHADOWDARK.chat_card.context.damage";
			const damageType = game.i18n.localize(damageTypeKey);
			const buttons = Array.from(html.querySelectorAll(".apply-damage"));
			await Promise.all(buttons.map(async a => {
				const context = {};
				context.healing = (this.rollConfig?.cast?.damageType === "healing");
				context.target = a.dataset.target === "target";
				const tooltipKey = context.target
					? "SHADOWDARK.chat_card.context.apply_damageType_to_target"
					: "SHADOWDARK.chat_card.context.apply_damageType_to_selected_tokens";
				a.dataset.tooltip = game.i18n.format(tooltipKey, { damageType });
				if (!a.classList.contains("sd-roll-apply-btn")) {
					const selectorhtml = await foundry.applications.handlebars.renderTemplate(
						"systems/shadowdark-ptbr-system/templates/dice/_partials/damage-selectors.hbs",
						context
					);
					a.innerHTML = selectorhtml;
				}
			}));
			if (this.getFlag("shadowdark-ptbr-system", "moraleResolved")) {
				html.querySelectorAll('[data-action="morale-roll"], [data-action="morale-ignore"]').forEach(btn => {
					btn.disabled = true;
				});
			}
		}
		else {
    		html.querySelectorAll(".apply-damage").forEach(a => a.remove());
			html.querySelectorAll('[data-action="clear-spell-penance"]').forEach(btn => btn.remove());
			html.querySelectorAll('[data-action="morale-roll"], [data-action="morale-ignore"]').forEach(btn => btn.remove());
			html.querySelectorAll('[data-action="turn-undead-roll"]').forEach(btn => btn.remove());

			const deathBtnGroups = Array.from(html.querySelectorAll(".sd-death-card-btns"));
			await Promise.all(deathBtnGroups.map(async group => {
				const rollBtn = group.querySelector('[data-action="death-timer-roll"]');
				const stabilizeBtn = group.querySelector('[data-action="death-timer-stabilize"]');
				const actorUuid = rollBtn?.dataset?.actorUuid ?? stabilizeBtn?.dataset?.actorUuid;
				const actor = actorUuid ? await fromUuid(actorUuid) : null;
				const isDyingOwner = Boolean(
					actor && (actor.isOwner || (game.user.character?.id && game.user.character.id === actor.id))
				);
				if (isDyingOwner) {
					stabilizeBtn?.remove();
				}
				else {
					rollBtn?.remove();
				}
			}));

			const focusBtnGroups = Array.from(html.querySelectorAll(".sd-focus-btns"));
			await Promise.all(focusBtnGroups.map(async group => {
				const btn = group.querySelector('[data-action="focus-maintain"], [data-action="focus-end"]');
				const actorUuid = btn?.dataset?.actorUuid;
				const actor = actorUuid ? await fromUuid(actorUuid) : null;
				const isOwner = Boolean(
					actor && (actor.isOwner || (game.user.character?.id && game.user.character.id === actor.id))
				);
				if (!isOwner) {
					group.remove();
				}
			}));
		}
	}

	async _onApplyDamage(event, btn) {
		event.preventDefault();
		const config = this.rollConfig;
		if (!config) return;

		const damageRoll = this.getRoll("damage");
		if (!damageRoll) return;

		let actors = [];
		if (btn.dataset.target === "target" && config.targetUuid) {
			const target = await fromUuid(config.targetUuid);
			if (target?.actor) actors.push(target.actor);
		}
		else if (btn.dataset.target === "selected") {
			const uniqueActors = new Set();
			for (const token of canvas.tokens.controlled) {
				if (token?.actor) uniqueActors.add(token.actor);
			}
			actors = [...uniqueActors];
		}

		if (actors.length === 0) {
			ui.notifications.error(game.i18n.localize("SHADOWDARK.error.no_token_selected"));
			return;
		}

		if (this.getFlag("shadowdark-ptbr-system", "damageApplied")) {
			const reapply = await foundry.applications.api.DialogV2.confirm({
				classes: ["shadowdark", "sd-dialog"],
				window: {
					title: game.i18n.localize("SHADOWDARK.chat_card.dialog.reapply_damage.title"),
				},
				content: `<p>${game.i18n.localize("SHADOWDARK.chat_card.dialog.reapply_damage.content")}</p>`,
				yes: { default: false },
				no: { default: true },
				rejectClose: false,
			});
			if (!reapply) return;
		}

		const damage = (config.cast?.damageType === "healing")
			? -damageRoll.total
			: damageRoll.total;
		for (const actor of actors) {
			await actor.applyDamage(damage);
		}

		await this.setFlag("shadowdark-ptbr-system", "damageApplied", true);
	}

	async _onFocusTarget(event) {
		event.preventDefault();
		const tokenUuid = event.currentTarget.dataset.targetUuid;
		const tokenDoc = await fromUuid(tokenUuid);
		if (!tokenDoc) return;
		const {x, y} = tokenDoc.object.center;
		await canvas.animatePan({x, y, scale: Math.max(canvas.stage.scale.x, 0.5)});
	}

	async _onOpenTargetSheet(event) {
		event.preventDefault();
		const actorUuid = event.currentTarget.dataset.actorUuid;
		const actor = await fromUuid(actorUuid);
		actor.sheet.render(true);
	}

	_onReroll(event, btn) {
		event.preventDefault();
		shadowdark.dice.rerollFromMessage(this, btn.dataset.rollType);
	}

	_onRollDamage(event, btn) {
		event.preventDefault();
		shadowdark.dice.rollDamageFromMessage(this);
	}

	/**
	 * Restructures the default Foundry chat message header into the Shadowdark format.
	 * @param {HTMLElement} html - The rendered chat message HTML element
	 */
	_updateChatHeader(html) {

		const header = html.querySelector(".message-header");
		const sender = html.querySelector(".message-sender");
		const senderWrapper = document.createElement("span");
		senderWrapper.classList.add("message-sender-wrapper");

		header.prepend(senderWrapper);
		senderWrapper.appendChild(sender);

		const actor = this.speakerActor;
		if (actor) {
			const img = document.createElement("img");
			img.src = this.speakerActor.img;
			img.alt = this.speaker.alias;
			senderWrapper.prepend(img);
		}

		html.querySelector(".whisper-to")?.remove();

		// Remove delete button
		const metadata = html.querySelector(".message-metadata");
		const deleteButton = metadata.querySelector(".message-delete");
		deleteButton?.remove();

	}

	async _onOpenItemDescription(event, el) {
		event.preventDefault();
		event.stopPropagation();
		const uuid = el?.dataset?.uuid;
		if (!uuid) return;
		const item = await fromUuid(uuid);
		if (!item?.sheet) return;
		const sheet = item.sheet;
		if (!sheet.rendered) {
			await sheet._render(true);
		}
		else {
			sheet.bringToTop?.();
		}
		const hasDescTab = sheet.element?.[0]?.querySelector?.('[data-tab="tab-description"]');
		if (hasDescTab) {
			sheet.activateTab?.("tab-description", { group: "primary" });
			sheet._tabs?.[0]?.activate?.("tab-description");
		}
	}

	_onExpandDescription(event) {
		if (event.target.closest("[data-link]")) return;
		const itemWrapper = event.currentTarget.closest(".item-wrapper");
		itemWrapper?.classList.toggle("expanded");
	}

}
