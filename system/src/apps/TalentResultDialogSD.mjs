const IGNORED_CHOICE_TEXTS = [
	/^escolha\s*1$/i,
	/^choose\s*1$/i,
	/^or$/i,
	/^ou$/i,
	/^or\s*\+2\s*points\s*to\s*distribute/i,
	/^ou\s*\+2\s*pontos\s*para\s*distribuir/i,
];

const TWO_STATS_TEXT_RE = /(two\s+stats|dois\s+atributos|2\s+atributos|\+1\s+point\s+to\s+two)/i;
const STAT_DISTRIBUTION_TEXT_RE = /(distribuir\s+entre\s+atributos|distribute\s+to\s+stats|\+2\s+pontos?\s+para\s+distribuir|\+2\s+points?\s+to\s+distribute)/i;
const PLUS_ONE_STAT_RE = /^\+1\s+(de|to)\s+/i;

function cleanPlainDescription(html) {
	let text = String(html ?? "")
		.replace(/<\/(p|div|li|h[1-6])>/gi, " ")
		.replace(/<br\s*\/?>/gi, " ")
		.replace(/@UUID\[[^\]]+\]\{([^}]+)\}/gi, "$1")
		.replace(/@UUID\[[^\]]+\]/gi, "");
	if (shadowdark.utils?.removeHTML) {
		text = shadowdark.utils.removeHTML(text);
	}
	else {
		text = text.replace(/<[^>]+>/g, " ");
	}
	return text.replace(/\s+/g, " ").trim();
}

