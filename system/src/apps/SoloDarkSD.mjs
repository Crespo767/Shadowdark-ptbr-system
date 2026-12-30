import { renderDndRollBox } from "../utils/RollBoxSD.mjs";

const VERB_TABLE_UUID = "Compendium.shadowdark-ptbr-system.rollable-tables.RollTable.1xuTMmp7d9BKkAgk";
const NOUN_TABLE_UUID = "Compendium.shadowdark-ptbr-system.rollable-tables.RollTable.7cYFj7NH2XbHVakm";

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

function extractResultText(draw) {
	const r = draw?.results?.[0];
	return String(r?.description || r?.text || r?.name || "").trim();
}

export default class SolodarkSD extends foundry.appv1.api.FormApplication {
	/** @inheritdoc */
	static get defaultOptions() {
		return foundry.utils.mergeObject(super.defaultOptions, {
			classes: ["shadowdark"],
			width: 350,
			resizable: false,
		});
	}

	/** @inheritdoc */
	get template() {
		return "systems/shadowdark-ptbr-system/templates/apps/solodark.hbs";
	}

	/** @inheritdoc */
	get title() {
		return "SoloDark";
	}

	static _gmWhisperIds() {
		if (typeof globalThis.ChatMessage?.getWhisperRecipients === "function") {
			const recipients = globalThis.ChatMessage.getWhisperRecipients("GM");
			if (Array.isArray(recipients) && recipients.length > 0) {
				return recipients.map(u => u.id).filter(Boolean);
			}
		}
		const users = Array.from(globalThis.game?.users ?? []);
		return users.filter(u => u?.isGM && u.id).map(u => u.id);
	}

	static async _showDice3D(rolls) {
		const list = (Array.isArray(rolls) ? rolls : [rolls]).filter(Boolean);
		if (list.length === 0) return;
		if (globalThis.game?.dice3d?.showForRoll) {
			const gmIds = this._gmWhisperIds();
			const recipients = gmIds.length ? gmIds : null;
			await Promise.all(list.map(async roll => {
				try {
					await globalThis.game.dice3d.showForRoll(roll, game.user, false, recipients);
				}
				catch {
					// Ignore 3D dice errors and still post the result card
				}
			}));
		}
		else {
			globalThis.shadowdark?.utils?.diceSound?.(true);
		}
	}

	/** @inheritdoc */
	async _onSubmit(event) {
		event.preventDefault();

		let formula = "";
		switch (event.submitter?.name) {
			case "adv":
				formula = "2d20kh";
				break;
			case "dis":
				formula = "2d20kl";
				break;
			default:
				formula = "1d20";
		}

		const resultRoll = await new Roll(formula).evaluate();
		await SolodarkSD._showDice3D([resultRoll]);

		const total = Number(resultRoll.total ?? resultRoll._total ?? 0);
		let result = game.i18n.localize("SHADOWDARK.chat.solodark.yes");
		if (total === 1) {
			result = game.i18n.localize("SHADOWDARK.chat.solodark.extreme_no");
		}
		else if (total < 10) {
			result = game.i18n.localize("SHADOWDARK.chat.solodark.no");
		}
		else if (total === 10) {
			result = game.i18n.localize("SHADOWDARK.chat.solodark.twist");
		}
		else if (total === 20) {
			result = game.i18n.localize("SHADOWDARK.chat.solodark.extreme_yes");
		}

		if ((total % 2) === 1 && total > 1) {
			result += game.i18n.localize("SHADOWDARK.chat.solodark.but_suffix");
		}

		const question = String(event.target?.question?.value ?? "").trim();
		const header = game.i18n.localize("SHADOWDARK.chat.solodark.header_oracle");
		const promptLabel = game.i18n.localize("SHADOWDARK.apps.solodark.roll_prompt");
		const questionHtml = question
			? `<div class="sd-solodark-question">&ldquo;${escapeHtml(question)}&rdquo;</div>`
			: "";
		const rollBoxHtml = renderDndRollBox({
			formula,
			total,
			state: total === 20 ? "success" : (total === 1 ? "failure" : ""),
			critical: total === 20 || total === 1,
		});

		const content = `
<div class="shadowdark chat-card sd-gen-card is-oracle">
	<div class="sd-gen-card-header">
		<span>${escapeHtml(header)}</span>
	</div>
	<div class="sd-gen-card-body">
		${questionHtml}
		${rollBoxHtml}
		<div class="sd-gen-center">${escapeHtml(result)}</div>
		<button type="button" class="sd-solodark-btn" data-action="roll-prompt">${escapeHtml(promptLabel)}</button>
	</div>
</div>`;

		const gmIds = SolodarkSD._gmWhisperIds();
		await ChatMessage.create({
			user: game.user?.id ?? game.user?._id,
			content,
			...(gmIds.length > 0 ? { whisper: gmIds } : {}),
		});
	}

