import TurnUndeadSD from "./TurnUndeadSD.mjs";
import { renderDndRollBox } from "../utils/RollBoxSD.mjs";

const FLAG_SCOPE = "shadowdark-ptbr-system";
const PENANCE_FLAG = "penance";

const MISHAP_TABLES = {
	tier12: "Compendium.shadowdark-ptbr-system.rollable-tables.RollTable.NiiJKAiBjpPAj5U1",
	tier34: "Compendium.shadowdark-ptbr-system.rollable-tables.RollTable.tXhX6Iv3rOc6GlF6",
	tier5: "Compendium.shadowdark-ptbr-system.rollable-tables.RollTable.q83PUKIAznuLpqSr",
};

const PENANCE_COSTS = {
	1: "5 PO",
	2: "20 PO",
	3: "40 PO",
	4: "90 PO",
	5: "150 PO",
};

const DIVINE_CLASS_IDS = new Set([
	"oZWzXx1WRLg286zD", // Sacerdote / Priest
	"xdjod5gPhNPIkLth", // Vidente / Seer
]);

function clamp(val, min, max) {
	return Math.min(Math.max(val, min), max);
}

function escapeHtml(val) {
	if (foundry.utils?.escapeHTML) return foundry.utils.escapeHTML(String(val ?? ""));
	return String(val ?? "")
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");
}

export default class SpellMishapSD {

	static get FLAG_SCOPE() {
		return FLAG_SCOPE;
	}

	static get PENANCE_FLAG() {
		return PENANCE_FLAG;
	}

	static get MISHAP_TABLES() {
		return MISHAP_TABLES;
	}

	/**
	 * Returns true if the spell currently has a pending divine penance.
	 * @param {Item} spell
	 * @returns {boolean}
	 */
	static hasPenance(spell) {
		if (!spell) return false;
		const flag = typeof spell.getFlag === "function"
			? spell.getFlag(FLAG_SCOPE, PENANCE_FLAG)
			: spell.flags?.[FLAG_SCOPE]?.[PENANCE_FLAG];
		return Boolean(flag);
	}

	/**
	 * Resolves spell tier clamped between 1 and 5 (supports NPC DC - 10 fallback).
	 * @param {Item} spell
	 * @param {object} [config={}]
	 * @returns {number}
	 */
	static getSpellTier(spell, config = {}) {
		const rawTier = Number(spell?.system?.tier ?? 0);
		if (Number.isFinite(rawTier) && rawTier >= 1) {
			return clamp(Math.floor(rawTier), 1, 5);
		}
		const dc = Number(spell?.system?.dc ?? config?.mainRoll?.dc ?? 11);
		if (Number.isFinite(dc) && dc > 10) {
			return clamp(Math.floor(dc - 10), 1, 5);
		}
		return 1;
	}

	/**
	 * Returns the Compendium UUID for the official Mishap RollTable of the given tier.
	 * @param {number} tier
	 * @returns {string}
	 */
	static getMishapTableUuid(tier) {
		const safeTier = clamp(Math.floor(Number(tier) || 1), 1, 5);
		if (safeTier <= 2) return MISHAP_TABLES.tier12;
		if (safeTier <= 4) return MISHAP_TABLES.tier34;
		return MISHAP_TABLES.tier5;
	}

	/**
	 * Returns the official suggested sacrifice cost for the given spell tier (uppercase PO).
	 * @param {number} tier
	 * @returns {string}
	 */
	static getPenanceCost(tier) {
		const safeTier = clamp(Math.floor(Number(tier) || 1), 1, 5);
		return PENANCE_COSTS[safeTier] ?? "5 PO";
	}

	/**
	 * Classifies a spellcasting attempt as "divine" (WIS / Priest / Seer) or "arcane" (INT / CHA).
	 * @param {{ actor?: Actor, spell?: Item, config?: object }} params
	 * @returns {"divine"|"arcane"}
	 */
	static classifyCastingTradition({ actor, spell, config = {} } = {}) {
		const ability = String(
			config?.cast?.ability
			|| actor?.system?.spellcasting?.ability
			|| ""
		).trim().toLowerCase();

		if (ability === "wis") return "divine";
		if (ability === "int" || ability === "cha") return "arcane";

		const spellClasses = Array.isArray(spell?.system?.class) ? spell.system.class : [];
		if (spellClasses.length > 0) {
			const isDivineEntry = uuid => {
				const raw = String(uuid ?? "");
				const s = raw.toLowerCase();
				for (const id of DIVINE_CLASS_IDS) {
					if (s.includes(id.toLowerCase())) return true;
				}
				return /\b(priest|sacerdote|seer|vidente)\b/i.test(raw);
			};
			const hasDivine = spellClasses.some(isDivineEntry);
			const hasArcane = spellClasses.some(uuid => !isDivineEntry(uuid));
			if (hasDivine && !hasArcane) return "divine";
		}

		return "arcane";
	}

