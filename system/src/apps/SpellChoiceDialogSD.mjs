export default class SpellChoiceDialogSD extends foundry.applications.api.HandlebarsApplicationMixin(
	foundry.applications.api.ApplicationV2
) {

	static DEFAULT_OPTIONS = {
		id: "sd-spell-choice-dialog",
		tag: "form",
		classes: ["shadowdark", "sd-dialog", "sd-talent-dialog", "sd-spell-choice-dialog"],
		window: {
			resizable: false,
		},
		position: {
			width: 430,
		},
		form: {
			closeOnSubmit: false,
		},
	};

	static PARTS = {
		form: {
			template: "systems/shadowdark-ptbr-system/templates/dialog/spell-choice.hbs",
		},
	};

	constructor(data, options = {}) {
		super(options);
		this.data = data;
		this.submitted = false;
		this.selectedUuid = null;
		this.selectedSpell = null;
	}

	/** @override */
	get title() {
		return game.i18n.localize("SHADOWDARK.dialog.spell_choice.title");
	}

	/**
	 * Opens a spell selection modal filtered by class and spell tier.
	 * Returns the chosen Spell Item document, or null if cancelled/closed.
	 * @param {object} params
	 * @param {string} params.classUuid
	 * @param {number} params.tier
	 * @param {Actor} [params.actor]
	 * @param {Array<Item|object>} [params.alreadySelected]
	 * @returns {Promise<Item|null>}
	 */
	static async prompt({ classUuid, tier, actor = null, alreadySelected = [] } = {}) {
		const targetTier = Number(tier);
		const allSpells = classUuid
			? await shadowdark.compendiums.classSpellBook(classUuid)
			: [];

		const knownUuids = new Set();
		const knownNames = new Set();

		const addKnown = item => {
			if (!item) return;
			if (item.uuid) knownUuids.add(item.uuid);
			if (item.name) knownNames.add(String(item.name).trim().toLowerCase());
		};

		for (const item of (actor?.items ?? [])) {
			if (item.type === "Spell") addKnown(item);
		}
		for (const item of (alreadySelected ?? [])) {
			addKnown(item);
		}

		const spells = allSpells
			.filter(spell => Number(spell.system?.tier) === targetTier)
			.sort((a, b) => String(a.name ?? "").localeCompare(String(b.name ?? ""), "pt-BR"))
			.map(spell => {
				const descHtml = spell.system?.description ?? "";
				let description = String(descHtml)
					.replace(/<\/(p|div|li|h[1-6])>/gi, " ")
					.replace(/<br\s*\/?>/gi, " ")
					.replace(/@UUID\[[^\]]+\]\{([^}]+)\}/gi, "$1")
					.replace(/@UUID\[[^\]]+\]/gi, "");
				description = (shadowdark.utils?.removeHTML
					? shadowdark.utils.removeHTML(description)
					: description.replace(/<[^>]+>/g, " "))
					.replace(/\s+/g, " ")
					.trim();
				const known = knownUuids.has(spell.uuid)
					|| knownNames.has(String(spell.name ?? "").trim().toLowerCase());
				return {
					uuid: spell.uuid,
					item: spell,
					name: spell.name,
					img: spell.img || "icons/svg/book.svg",
					description,
					searchText: `${spell.name} ${description}`.toLowerCase(),
					known,
				};
			});

		const dialog = new SpellChoiceDialogSD({
			tier: targetTier,
			spells,
		});

		dialog.render({ force: true });

		return await new Promise(resolve => {
			dialog.addEventListener("close", () => {
				resolve(dialog.submitted ? dialog.selectedSpell : null);
			}, { once: true });
		});
	}

	/** @override */
	async _prepareContext(options) {
		const context = await super._prepareContext(options);

		context.tier = this.data.tier;
		context.heading = game.i18n.format("SHADOWDARK.dialog.spell_choice.heading", {
			tier: this.data.tier,
		});
		context.hint = game.i18n.localize("SHADOWDARK.dialog.spell_choice.hint");
		context.searchPlaceholder = game.i18n.localize("SHADOWDARK.dialog.spell_choice.search_placeholder");
		context.emptyMessage = game.i18n.localize("SHADOWDARK.dialog.spell_choice.empty");
		context.noResultsMessage = game.i18n.localize("SHADOWDARK.dialog.spell_choice.no_results");
		context.knownLabel = game.i18n.localize("SHADOWDARK.dialog.spell_choice.known");
		context.canContinue = Boolean(this.selectedUuid);

		context.spells = this.data.spells.map(s => ({
			uuid: s.uuid,
			name: s.name,
			img: s.img,
			description: s.description,
			searchText: s.searchText,
			known: s.known,
			selected: s.uuid === this.selectedUuid,
		}));

		return context;
	}

	_syncSelectionUI() {
		if (!this.element) return;
		this.element.querySelectorAll("[data-spell-uuid]").forEach(el => {
			const isSelected = el.dataset.spellUuid === this.selectedUuid;
			el.classList.toggle("selected", isSelected);
			el.setAttribute("aria-pressed", isSelected ? "true" : "false");
		});
		const submitBtn = this.element.querySelector(".sd-talent-continue");
		if (submitBtn) {
			submitBtn.disabled = !this.selectedUuid;
		}
	}

	_applySearchFilter(query) {
		if (!this.element) return;
		const term = String(query ?? "").trim().toLowerCase();
		let visibleCount = 0;
		this.element.querySelectorAll(".sd-talent-option").forEach(el => {
			const haystack = el.dataset.searchText ?? "";
			const matches = !term || haystack.includes(term);
			el.style.display = matches ? "" : "none";
			if (matches) visibleCount += 1;
		});
		const emptyEl = this.element.querySelector(".sd-spell-empty");
		if (emptyEl) {
			if (visibleCount === 0) {
				emptyEl.textContent = term
					? game.i18n.localize("SHADOWDARK.dialog.spell_choice.no_results")
					: game.i18n.localize("SHADOWDARK.dialog.spell_choice.empty");
				emptyEl.style.display = "";
			}
			else {
				emptyEl.style.display = "none";
			}
		}
	}

	/** @override */
	_onRender(context, options) {
		super._onRender(context, options);

		const searchInput = this.element.querySelector(".sd-spell-search");
		if (searchInput) {
			searchInput.addEventListener("input", event => {
				this._applySearchFilter(event.currentTarget.value);
			});
			searchInput.addEventListener("keydown", event => {
				if (event.key === "Enter") {
					event.preventDefault();
				}
			});
		}

		this.element.querySelectorAll('[data-action="open-item"]').forEach(el => {
			el.addEventListener("click", async event => {
				event.preventDefault();
				event.stopPropagation();
				const uuid = el.dataset.openUuid;
				const match = this.data.spells.find(s => s.uuid === uuid);
				const doc = match?.item?.sheet
					? match.item
					: (uuid ? await fromUuid(uuid) : null);
				doc?.sheet?.render(true);
			});
		});

		this.element.querySelectorAll("[data-spell-uuid]").forEach(el => {
			el.addEventListener("click", event => {
				if (event.target.closest('[data-action="open-item"]')) return;
				if (el.classList.contains("is-known")) return;
				event.preventDefault();
				this.selectedUuid = el.dataset.spellUuid;
				this._syncSelectionUI();
			});
			el.addEventListener("keydown", event => {
				if (event.target.closest('[data-action="open-item"]')) return;
				if (event.key !== "Enter" && event.key !== " ") return;
				if (el.classList.contains("is-known")) return;
				event.preventDefault();
				this.selectedUuid = el.dataset.spellUuid;
				this._syncSelectionUI();
			});
		});

		if (!this._submitBound) {
			this._submitBound = true;
			this.element.addEventListener("submit", async event => {
				event.preventDefault();
				if (!this.selectedUuid) return;

				const chosen = this.data.spells.find(s => s.uuid === this.selectedUuid);
				if (!chosen || chosen.known) return;

				this.selectedSpell = chosen.item?.toObject
					? chosen.item
					: ((await fromUuid(chosen.uuid)) ?? chosen.item);
				this.submitted = true;
				this.close();
			});
		}
	}
}