	static async rollPrompt() {
		const [verbTable, nounTable] = await Promise.all([
			fromUuid(VERB_TABLE_UUID),
			fromUuid(NOUN_TABLE_UUID),
		]);
		if (!verbTable || !nounTable) return null;

		const [verbDraw, nounDraw] = await Promise.all([
			verbTable.draw({ displayChat: false }),
			nounTable.draw({ displayChat: false }),
		]);

		await SolodarkSD._showDice3D([verbDraw?.roll, nounDraw?.roll]);

		const verb = extractResultText(verbDraw);
		const noun = extractResultText(nounDraw);
		const vTotal = verbDraw?.roll?.total;
		const nTotal = nounDraw?.roll?.total;
		const vFormula = verbDraw?.roll?.formula;
		const nFormula = nounDraw?.roll?.formula;

		const totals = [vTotal, nTotal].filter(t => t != null);
		const formulas = [vFormula, nFormula].filter(Boolean);
		const totalStr = totals.length > 0 ? totals.join(" · ") : "2 tabelas";
		const formulaStr = formulas.length > 0 ? formulas.join(" · ") : "2 tabelas";
		const header = game.i18n.localize("SHADOWDARK.chat.solodark.header_prompt");
		const toggleTip = game.i18n.localize("SHADOWDARK.chat.gm_generators.toggle_tables_tooltip");
		const openTip = game.i18n.localize("SHADOWDARK.chat.gm_generators.open_table_tooltip");
		const rollBoxHtml = renderDndRollBox({
			formula: formulaStr,
			total: totalStr,
			clickable: true,
			multi: true,
			tooltip: toggleTip,
		});

		const drawerItems = [
			{ uuid: VERB_TABLE_UUID, name: verbTable.name || "Verbo", total: vTotal, formula: vFormula },
			{ uuid: NOUN_TABLE_UUID, name: nounTable.name || "Substantivo", total: nTotal, formula: nFormula },
		].map(d => {
			const rollLabel = d.total != null ? (d.formula ? `${d.total} (${d.formula})` : String(d.total)) : "";
			return `<div class="sd-gen-drawer-row"><button type="button" class="sd-gen-table-link" data-action="open-roll-table" data-table-uuid="${escapeHtml(d.uuid)}" title="${escapeHtml(openTip)}"><i class="fa-solid fa-table-list"></i> ${escapeHtml(d.name)}</button><span class="sd-gen-roll-num">${escapeHtml(rollLabel)}</span></div>`;
		}).join("");

		const content = `
<div class="shadowdark chat-card sd-gen-card is-oracle">
	<div class="sd-gen-card-header">
		<span>${escapeHtml(header)}</span>
	</div>
	<div class="sd-gen-card-body">
		${rollBoxHtml}
		<div class="sd-gen-center">${escapeHtml(verb)} · ${escapeHtml(noun)}</div>
	</div>
	<div class="sd-gen-drawer">${drawerItems}</div>
</div>`;

		const gmIds = SolodarkSD._gmWhisperIds();
		return await ChatMessage.create({
			user: game.user?.id ?? game.user?._id,
			content,
			...(gmIds.length > 0 ? { whisper: gmIds } : {}),
		});
	}
}