	/**
	 * Evaluates a Roll and plays Dice So Nice! animation when available without
	 * creating a duplicate raw roll chat message.
	 * @param {Roll} roll
	 * @returns {Promise<Roll>}
	 */
	static async _rollAndWait(roll) {
		await roll.evaluate();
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
		return roll;
	}

	static _findTableResultText(table, total) {
		const results = Array.from(table?.results ?? []);
		const match = results.find(r => {
			const range = r?.range;
			if (!Array.isArray(range) || range.length < 2) return false;
			return total >= Number(range[0]) && total <= Number(range[1]);
		});
		if (!match) return "";
		return String(match.description || match.text || match.name || "").trim();
	}

	static async _enrich(html) {
		const enricher = globalThis.foundry?.applications?.ux?.TextEditor?.implementation?.enrichHTML;
		if (typeof enricher === "function") {
			try {
				return await enricher(html, { async: true });
			}
			catch {
				return html;
			}
		}
		return html;
	}

	/**
	 * Rolls on the official Arcane Mishap table for the spell tier and posts a single consolidated card.
	 * Handles result 1 ("Devastação!") by automatically rolling 2 extra non-1 effects.
	 */
	static async rollMishap(actor, spell, config = {}) {
		const tier = this.getSpellTier(spell, config);
		const tableUuid = this.getMishapTableUuid(tier);
		const table = await fromUuid(tableUuid);
		const formula = String(table?.formula || "1d12").trim() || "1d12";
		const tableName = table?.name
			?? game.i18n.format("SHADOWDARK.chat.spell_mishap.fallback_table_name", { tier });

		const rolls = [];
		const entries = [];

		const firstRoll = new Roll(formula);
		await this._rollAndWait(firstRoll);
		rolls.push(firstRoll);
		const firstTotal = Number(firstRoll.total ?? 1);
		const firstText = await this._enrich(this._findTableResultText(table, firstTotal));

		let devastation = false;
		let rollTotalDisplay = String(firstTotal);
		let rollFormulaDisplay = formula;
		let drawerRollLabel = `${firstTotal} (${formula})`;

		if (firstTotal === 1) {
			devastation = true;
			entries.push({
				label: game.i18n.localize("SHADOWDARK.chat.spell_mishap.devastation_header"),
				html: firstText || escapeHtml(game.i18n.localize("SHADOWDARK.chat.spell_mishap.devastation_fallback")),
				isIntro: true,
			});

			const subTotals = [];
			let safety = 0;
			while (subTotals.length < 2 && safety < 20) {
				safety++;
				const subRoll = new Roll(formula);
				await this._rollAndWait(subRoll);
				rolls.push(subRoll);
				const subTotal = Number(subRoll.total ?? 2);
				if (subTotal === 1) continue;
				subTotals.push(subTotal);
				const subText = await this._enrich(this._findTableResultText(table, subTotal));
				entries.push({
					label: `${subTotal}`,
					html: subText || escapeHtml(game.i18n.format("SHADOWDARK.chat.spell_mishap.unknown_result", { total: subTotal })),
					isIntro: false,
				});
			}

			rollTotalDisplay = `1 → ${subTotals.join(" · ")}`;
			rollFormulaDisplay = `${formula} · ${game.i18n.localize("SHADOWDARK.chat.spell_mishap.devastation_header")}`;
			drawerRollLabel = `${rollTotalDisplay} (${formula})`;
		}
		else {
			entries.push({
				label: "",
				html: firstText || escapeHtml(game.i18n.format("SHADOWDARK.chat.spell_mishap.unknown_result", { total: firstTotal })),
				isIntro: false,
			});
		}

		const entriesHtml = entries.map(e => {
			const prefix = e.label ? `<strong>${escapeHtml(e.label)}</strong> ` : "";
			const cls = e.isIntro ? "sd-mishap-item is-intro" : "sd-mishap-item";
			return `<div class="${cls}">${prefix}${e.html}</div>`;
		}).join("");

		const hasTable = Boolean(tableUuid);
		const rollBoxHtml = renderDndRollBox({
			formula: rollFormulaDisplay,
			total: rollTotalDisplay,
			state: "failure",
			critical: devastation,
			clickable: hasTable,
			tooltip: hasTable ? tableName : "",
		});
		const drawerHtml = hasTable
			? `
				<div class="sd-gen-drawer">
					<div class="sd-gen-drawer-row">
						<button type="button" class="sd-gen-table-btn" data-action="open-roll-table" data-table-uuid="${escapeHtml(tableUuid)}">
							<i class="fa-solid fa-table-list" aria-hidden="true"></i>
							<span>${escapeHtml(tableName)}</span>
						</button>
						<span class="sd-gen-drawer-roll">${escapeHtml(drawerRollLabel)}</span>
					</div>
				</div>`
			: "";

		const content = `
			<div class="sd-mishap-card">
				<div class="sd-mishap-card-hdr">
					<span>${escapeHtml(game.i18n.localize("SHADOWDARK.chat.spell_mishap.title"))}</span>
				</div>
				<div class="sd-mishap-card-body">
					${rollBoxHtml}
					${entriesHtml}
				</div>
				${drawerHtml}
			</div>
		`;

		await ChatMessage.create({
			speaker: ChatMessage.getSpeaker({ actor }),
			content,
		});

		return {
			tier,
			tableUuid,
			rolls,
			results: entries,
			devastation,
		};
	}

