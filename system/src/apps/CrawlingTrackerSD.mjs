import { renderDndRollBox } from "../utils/RollBoxSD.mjs";

const SYS_ID = "shadowdark-ptbr-system";
const STATE_SETTING = "crawlingTrackerState";

const DANGERS = {
	unsafe: { key: "unsafe", freq: 3 },
	risky: { key: "risky", freq: 2 },
	deadly: { key: "deadly", freq: 1 },
};

const DISTANCE_TABLE_UUID = "Compendium.shadowdark-ptbr-system.rollable-tables.RollTable.qwzmxwaurxwhTc4f";
const ACTIVITY_TABLE_UUID = "Compendium.shadowdark-ptbr-system.rollable-tables.RollTable.wPg13uAPhmRPtd8y";
const REACTION_TABLE_UUID = "Compendium.shadowdark-ptbr-system.rollable-tables.RollTable.ZtQzGRfn64Et3yge";

const COMPENDIUM_ENCOUNTER_TABLES = [
	{
		uuid: "Compendium.shadowdark-ptbr-system.rollable-tables.RollTable.PJmTjgwiPdZcYBYT",
		labelKey: "SHADOWDARK.app.crawling_tracker.table_ruins",
	},
	{
		uuid: "Compendium.shadowdark-ptbr-system.rollable-tables.RollTable.AsJlWy1q0mmq5caV",
		labelKey: "SHADOWDARK.app.crawling_tracker.table_something",
	},
];

const DEFAULT_STATE = {
	round: 0,
	danger: "unsafe",
	chaMod: 0,
	tableUuid: "",
	autoCheck: true,
	whisper: true,
};

const FALLBACK_DISTANCE = [
	{ min: 1, max: 1, text: "Adjacente" },
	{ min: 2, max: 4, text: "Perto" },
	{ min: 5, max: 6, text: "Longe" },
];

const FALLBACK_ACTIVITY = [
	{ min: 2, max: 4, text: "Caçando" },
	{ min: 5, max: 6, text: "Comendo" },
	{ min: 7, max: 8, text: "Construindo/em seu ninho" },
	{ min: 9, max: 10, text: "Socializando/brincando" },
	{ min: 11, max: 11, text: "Mantendo guarda" },
	{ min: 12, max: 12, text: "Dormindo" },
];

