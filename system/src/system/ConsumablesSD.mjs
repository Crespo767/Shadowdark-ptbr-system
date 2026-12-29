import { renderDndRollBox } from "../utils/RollBoxSD.mjs";

function normalizeName(str) {
	return String(str ?? "")
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.trim()
		.toLowerCase();
}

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

export default class ConsumablesSD {

	static isHealingPotion(item) {
		if (!item) return false;
		const orig = normalizeName(item.flags?.["shadowdark-ptbr-system"]?.originalName ?? "");
		if (orig === "potion of healing") return true;
		const name = normalizeName(item.name ?? "");
		return /\bpocao\s+de\s+cura\b|\bpotion\s+of\s+healing\b/i.test(name);
	}

	static getHealingPotionFormula(level) {
		const lvl = Math.max(0, Math.floor(Number(level ?? 0)));
		if (lvl <= 3) return "1d6";
		if (lvl <= 6) return "2d8";
		if (lvl <= 9) return "3d10";
		return "4d12";
	}

	static async consumeItem(actor, item) {
		if (!actor || !item) return { consumed: false, deleted: false, remaining: 0 };
		const qty = Math.max(1, Math.floor(Number(item.system?.quantity ?? 1)));
		if (qty > 1) {
			const nextQty = qty - 1;
			await item.update({ "system.quantity": nextQty });
			return { consumed: true, deleted: false, remaining: nextQty };
		}
		const id = item.id ?? item._id;
		await actor.deleteEmbeddedDocuments("Item", [id]);
		return { consumed: true, deleted: true, remaining: 0 };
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

	static async useHealingPotion(actor, item, { forcedRoll = null } = {}) {
		if (!actor || !item) return null;
		const level = Number(actor.system?.level?.value ?? 0);
		const formula = this.getHealingPotionFormula(level);
		const roll = forcedRoll ?? new Roll(formula);
		if (!roll._evaluated) {
			await roll.evaluate();
		}
		await this._showDice3D(roll);

		const rolled = Math.max(0, Math.floor(Number(roll.total ?? 0)));
		const beforeHp = Math.max(0, Number(actor.system?.attributes?.hp?.value ?? 0));
		const maxHp = Math.max(0, Number(actor.system?.attributes?.hp?.max ?? beforeHp));
		const afterHp = Math.min(maxHp, beforeHp + rolled);
		const healed = Math.max(0, afterHp - beforeHp);

		await actor.update({ "system.attributes.hp.value": afterHp });
		const consumed = await this.consumeItem(actor, item);

		const header = game.i18n.localize("SHADOWDARK.chat.potion_heal.header");
		const rollBoxHtml = renderDndRollBox({
			formula,
			total: rolled,
			state: "success",
		});
		const body = game.i18n.format("SHADOWDARK.chat.potion_heal.body", {
			healed,
			before: beforeHp,
			after: afterHp,
			max: maxHp,
		});
		const footer = consumed.remaining > 0
			? game.i18n.format("SHADOWDARK.chat.potion_heal.remaining", { count: consumed.remaining })
			: game.i18n.localize("SHADOWDARK.chat.potion_heal.removed");

		const content = `
<div class="shadowdark chat-card sd-potion-card">
	<div class="sd-potion-card-header">
		<span>${escapeHtml(header)}</span>
	</div>
	<div class="sd-potion-card-body">
		${rollBoxHtml}
		<p>${body}</p>
		<div class="sd-potion-footer">${escapeHtml(footer)}</div>
	</div>
</div>`;

		const speaker = globalThis.ChatMessage?.getSpeaker
			? globalThis.ChatMessage.getSpeaker({ actor })
			: { alias: actor.name };

		const message = await ChatMessage.create({ content, speaker });

		return {
			formula,
			rolled,
			healed,
			beforeHp,
			afterHp,
			maxHp,
			remaining: consumed.remaining,
			deleted: consumed.deleted,
			message,
		};
	}
}