	/**
	 * Marks a divine spell as requiring Penance (also lost) and posts a single Penance card.
	 */
	static async applyPenance(actor, spell, config = {}) {
		if (!spell) return null;
		const tier = this.getSpellTier(spell, config);
		const cost = this.getPenanceCost(tier);

		await spell.update({
			"system.lost": true,
			[`flags.${FLAG_SCOPE}.${PENANCE_FLAG}`]: {
				pending: true,
				tier,
				cost,
			},
		});

		const spellUuid = escapeHtml(spell.uuid ?? "");
		const spellName = escapeHtml(TurnUndeadSD.getDisplaySpellName(spell));
		const title = escapeHtml(game.i18n.localize("SHADOWDARK.chat.spell_mishap.penance_title"));
		const badge = escapeHtml(game.i18n.format("SHADOWDARK.chat.spell_mishap.penance_badge", { tier }));
		const desc = escapeHtml(game.i18n.localize("SHADOWDARK.chat.spell_mishap.penance_body"));
		const sacrificeLabel = escapeHtml(game.i18n.localize("SHADOWDARK.chat.spell_mishap.penance_sacrifice"));
		const btnLabel = escapeHtml(game.i18n.localize("SHADOWDARK.chat.spell_mishap.btn_clear_penance"));

		const content = `
			<div class="sd-penance-card">
				<div class="sd-penance-card-hdr">
					<span>${title}</span>
					<span class="sd-penance-badge">${badge}</span>
				</div>
				<div class="sd-penance-card-body">
					<div class="sd-penance-spell">${spellName}</div>
					<div class="sd-penance-desc">${desc}</div>
					<div class="sd-penance-row"><span class="sd-penance-row-label">${sacrificeLabel}</span><span class="sd-penance-row-val">${escapeHtml(cost)}</span></div>
					<button type="button" class="sd-penance-btn" data-action="clear-spell-penance" data-spell-uuid="${spellUuid}">
						${btnLabel}
					</button>
				</div>
			</div>
		`;

		await ChatMessage.create({
			speaker: ChatMessage.getSpeaker({ actor }),
			content,
		});

		return { tier, cost, spell };
	}

	/**
	 * Clears a pending divine Penance (GM only), keeping the spell lost until an 8-hour rest.
	 */
	static async clearPenance(spell, { postCard = true } = {}) {
		if (!game.user?.isGM) {
			ui.notifications?.warn?.(game.i18n.localize("SHADOWDARK.chat.spell_mishap.gm_only_penance"));
			return false;
		}
		if (!spell || !this.hasPenance(spell)) {
			ui.notifications?.warn?.(game.i18n.localize("SHADOWDARK.chat.spell_mishap.not_in_penance"));
			return false;
		}

		if (typeof spell.unsetFlag === "function") {
			await spell.unsetFlag(FLAG_SCOPE, PENANCE_FLAG);
		}
		else {
			await spell.update({
				[`flags.${FLAG_SCOPE}.-=${PENANCE_FLAG}`]: null,
			});
		}

		if (postCard) {
			const actor = spell.parent ?? null;
			const spellName = escapeHtml(TurnUndeadSD.getDisplaySpellName(spell));
			const title = escapeHtml(game.i18n.localize("SHADOWDARK.chat.spell_mishap.penance_cleared_title"));
			const desc = escapeHtml(game.i18n.localize("SHADOWDARK.chat.spell_mishap.penance_cleared_body"));
			const content = `
				<div class="sd-penance-card is-cleared">
					<div class="sd-penance-card-hdr">
						<span>${title}</span>
					</div>
					<div class="sd-penance-card-body">
						<div class="sd-penance-spell">${spellName}</div>
						<div class="sd-penance-desc">${desc}</div>
					</div>
				</div>
			`;
			await ChatMessage.create({
				speaker: actor ? ChatMessage.getSpeaker({ actor }) : {},
				content,
			});
		}

		return true;
	}

	/**
	 * Entry point called after a critical failure (1 Natural) on a spellcasting check.
	 */
	static async handleCriticalFailure({ actor, spell, triggeringItem = null, config = {}, roll = null } = {}) {
		if (!actor || !spell) return null;

		if (roll?._chatMessageId && globalThis.game?.dice3d?.waitFor3DAnimationByMessageID) {
			try {
				await globalThis.game.dice3d.waitFor3DAnimationByMessageID(roll._chatMessageId);
			}
			catch {
				// Ignore animation wait error
			}
		}

		const tradition = this.classifyCastingTradition({ actor, spell, config });
		if (tradition === "divine") {
			const ownedSpell = Boolean(triggeringItem?.system?.isSpell || spell?.parent === actor);
			if (ownedSpell) {
				return await this.applyPenance(actor, spell, config);
			}
			return null;
		}

		return await this.rollMishap(actor, spell, config);
	}
}