const FALLBACK_REACTION = [
	{ min: -Infinity, max: 6, text: "Hostil" },
	{ min: 7, max: 8, text: "Desconfiado" },
	{ min: 9, max: 9, text: "Neutro" },
	{ min: 10, max: 11, text: "Curioso" },
	{ min: 12, max: Infinity, text: "Amigável" },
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

function formatSignedMod(mod) {
	const n = Number(mod ?? 0);
	return n >= 0 ? `+${n}` : `${n}`;
}

function clamp(val, min, max) {
	return Math.max(min, Math.min(max, val));
}

function lookupFallback(entries, total) {
	const found = entries.find(e => total >= e.min && total <= e.max);
	return found?.text ?? "";
}

export default class CrawlingTrackerSD extends foundry.applications.api.HandlebarsApplicationMixin(
	foundry.applications.api.ApplicationV2
) {

	static get SYS_ID() {
		return SYS_ID;
	}

	static get STATE_SETTING() {
		return STATE_SETTING;
	}

	static get DANGERS() {
		return DANGERS;
	}

	static get DISTANCE_TABLE_UUID() {
		return DISTANCE_TABLE_UUID;
	}

	static get ACTIVITY_TABLE_UUID() {
		return ACTIVITY_TABLE_UUID;
	}

	static get REACTION_TABLE_UUID() {
		return REACTION_TABLE_UUID;
	}

	static get COMPENDIUM_ENCOUNTER_TABLES() {
		return COMPENDIUM_ENCOUNTER_TABLES;
	}

	static get DEFAULT_STATE() {
		return { ...DEFAULT_STATE };
	}

	static DEFAULT_OPTIONS = {
		id: "sd-crawling-tracker",
		tag: "div",
		classes: ["shadowdark", "sd-dialog", "sd-crawling-tracker"],
		window: {
			resizable: false,
		},
		position: {
			width: 340,
		},
	};

	static PARTS = {
		form: {
			template: "systems/shadowdark-ptbr-system/templates/apps/crawling-tracker.hbs",
		},
	};

	constructor(options = {}) {
		super(options);
		// Do not access game.settings here; instantiated during init before settings registration.
		this._localState = { ...DEFAULT_STATE };
		this._listenersBound = false;
		this._rolling = false;
	}

	/** @override */
	get title() {
		return game.i18n.localize("SHADOWDARK.app.crawling_tracker.title");
	}

	static _sanitizeState(raw = {}) {
		const merged = { ...DEFAULT_STATE, ...(raw && typeof raw === "object" ? raw : {}) };
		const round = Number.isFinite(Number(merged.round)) ? Math.max(0, Math.floor(Number(merged.round))) : 0;
		const danger = Object.prototype.hasOwnProperty.call(DANGERS, merged.danger) ? merged.danger : "unsafe";
		const chaRaw = Number(merged.chaMod);
		const chaMod = Number.isFinite(chaRaw) ? clamp(Math.trunc(chaRaw), -4, 4) : 0;
		const tableUuid = typeof merged.tableUuid === "string" ? merged.tableUuid : "";
		const autoCheck = Boolean(merged.autoCheck);
		const whisper = Boolean(merged.whisper);
		return { round, danger, chaMod, tableUuid, autoCheck, whisper };
	}

	static computeNextCheckInfo(round, danger) {
		const cfg = DANGERS[danger] ?? DANGERS.unsafe;
		const r = Math.max(0, Math.floor(Number(round ?? 0)));
		const isCheckRound = r > 0 && (r % cfg.freq === 0);
		const remaining = cfg.freq - (r % cfg.freq);
		return { freq: cfg.freq, isCheckRound, remaining };
	}

	static _reactionClass(total) {
		const n = Number(total ?? 0);
		if (n <= 6) return "is-hostile";
		if (n <= 8) return "is-suspicious";
		if (n === 9) return "is-neutral";
		if (n <= 11) return "is-curious";
		return "is-friendly";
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

	static async _resolveTableText(uuid, rollTotal, fallbackEntries, { clampMin = null } = {}) {
		const lookupVal = clampMin !== null ? Math.max(clampMin, rollTotal) : rollTotal;
		if (uuid && typeof globalThis.fromUuid === "function") {
			try {
				const table = await globalThis.fromUuid(uuid);
				if (table && typeof table.getResultsForRoll === "function") {
					const results = table.getResultsForRoll(lookupVal) ?? [];
					const first = results[0];
					const txt = first?.description || first?.text || first?.name;
					if (txt) return String(txt).trim();
				}
			}
			catch {
				// Fall through to embedded fallback table
			}
		}
		return lookupFallback(fallbackEntries, rollTotal);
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

	static async _drawOptionalTable(tableUuid) {
		if (!tableUuid || typeof globalThis.fromUuid !== "function") return null;
		let table = null;
		try {
			table = await globalThis.fromUuid(tableUuid);
		}
		catch {
			return null;
		}
		if (!table || typeof table.draw !== "function") return null;

		const draw = await table.draw({ displayChat: false });
		const results = Array.isArray(draw?.results) ? draw.results : [];
		const parts = results.map(r => {
			const label = r?.description || r?.text || r?.name || "";
			if (r?.documentUuid && !String(label).includes("@UUID")) {
				return `@UUID[${r.documentUuid}]{${label || r.name || r.documentUuid}}`;
			}
			return String(label);
		}).filter(Boolean);

		const raw = parts.join(" · ");
		const html = await this._enrichHtml(raw);
		return {
			uuid: tableUuid,
			name: table.name ?? "",
			roll: draw?.roll ?? null,
			html,
		};
	}

	getState() {
		try {
			if (globalThis.game?.settings?.get) {
				const stored = globalThis.game.settings.get(SYS_ID, STATE_SETTING);
				if (stored && typeof stored === "object") {
					this._localState = CrawlingTrackerSD._sanitizeState(stored);
					return { ...this._localState };
				}
			}
		}
		catch {
			// Setting may not be registered yet during init or unit tests
		}
		return { ...this._localState };
	}

	async updateState(patch = {}) {
		const next = CrawlingTrackerSD._sanitizeState({
			...this.getState(),
			...(patch && typeof patch === "object" ? patch : {}),
		});
		this._localState = next;
		try {
			if (globalThis.game?.settings?.set) {
				await globalThis.game.settings.set(SYS_ID, STATE_SETTING, next);
			}
		}
		catch {
			// Keep local state if settings persistence is unavailable
		}
		if (this.rendered) {
			this.render();
		}
		return { ...next };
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

	async advanceRound() {
		if (this._rolling) return null;
		const current = this.getState();
		const nextRound = current.round + 1;
		await this.updateState({ round: nextRound });
		const cfg = DANGERS[current.danger] ?? DANGERS.unsafe;
		if (current.autoCheck && (nextRound % cfg.freq === 0)) {
			return await this.checkEncounter();
		}
		return { round: nextRound, checked: false };
	}

	async resetRounds() {
		return await this.updateState({ round: 0 });
	}

	async checkEncounter({ forcedCheckRoll = null } = {}) {
		if (this._rolling) return null;
		this._rolling = true;
		if (this.rendered) this.render();

		try {
			const state = this.getState();
			const cfg = DANGERS[state.danger] ?? DANGERS.unsafe;
			const dangerLabel = game.i18n.localize(`SHADOWDARK.app.crawling_tracker.danger_${cfg.key}`);
			const whisperIds = state.whisper ? CrawlingTrackerSD._gmWhisperIds() : [];
			const baseChatData = state.whisper && whisperIds.length > 0 ? { whisper: whisperIds } : {};

			const checkRoll = forcedCheckRoll ?? new Roll("1d6");
			if (!checkRoll._evaluated) {
				await checkRoll.evaluate();
			}
			await CrawlingTrackerSD._showDice3D([checkRoll], state.whisper);

			const checkTotal = Number(checkRoll.total ?? 0);

			if (checkTotal > 1) {
				const header = game.i18n.format("SHADOWDARK.chat.crawling_tracker.clear_header", {
					round: state.round,
				});
				const rollBoxHtml = renderDndRollBox({
					formula: "1d6",
					total: checkTotal,
				});
				const freqText = cfg.freq === 1
					? game.i18n.localize("SHADOWDARK.app.crawling_tracker.every_round")
					: game.i18n.format("SHADOWDARK.app.crawling_tracker.every_n_rounds", { count: cfg.freq });
				const titleLine = game.i18n.localize("SHADOWDARK.chat.crawling_tracker.clear_title");
				const bodyLine = game.i18n.format("SHADOWDARK.chat.crawling_tracker.clear_body", {
					danger: escapeHtml(dangerLabel),
					freq: escapeHtml(freqText),
				});

				const content = `
<div class="shadowdark chat-card sd-crawl-card is-clear">
	<div class="sd-crawl-card-header">
		<span>${escapeHtml(header)}</span>
	</div>
	<div class="sd-crawl-card-body">
		${rollBoxHtml}
		<div class="sd-crawl-clear-title">${escapeHtml(titleLine)}</div>
		<p class="sd-crawl-clear-desc">${bodyLine}</p>
	</div>
</div>`;

				const message = await ChatMessage.create({
					content,
					...baseChatData,
				});

				return { encounter: false, checkTotal, message };
			}

			// Encounter triggered (1 on 1d6)
			const distanceRoll = new Roll("1d6");
			const activityRoll = new Roll("2d6");
			const reactionFormula = state.chaMod === 0 ? "2d6" : "2d6 + @cha";
			const reactionRoll = new Roll(reactionFormula, state.chaMod === 0 ? {} : { cha: state.chaMod });

			await Promise.all([
				distanceRoll.evaluate(),
				activityRoll.evaluate(),
				reactionRoll.evaluate(),
			]);

			const optional = await CrawlingTrackerSD._drawOptionalTable(state.tableUuid);

			const diceToShow = [distanceRoll, activityRoll, reactionRoll];
			if (optional?.roll) diceToShow.push(optional.roll);
			await CrawlingTrackerSD._showDice3D(diceToShow, state.whisper);

			const distTotal = Number(distanceRoll.total ?? 0);
			const actTotal = Number(activityRoll.total ?? 0);
			const reactTotal = Number(reactionRoll.total ?? 0);

			const [distanceText, activityText, reactionText] = await Promise.all([
				CrawlingTrackerSD._resolveTableText(DISTANCE_TABLE_UUID, distTotal, FALLBACK_DISTANCE),
				CrawlingTrackerSD._resolveTableText(ACTIVITY_TABLE_UUID, actTotal, FALLBACK_ACTIVITY),
				CrawlingTrackerSD._resolveTableText(REACTION_TABLE_UUID, reactTotal, FALLBACK_REACTION, { clampMin: 0 }),
			]);

			const reactionClass = CrawlingTrackerSD._reactionClass(reactTotal);
			const reactionFormulaLabel = state.chaMod === 0
				? "2d6"
				: `2d6${formatSignedMod(state.chaMod)}`;

			const header = game.i18n.localize("SHADOWDARK.chat.crawling_tracker.encounter_header");
			const rollBoxHtml = renderDndRollBox({
				formula: `1d6 · Rodada ${state.round}`,
				total: 1,
				state: "failure",
			});
			const distLabel = game.i18n.localize("SHADOWDARK.chat.crawling_tracker.distance");
			const actLabel = game.i18n.localize("SHADOWDARK.chat.crawling_tracker.activity");
			const reactLabel = game.i18n.localize("SHADOWDARK.chat.crawling_tracker.reaction");

			const optRollHtml = optional?.roll?.total != null
				? `<span class="sd-gen-roll-num">${escapeHtml(optional.roll.formula ? `${optional.roll.total} (${optional.roll.formula})` : String(optional.roll.total))}</span>`
				: "";
			const optionalBlock = optional
				? `
		<div class="sd-crawl-extra">
			<div class="sd-crawl-extra-label">
				<button type="button" class="sd-gen-table-link" data-action="open-roll-table" data-table-uuid="${escapeHtml(optional.uuid ?? "")}">
					<i class="fa-solid fa-table-list"></i> ${escapeHtml(optional.name)}
				</button>
				${optRollHtml}
			</div>
			<div class="sd-crawl-extra-text">${optional.html}</div>
		</div>`
				: "";

			const content = `
<div class="shadowdark chat-card sd-crawl-card is-encounter">
	<div class="sd-crawl-card-header">
		<span>${escapeHtml(header)}</span>
	</div>
	<div class="sd-crawl-card-body">
		${rollBoxHtml}
		<div class="sd-crawl-grid">
			<div class="sd-crawl-cell">
				<div class="sd-crawl-cell-label">${escapeHtml(distLabel)}</div>
				<div class="sd-crawl-cell-value">${escapeHtml(distanceText)}</div>
				<div class="sd-crawl-cell-roll">${distTotal} (1d6)</div>
			</div>
			<div class="sd-crawl-cell">
				<div class="sd-crawl-cell-label">${escapeHtml(actLabel)}</div>
				<div class="sd-crawl-cell-value">${escapeHtml(activityText)}</div>
				<div class="sd-crawl-cell-roll">${actTotal} (2d6)</div>
			</div>
			<div class="sd-crawl-cell">
				<div class="sd-crawl-cell-label">${escapeHtml(reactLabel)}</div>
				<div class="sd-crawl-cell-value">
					<span class="sd-crawl-reaction ${reactionClass}">${escapeHtml(reactionText)}</span>
				</div>
				<div class="sd-crawl-cell-roll">${reactTotal} (${reactionFormulaLabel})</div>
			</div>
		</div>${optionalBlock}
	</div>
</div>`;

			const message = await ChatMessage.create({
				content,
				...baseChatData,
			});

			return {
				encounter: true,
				checkTotal: 1,
				distance: { total: distTotal, text: distanceText },
				activity: { total: actTotal, text: activityText },
				reaction: { total: reactTotal, text: reactionText, cls: reactionClass },
				optional,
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
		const state = this.getState();
		const info = CrawlingTrackerSD.computeNextCheckInfo(state.round, state.danger);
		const dangerLabel = game.i18n.localize(`SHADOWDARK.app.crawling_tracker.danger_${state.danger}`);

		let nextCheckText = "";
		if (info.isCheckRound) {
			nextCheckText = game.i18n.format("SHADOWDARK.app.crawling_tracker.check_round_now", {
				danger: dangerLabel,
				freq: info.freq,
			});
		}
		else if (info.remaining === 1) {
			nextCheckText = game.i18n.localize("SHADOWDARK.app.crawling_tracker.next_check_one");
		}
		else {
			nextCheckText = game.i18n.format("SHADOWDARK.app.crawling_tracker.next_check_many", {
				count: info.remaining,
			});
		}

		const dangers = Object.values(DANGERS).map(cfg => ({
			key: cfg.key,
			label: game.i18n.localize(`SHADOWDARK.app.crawling_tracker.danger_${cfg.key}`),
			freqLabel: cfg.freq === 1
				? game.i18n.localize("SHADOWDARK.app.crawling_tracker.every_round")
				: game.i18n.format("SHADOWDARK.app.crawling_tracker.every_n_rounds", { count: cfg.freq }),
			isActive: state.danger === cfg.key,
			isDeadly: cfg.key === "deadly",
		}));

		const chaOptions = [];
		for (let i = -4; i <= 4; i++) {
			chaOptions.push({
				value: i,
				label: formatSignedMod(i),
				selected: state.chaMod === i,
			});
		}

		const compendiumTables = COMPENDIUM_ENCOUNTER_TABLES.map(t => ({
			uuid: t.uuid,
			label: game.i18n.localize(t.labelKey),
			selected: state.tableUuid === t.uuid,
		}));

		const worldTables = Array.from(globalThis.game?.tables ?? [])
			.filter(t => t?.uuid && t?.name)
			.sort((a, b) => a.name.localeCompare(b.name))
			.map(t => ({
				uuid: t.uuid,
				name: t.name,
				selected: state.tableUuid === t.uuid,
			}));

		return {
			round: state.round,
			danger: state.danger,
			dangers,
			nextCheckText,
			chaMod: state.chaMod,
			chaOptions,
			compendiumTables,
			worldTables,
			hasWorldTables: worldTables.length > 0,
			tableUuid: state.tableUuid,
			autoCheck: state.autoCheck,
			whisper: state.whisper,
			rolling: this._rolling,
		};
	}

	/** @override */
	_onRender(_context, _options) {
		if (this._listenersBound || !this.element) return;
		this._listenersBound = true;

		this.element.addEventListener("click", async event => {
			const target = event.target.closest("[data-action]");
			if (!target) return;
			const action = target.dataset.action;

			if (action === "set-danger") {
				event.preventDefault();
				const danger = target.dataset.danger;
				if (danger) await this.updateState({ danger });
			}
			else if (action === "toggle-whisper") {
				event.preventDefault();
				const state = this.getState();
				await this.updateState({ whisper: !state.whisper });
			}
			else if (action === "next-round") {
				event.preventDefault();
				await this.advanceRound();
			}
			else if (action === "check-encounter") {
				event.preventDefault();
				await this.checkEncounter();
			}
			else if (action === "reset-rounds") {
				event.preventDefault();
				await this.resetRounds();
			}
		});

		this.element.addEventListener("change", async event => {
			const el = event.target;
			if (!el?.name) return;

			if (el.name === "chaMod") {
				await this.updateState({ chaMod: Number(el.value) });
			}
			else if (el.name === "tableUuid") {
				await this.updateState({ tableUuid: el.value });
			}
			else if (el.name === "autoCheck") {
				await this.updateState({ autoCheck: Boolean(el.checked) });
			}
		});
	}
}