export default class TalentResultDialogSD extends foundry.applications.api.HandlebarsApplicationMixin(
	foundry.applications.api.ApplicationV2
) {

	static DEFAULT_OPTIONS = {
		id: "sd-talent-result-dialog",
		tag: "form",
		classes: ["shadowdark", "sd-dialog", "sd-talent-dialog"],
		window: {
			resizable: false,
		},
		position: {
			width: 420,
		},
		form: {
			closeOnSubmit: false,
		},
	};

	static PARTS = {
		form: {
			template: "systems/shadowdark-ptbr-system/templates/dialog/talent-result.hbs",
		},
	};

	constructor(data, options = {}) {
		super(options);
		this.data = data;
		this.submitted = false;
		this.selectedItems = null;
		this.selectedUuids = new Set();

		if (data.mode === "single" && data.options.length === 1) {
			this.selectedUuids.add(data.options[0].uuid);
		}
	}

	/** @override */
	get title() {
		return game.i18n.localize(
			this.data.isBoon
				? "SHADOWDARK.dialog.talent_result.title_boon"
				: "SHADOWDARK.dialog.talent_result.title"
		);
	}

	/**
	 * Resolves a single TableResult document into an Item, RollTable, or null.
	 * Supports both Foundry v13 `documentUuid` and legacy `documentCollection`/`documentId`.
	 * @param {object} result
	 * @returns {Promise<Document|null>}
	 */
	static async _resolveTableResultDocument(result) {
		if (!result) return null;

		if (result.documentUuid) {
			try {
				const doc = await fromUuid(result.documentUuid);
				if (doc) return doc;
			}
			catch (err) {
				console.warn("Shadowdark | Falha ao resolver documentUuid:", result.documentUuid, err);
			}
		}

		if (result.documentCollection && result.documentId) {
			const pack = game.packs?.get(result.documentCollection);
			if (pack) {
				try {
					const doc = await pack.getDocument(result.documentId);
					if (doc) return doc;
				}
				catch (err) {
					console.warn("Shadowdark | Falha ao resolver documento no compêndio:", result.documentCollection, result.documentId, err);
				}
			}

			const uuid = `Compendium.${result.documentCollection}.${result.documentId}`;
			try {
				const doc = await fromUuid(uuid);
				if (doc) return doc;
			}
			catch (err) {
				console.warn("Shadowdark | Falha ao resolver UUID:", uuid, err);
			}
		}

		return null;
	}

	/**
	 * Extracts unique Item choices and informative text notes from a table draw.
	 * Recursively expands referenced RollTables (e.g., "Distribuir entre Atributos").
	 * @param {object} draw
	 * @returns {Promise<object>}
	 */
	static async resolveDrawOptions(draw) {
		const optionsByUuid = new Map();
		const textNotes = [];
		const visitedTables = new Set();
		let hasStatDistribution = false;
		let requiresTwoStats = false;

		const collectResults = async (results, fromNestedTable = false) => {
			for (const r of (results ?? [])) {
				const rawText = String(r.description || r.text || "").trim();
				const isTextResult = (r.type === "text" || r.type === 0)
					|| (!r.documentUuid && !r.documentCollection && !r.documentId);

				if (isTextResult) {
					if (!rawText) continue;
					const cleanText = cleanPlainDescription(rawText);
					if (!cleanText) continue;
					if (TWO_STATS_TEXT_RE.test(cleanText)) {
						requiresTwoStats = true;
					}
					if (STAT_DISTRIBUTION_TEXT_RE.test(cleanText)) {
						hasStatDistribution = true;
					}
					const isBoilerplate = IGNORED_CHOICE_TEXTS.some(re => re.test(cleanText));
					if (!isBoilerplate && !textNotes.includes(cleanText)) {
						textNotes.push(cleanText);
					}
					continue;
				}

				const doc = await this._resolveTableResultDocument(r);
				if (!doc) {
					if (rawText) {
						const cleanText = shadowdark.utils?.removeHTML
							? shadowdark.utils.removeHTML(rawText).trim()
							: rawText;
						if (cleanText && !textNotes.includes(cleanText)) textNotes.push(cleanText);
					}
					continue;
				}

				if (doc.documentName === "RollTable") {
					hasStatDistribution = true;
					if (!visitedTables.has(doc.uuid)) {
						visitedTables.add(doc.uuid);
						const nestedResults = doc.results ? Array.from(doc.results) : [];
						await collectResults(nestedResults, true);
					}
					continue;
				}

				if (doc.documentName === "Item" && !optionsByUuid.has(doc.uuid)) {
					const descHtml = doc.system?.description ?? "";
					const description = cleanPlainDescription(descHtml);
					optionsByUuid.set(doc.uuid, {
						uuid: doc.uuid,
						item: doc,
						name: doc.name,
						img: doc.img || "icons/svg/item-bag.svg",
						description,
						isPlusOneStat: PLUS_ONE_STAT_RE.test(doc.name),
						fromNestedTable,
					});
				}
			}
		};

		await collectResults(draw?.results ?? []);

		const options = Array.from(optionsByUuid.values());
		const plusOneCount = options.filter(o => o.isPlusOneStat).length;
		const regularCount = options.length - plusOneCount;

		let mode = "info";
		let pickRule = "none";

		if (options.length === 1) {
			mode = "single";
			pickRule = "single";
		}
		else if (options.length > 1) {
			mode = "choice";
			if (requiresTwoStats && regularCount === 0 && plusOneCount >= 2) {
				pickRule = "two";
			}
			else if ((hasStatDistribution || requiresTwoStats || plusOneCount >= 2) && plusOneCount > 0 && regularCount > 0) {
				pickRule = "one-or-two-plus1";
			}
			else {
				pickRule = "one";
			}
		}

		// Filter out stray boilerplate notes when concrete item options exist
		const filteredNotes = options.length > 0
			? textNotes.filter(n => !IGNORED_CHOICE_TEXTS.some(re => re.test(n)))
			: textNotes;

		return {
			mode,
			pickRule,
			options,
			notes: filteredNotes,
			hasStatDistribution,
			requiresTwoStats,
			plusOneCount,
		};
	}

	/**
	 * Resolves a table draw, opens the modal, and returns the selected Item documents
	 * (or null if the user closed the window via X).
	 * @param {object} params
	 * @param {RollTable} params.table
	 * @param {object} params.draw
	 * @param {boolean} [params.isBoon=false]
	 * @returns {Promise<Item[]|null>}
	 */
	static async prompt({ table, draw, isBoon = false } = {}) {
		const resolved = await this.resolveDrawOptions(draw);
		const dialog = new TalentResultDialogSD({
			tableName: table?.name ?? "",
			rollFormula: draw?.roll?.formula ?? table?.formula ?? "",
			rollTotal: draw?.roll?.total ?? null,
			isBoon,
			...resolved,
		});

		dialog.render({ force: true });

		return await new Promise(resolve => {
			dialog.addEventListener("close", () => {
				resolve(dialog.submitted ? dialog.selectedItems : null);
			}, { once: true });
		});
	}

	_getHintKey() {
		if (this.data.mode === "single") {
			return this.data.isBoon
				? "SHADOWDARK.dialog.talent_result.single_hint_boon"
				: "SHADOWDARK.dialog.talent_result.single_hint";
		}
		if (this.data.mode === "choice") {
			if (this.data.pickRule === "two") {
				return "SHADOWDARK.dialog.talent_result.choose_two";
			}
			if (this.data.pickRule === "one-or-two-plus1") {
				return "SHADOWDARK.dialog.talent_result.choose_one_or_two_stats";
			}
			return "SHADOWDARK.dialog.talent_result.choose_one";
		}
		return "";
	}

	_isSelectionValid() {
		const count = this.selectedUuids.size;
		if (this.data.mode === "info") return true;
		if (this.data.mode === "single") return count === 1;

		if (this.data.pickRule === "one") return count === 1;
		if (this.data.pickRule === "two") return count === 2;
		if (this.data.pickRule === "one-or-two-plus1") {
			if (count === 0) return false;
			const selected = this.data.options.filter(o => this.selectedUuids.has(o.uuid));
			const hasRegular = selected.some(o => !o.isPlusOneStat);
			const plusOneSelected = selected.filter(o => o.isPlusOneStat).length;
			if (hasRegular && count === 1) return true;
			const neededPlusOne = Math.min(2, this.data.plusOneCount);
			return !hasRegular && plusOneSelected === neededPlusOne;
		}
		return count >= 1;
	}

	/** @override */
	async _prepareContext(options) {
		const context = await super._prepareContext(options);
		const hintKey = this._getHintKey();

		context.tableName = this.data.tableName;
		context.rollFormula = this.data.rollFormula;
		context.rollTotal = this.data.rollTotal;
		context.hasRollTotal = this.data.rollTotal !== null && this.data.rollTotal !== undefined;
		context.mode = this.data.mode;
		context.isChoice = this.data.mode === "choice";
		context.isInfo = this.data.mode === "info";
		context.hint = hintKey ? game.i18n.localize(hintKey) : "";
		context.notes = this.data.notes;
		context.canContinue = this._isSelectionValid();

		context.options = this.data.options.map(o => ({
			uuid: o.uuid,
			name: o.name,
			img: o.img,
			description: o.description,
			isPlusOneStat: o.isPlusOneStat,
			selected: this.selectedUuids.has(o.uuid),
		}));

		return context;
	}

	_syncSelectionUI() {
		if (!this.element) return;
		this.element.querySelectorAll("[data-option-uuid]").forEach(el => {
			const isSelected = this.selectedUuids.has(el.dataset.optionUuid);
			el.classList.toggle("selected", isSelected);
			el.setAttribute("aria-pressed", isSelected ? "true" : "false");
		});
		const submitBtn = this.element.querySelector(".sd-talent-continue");
		if (submitBtn) {
			submitBtn.disabled = !this._isSelectionValid();
		}
	}

	_toggleOption(uuid) {
		const option = this.data.options.find(o => o.uuid === uuid);
		if (!option) return;

		if (this.data.pickRule === "one") {
			this.selectedUuids.clear();
			this.selectedUuids.add(uuid);
		}
		else if (this.data.pickRule === "two") {
			if (this.selectedUuids.has(uuid)) {
				this.selectedUuids.delete(uuid);
			}
			else if (this.selectedUuids.size < 2) {
				this.selectedUuids.add(uuid);
			}
		}
		else if (this.data.pickRule === "one-or-two-plus1") {
			if (this.selectedUuids.has(uuid)) {
				this.selectedUuids.delete(uuid);
			}
			else if (!option.isPlusOneStat) {
				this.selectedUuids.clear();
				this.selectedUuids.add(uuid);
			}
			else {
				// Remove any selected regular talent when picking +1 stat options
				for (const selUuid of Array.from(this.selectedUuids)) {
					const selOpt = this.data.options.find(o => o.uuid === selUuid);
					if (selOpt && !selOpt.isPlusOneStat) this.selectedUuids.delete(selUuid);
				}
				const maxPlusOne = Math.min(2, this.data.plusOneCount);
				if (this.selectedUuids.size < maxPlusOne) {
					this.selectedUuids.add(uuid);
				}
			}
		}

		this._syncSelectionUI();
	}

	/** @override */
	_onRender(context, options) {
		super._onRender(context, options);

		this.element.querySelectorAll('[data-action="open-item"]').forEach(el => {
			el.addEventListener("click", async event => {
				event.preventDefault();
				event.stopPropagation();
				const uuid = el.dataset.openUuid;
				const match = this.data.options.find(o => o.uuid === uuid);
				const doc = match?.item?.sheet
					? match.item
					: (uuid ? await fromUuid(uuid) : null);
				doc?.sheet?.render(true);
			});
		});

		if (this.data.mode === "choice") {
			this.element.querySelectorAll("[data-option-uuid]").forEach(el => {
				el.addEventListener("click", event => {
					if (event.target.closest('[data-action="open-item"]')) return;
					event.preventDefault();
					this._toggleOption(el.dataset.optionUuid);
				});
				el.addEventListener("keydown", event => {
					if (event.target.closest('[data-action="open-item"]')) return;
					if (event.key !== "Enter" && event.key !== " ") return;
					event.preventDefault();
					this._toggleOption(el.dataset.optionUuid);
				});
			});
		}

		if (!this._submitBound) {
			this._submitBound = true;
			this.element.addEventListener("submit", event => {
				event.preventDefault();
				if (!this._isSelectionValid()) return;

				this.selectedItems = this.data.options
					.filter(o => this.selectedUuids.has(o.uuid))
					.map(o => o.item);
				this.submitted = true;
				this.close();
			});
		}
	}
}
