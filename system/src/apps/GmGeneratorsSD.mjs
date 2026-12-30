import { renderDndRollBox } from "../utils/RollBoxSD.mjs";

const PACK_PREFIX = "Compendium.shadowdark-ptbr-system.rollable-tables.RollTable.";

const TABLES = {
	trapTrigger: `${PACK_PREFIX}5NMEXYjDS4C8Tm3n`,
	trapType: `${PACK_PREFIX}eIYlfF2074jL0qte`,
	trapEffect: `${PACK_PREFIX}Ji8vkF8Lj0ZFMnBO`,
	treasure: `${PACK_PREFIX}Pi9nnnLeXpTKCSMY`,
	hazMove: `${PACK_PREFIX}y0TtbiVpG3NBjQjy`,
	hazDmg: `${PACK_PREFIX}o3UHKv5XsgEaPuKt`,
	hazWeak: `${PACK_PREFIX}dZI4pD5LANhtod9O`,
	rumor: `${PACK_PREFIX}MlSMyJcXaJWuZ56O`,
	something: `${PACK_PREFIX}AsJlWy1q0mmq5caV`,
	oracle: `${PACK_PREFIX}es2O2GjdzKjSCMMG`,
	verb: `${PACK_PREFIX}1xuTMmp7d9BKkAgk`,
	noun: `${PACK_PREFIX}7cYFj7NH2XbHVakm`,
	dungeon1: `${PACK_PREFIX}2jy6YrCKfrKewPho`,
	dungeon2: `${PACK_PREFIX}1RaFraTFH6enPqOH`,
	dungeon3: `${PACK_PREFIX}ursSNgr3ExIvXiKJ`,
	site1: `${PACK_PREFIX}fHZAw0dV5JbDAi7E`,
	site2: `${PACK_PREFIX}2nHdxMs1BHY1FUhq`,
	site3: `${PACK_PREFIX}m44GYY0BRQWdsBN4`,
	magic1: `${PACK_PREFIX}8piSI566ZPW7kA87`,
	magic2: `${PACK_PREFIX}OQWo5AQe0XOcVWjD`,
	magic3: `${PACK_PREFIX}yC1cHYZvhs05Rm1N`,
};

const GENERATORS = {
	trap: {
		mode: "rows",
		variant: "trap",
		headerKey: "SHADOWDARK.chat.gm_generators.header_trap",
		badgeKey: "SHADOWDARK.chat.gm_generators.badge_3_tables",
		parts: [
			{ tableKey: "trapTrigger", labelKey: "SHADOWDARK.chat.gm_generators.label_trigger" },
			{ tableKey: "trapType", labelKey: "SHADOWDARK.chat.gm_generators.label_trap" },
			{ tableKey: "trapEffect", splitTrapEffect: true },
		],
	},
	treasure: {
		mode: "single",
		variant: "treasure",
		headerKey: "SHADOWDARK.chat.gm_generators.header_treasure",
		badge: "1d100",
		parts: [{ tableKey: "treasure" }],
	},
	hazMove: {
		mode: "single",
		variant: "hazard",
		headerKey: "SHADOWDARK.chat.gm_generators.header_haz_move",
		badge: "1d12",
		parts: [{ tableKey: "hazMove" }],
	},
	hazDmg: {
		mode: "single",
		variant: "hazard",
		headerKey: "SHADOWDARK.chat.gm_generators.header_haz_dmg",
		badge: "1d12",
		parts: [{ tableKey: "hazDmg" }],
	},
	hazWeak: {
		mode: "single",
		variant: "hazard",
		headerKey: "SHADOWDARK.chat.gm_generators.header_haz_weak",
		badge: "1d12",
		parts: [{ tableKey: "hazWeak" }],
	},
	rumor: {
		mode: "single",
		variant: "oracle",
		headerKey: "SHADOWDARK.chat.gm_generators.header_rumor",
		badge: "1d100",
		parts: [{ tableKey: "rumor" }],
	},
	something: {
		mode: "single",
		variant: "oracle",
		headerKey: "SHADOWDARK.chat.gm_generators.header_something",
		badge: "1d100",
		parts: [{ tableKey: "something" }],
	},
	oracle: {
		mode: "center",
		variant: "oracle",
		headerKey: "SHADOWDARK.chat.gm_generators.header_oracle",
		badge: "1d20",
		parts: [{ tableKey: "oracle" }],
	},
	prompt: {
		mode: "join",
		separator: " · ",
		variant: "oracle",
		headerKey: "SHADOWDARK.chat.gm_generators.header_prompt",
		badgeKey: "SHADOWDARK.chat.gm_generators.badge_2_tables",
		parts: [{ tableKey: "verb" }, { tableKey: "noun" }],
	},
	dungeonName: {
		mode: "join",
		separator: " ",
		variant: "name",
		headerKey: "SHADOWDARK.chat.gm_generators.header_dungeon_name",
		badgeKey: "SHADOWDARK.chat.gm_generators.badge_3_tables",
		parts: [{ tableKey: "dungeon1" }, { tableKey: "dungeon2" }, { tableKey: "dungeon3" }],
	},
	siteName: {
		mode: "join",
		separator: " ",
		variant: "name",
		headerKey: "SHADOWDARK.chat.gm_generators.header_site_name",
		badgeKey: "SHADOWDARK.chat.gm_generators.badge_3_tables",
		parts: [{ tableKey: "site1" }, { tableKey: "site2" }, { tableKey: "site3" }],
	},
	magicName: {
		mode: "join",
		separator: " ",
		variant: "name",
		headerKey: "SHADOWDARK.chat.gm_generators.header_magic_name",
		badgeKey: "SHADOWDARK.chat.gm_generators.badge_3_tables",
		parts: [{ tableKey: "magic1" }, { tableKey: "magic2" }, { tableKey: "magic3" }],
	},
};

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

export default class GmGeneratorsSD extends foundry.applications.api.HandlebarsApplicationMixin(
	foundry.applications.api.ApplicationV2
) {

	static get TABLES() {
		return TABLES;
	}

	static get GENERATORS() {
		return GENERATORS;
	}

	static DEFAULT_OPTIONS = {
		id: "sd-gm-generators",
		tag: "div",
		classes: ["shadowdark", "sd-dialog", "sd-gm-generators"],
		window: {
			resizable: false,
		},
		position: {
			width: 320,
		},
	};

	static PARTS = {
		form: {
			template: "systems/shadowdark-ptbr-system/templates/apps/gm-generators.hbs",
		},
	};

	constructor(options = {}) {
		super(options);
		this.whisper = true;
		this._listenersBound = false;
		this._rolling = false;
	}

	/** @override */
	get title() {
		return game.i18n.localize("SHADOWDARK.app.gm_generators.title");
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

	static async _showDice3D(rolls, whisper) {
		const list = (Array.isArray(rolls) ? rolls : [rolls]).filter(Boolean);
		if (list.length === 0) return;

		if (globalThis.game?.dice3d?.showForRoll) {
			const gmIds = whisper ? this._gmWhisperIds() : null;
			const recipients = whisper && gmIds?.length ? gmIds : null;
			const synchronize = !whisper;
			await Promise.all(
				list.map(async roll => {
					try {
						await globalThis.game.dice3d.showForRoll(roll, game.user, synchronize, recipients);
					}
					catch {
						// Ignore 3D dice errors and still post the result card
					}
				})
			);
		}
		else {
			globalThis.shadowdark?.utils?.diceSound?.(true);
		}
	}

	static _splitTrapEffect(raw) {
		const text = String(raw ?? "").trim();
		const match = text.match(/^(.+?)\s+\/\s+(.+)$/);
		if (!match) {
			return { damage: text, effect: "" };
		}
		return {
			damage: match[1].trim(),
			effect: match[2].trim(),
		};
	}

	static _stripEffectPrefix(html) {
		return String(html ?? "")
			.replace(/(<i\b[^>]*><\/i>\s*)Efeito:\s*/gi, "$1")
			.replace(/(>)\s*Efeito:\s*/gi, "$1")
			.replace(/^Efeito:\s*/i, "");
	}

	static _capitalizePlainEffect(raw) {
		const text = String(raw ?? "").trim();
		if (!text || text.startsWith("@") || text.startsWith("[") || text.startsWith("<")) {
			return text;
		}
		return text.charAt(0).toLocaleUpperCase("pt-BR") + text.slice(1);
	}

	static async _enrichHtml(raw) {
		const text = String(raw ?? "");
		try {
			const enricher = globalThis.foundry?.applications?.ux?.TextEditor?.implementation?.enrichHTML
				?? globalThis.TextEditor?.enrichHTML;
			if (typeof enricher === "function") {
				return await enricher(text, { async: true });
			}
		}
		catch {
			// Fall back to escaped HTML
		}
		return escapeHtml(text);
	}

	static async _drawTable(tableKey) {
		const uuid = TABLES[tableKey];
		if (!uuid || typeof globalThis.fromUuid !== "function") {
			return { raw: "", roll: null, tableName: "", tableUuid: uuid || "" };
		}
		const table = await globalThis.fromUuid(uuid);
		if (!table || typeof table.draw !== "function") {
			return { raw: "", roll: null, tableName: "", tableUuid: uuid || "" };
		}
		const draw = await table.draw({ displayChat: false });
		const results = Array.isArray(draw?.results) ? draw.results : [];
		const parts = results.map(r => {
			const label = r?.description || r?.text || r?.name || "";
			if (r?.documentUuid && !String(label).includes("@UUID")) {
				return `@UUID[${r.documentUuid}]{${label || r.name || r.documentUuid}}`;
			}
			return String(label).trim();
		}).filter(Boolean);
		return {
			raw: parts.join(" · "),
			roll: draw?.roll ?? null,
			tableName: table.name ?? "",
			tableUuid: uuid,
		};
	}

	/** @override */
	async render(options) {
		if (!globalThis.game?.user?.isGM) return this;
		return super.render(options);
	}

	async toggleInterface(force = false) {
		if (!force && !globalThis.game?.user?.isGM) {
			globalThis.ui?.notifications?.error?.(
				game.i18n.localize("SHADOWDARK.error.general.gm_required")
			);
			return;
		}
		if (this.rendered) {
			await this.close();
		}
		else {
			await this.render({ force: true });
		}
	}

	async generate(generatorKey) {
		if (!globalThis.game?.user?.isGM) {
			globalThis.ui?.notifications?.error?.(
				game.i18n.localize("SHADOWDARK.error.general.gm_required")
			);
			return null;
		}
		const def = GENERATORS[generatorKey];
		if (!def || this._rolling) return null;

		this._rolling = true;
		if (this.rendered) this.render();

		try {
			const draws = await Promise.all(def.parts.map(p => GmGeneratorsSD._drawTable(p.tableKey)));
			const rolls = draws.map(d => d.roll).filter(Boolean);
			await GmGeneratorsSD._showDice3D(rolls, this.whisper);

			const enrichedParts = await Promise.all(draws.map(d => GmGeneratorsSD._enrichHtml(d.raw)));

			const header = game.i18n.localize(def.headerKey);
			const toggleTip = game.i18n.localize("SHADOWDARK.chat.gm_generators.toggle_tables_tooltip");
			const openTip = game.i18n.localize("SHADOWDARK.chat.gm_generators.open_table_tooltip");
			const drawerRows = draws
				.filter(d => d.tableUuid || d.roll)
				.map(d => {
					const rollLabel = d.roll?.total != null
						? (d.roll.formula ? `${d.roll.total} (${d.roll.formula})` : String(d.roll.total))
						: "";
					const tableLabel = d.tableName || d.tableUuid || "";
					return `<div class="sd-gen-drawer-row"><button type="button" class="sd-gen-table-link" data-action="open-roll-table" data-table-uuid="${escapeHtml(d.tableUuid)}" title="${escapeHtml(openTip)}"><i class="fa-solid fa-table-list"></i> ${escapeHtml(tableLabel)}</button><span class="sd-gen-roll-num">${escapeHtml(rollLabel)}</span></div>`;
				});

			const hasDrawer = drawerRows.length > 0;
			const drawerHtml = hasDrawer
				? `\n\t<div class="sd-gen-drawer">${drawerRows.join("")}</div>`
				: "";

			let rollBoxHtml = "";
			if (draws.length === 1 && draws[0]?.roll?.total != null) {
				const formula = draws[0].roll.formula || def.badge || "";
				rollBoxHtml = renderDndRollBox({
					formula,
					total: draws[0].roll.total,
					clickable: hasDrawer,
					tooltip: hasDrawer ? toggleTip : "",
				});
			}
			else if (draws.length > 1) {
				const totals = draws.map(d => d.roll?.total).filter(t => t != null);
				const formulas = draws.map(d => d.roll?.formula).filter(Boolean);
				const totalStr = totals.length > 0
					? totals.join(" · ")
					: (def.badgeKey ? game.i18n.localize(def.badgeKey) : "");
				const formulaStr = formulas.length > 0
					? formulas.join(" · ")
					: (def.badgeKey ? game.i18n.localize(def.badgeKey) : "");
				if (totalStr) {
					rollBoxHtml = renderDndRollBox({
						formula: formulaStr,
						total: totalStr,
						clickable: hasDrawer,
						multi: true,
						tooltip: hasDrawer ? toggleTip : "",
					});
				}
			}
			else if (hasDrawer) {
				const fallback = def.badge ?? (def.badgeKey ? game.i18n.localize(def.badgeKey) : "");
				if (fallback) {
					rollBoxHtml = renderDndRollBox({
						formula: fallback,
						total: "—",
						clickable: true,
						tooltip: toggleTip,
					});
				}
			}

			let bodyHtml = "";
			if (def.mode === "rows") {
				const rows = [];
				for (let idx = 0; idx < def.parts.length; idx += 1) {
					const part = def.parts[idx];
					if (part.splitTrapEffect) {
						const { damage, effect } = GmGeneratorsSD._splitTrapEffect(draws[idx].raw);
						const damageLabel = escapeHtml(game.i18n.localize("SHADOWDARK.chat.gm_generators.label_damage"));
						const damageHtml = await GmGeneratorsSD._enrichHtml(damage);
						rows.push(`<div class="sd-gen-row"><span class="sd-gen-row-label">${damageLabel}</span><span class="sd-gen-row-val">${damageHtml}</span></div>`);
						if (effect) {
							const effectLabel = escapeHtml(game.i18n.localize("SHADOWDARK.chat.gm_generators.label_effect"));
							const effectHtml = GmGeneratorsSD._stripEffectPrefix(
								await GmGeneratorsSD._enrichHtml(GmGeneratorsSD._capitalizePlainEffect(effect))
							);
							rows.push(`<div class="sd-gen-row"><span class="sd-gen-row-label">${effectLabel}</span><span class="sd-gen-row-val">${effectHtml}</span></div>`);
						}
					}
					else {
						const label = escapeHtml(game.i18n.localize(part.labelKey));
						rows.push(`<div class="sd-gen-row"><span class="sd-gen-row-label">${label}</span><span class="sd-gen-row-val">${enrichedParts[idx]}</span></div>`);
					}
				}
				bodyHtml = `<div class="sd-gen-rows">${rows.join("")}</div>`;
			}
			else if (def.mode === "join") {
				const combined = draws.map(d => d.raw).filter(Boolean).join(def.separator ?? " ");
				const html = await GmGeneratorsSD._enrichHtml(combined);
				bodyHtml = `<div class="sd-gen-center">${html}</div>`;
			}
			else if (def.mode === "center") {
				bodyHtml = `<div class="sd-gen-center">${enrichedParts[0] ?? ""}</div>`;
			}
			else {
				bodyHtml = `<div class="sd-gen-single">${enrichedParts[0] ?? ""}</div>`;
			}

			const content = `
<div class="shadowdark chat-card sd-gen-card is-${escapeHtml(def.variant)}">
	<div class="sd-gen-card-header">
		<span>${escapeHtml(header)}</span>
	</div>
	<div class="sd-gen-card-body">
		${rollBoxHtml}
		${bodyHtml}
	</div>${drawerHtml}
</div>`;

			const gmIds = this.whisper ? GmGeneratorsSD._gmWhisperIds() : [];
			const message = await ChatMessage.create({
				content,
				...(this.whisper && gmIds.length > 0 ? { whisper: gmIds } : {}),
			});

			return {
				key: generatorKey,
				whisper: this.whisper,
				results: draws.map(d => d.raw),
				message,
			};
		}
		finally {
			this._rolling = false;
			if (this.rendered) this.render();
		}
	}

	/** @override */
	async _prepareContext(_options) {
		return {
			whisper: this.whisper,
			rolling: this._rolling,
		};
	}

	/** @override */
	_onRender(_context, _options) {
		if (this._listenersBound || !this.element) return;
		this._listenersBound = true;

		this.element.addEventListener("click", async event => {
			const whisperBtn = event.target.closest("[data-action='toggle-whisper']");
			if (whisperBtn) {
				event.preventDefault();
				this.whisper = !this.whisper;
				this.render();
				return;
			}
			const genBtn = event.target.closest("[data-action='generate']");
			if (genBtn && genBtn.dataset.gen) {
				event.preventDefault();
				await this.generate(genBtn.dataset.gen);
			}
		});
	}
}
