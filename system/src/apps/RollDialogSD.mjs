const FormDataExtended = foundry.applications.ux.FormDataExtended;

export default class RollDialogSD extends foundry.applications.api.HandlebarsApplicationMixin(
	foundry.applications.api.ApplicationV2
) {

	static DEFAULT_OPTIONS = {
		id: "sd-roll-dialog",
		tag: "form",
		classes: ["shadowdark", "sd-dialog"],
		window: {
			resizable: false,
		},
		position: {
			width: 390,
		},
		form: {
			closeOnSubmit: false,
		},
	};

	static PARTS = {
		form: {
			template: "systems/shadowdark-ptbr-system/templates/dialog/roll.hbs",
		},
		footer: {
			template: "systems/shadowdark-ptbr-system/templates/dialog/roll-footer.hbs",
		},
	};

	constructor(config, options = {}) {
		super(options);
		this.config = config;
		this.submitted = false;
	}

	/** @override */
	get title() {
		if (this.config.title) return this.config.title;
		const typeLabels = {
			attack: "SHADOWDARK.roll.attack",
			check: "SHADOWDARK.roll.check",
			spell: "SHADOWDARK.roll.spell_cast",
			ability: "SHADOWDARK.roll.special_ability",
		};
		const key = typeLabels[this.config.type];
		if (key) return game.i18n.localize(key);
		return this.config.heading || this.config.type || "";
	}

	/**
	 * Formats the main roll formula for display as `d20 + Des (+2)` when tied to an ability.
	 * @param {object} mainRoll
	 * @returns {string}
	 */
	static formatDisplayFormula(mainRoll) {
		if (!mainRoll) return "";
		const ability = mainRoll.ability;
		if (ability && CONFIG.SHADOWDARK.ABILITY_KEYS.includes(ability)) {
			const shortLabel = game.i18n.localize(`SHADOWDARK.ability_${ability}`);
			const base = mainRoll.base || "d20";
			const mod = Number(mainRoll.abilityModifier ?? 0);
			const signedMod = mod >= 0 ? `+${mod}` : `${mod}`;
			const rawBonus = String(mainRoll.bonus ?? "");

			const leadingNumMatch = rawBonus.match(/^\s*([+-])\s*(\d+)(?!d)\b([\s\S]*)$/i);
			let numericTotal = 0;
			let rest = "";
			if (leadingNumMatch) {
				const sign = leadingNumMatch[1] === "-" ? -1 : 1;
				numericTotal = sign * Number(leadingNumMatch[2]);
				rest = leadingNumMatch[3] ?? "";
			}
			else if (rawBonus.trim() !== "") {
				numericTotal = 0;
				rest = ` ${rawBonus.trim()}`;
			}

			const extra = numericTotal - mod;
			let extraSuffix = "";
			if (extra > 0) extraSuffix = ` + ${extra}`;
			else if (extra < 0) extraSuffix = ` - ${Math.abs(extra)}`;

			return `${base} + ${shortLabel} (${signedMod})${extraSuffix}${rest}`;
		}
		return mainRoll.formula ?? "";
	}

	/**
	 * Converts display tokens like `+ Des (+2)` back into valid Foundry formula terms.
	 * @param {string} formula
	 * @returns {string}
	 */
	static parseDisplayFormula(formula) {
		return String(formula ?? "").replace(
			/([+-])\s*[A-Za-zÀ-ÿ]{2,}\s*\(\s*([+-]?\d+)\s*\)/g,
			(_, op, num) => {
				const n = Number(num);
				const effective = op === "-" ? -n : n;
				return effective >= 0 ? `+ ${effective}` : `- ${Math.abs(effective)}`;
			}
		).trim();
	}

	/** @override */
	async _prepareContext(options) {
		const context = await super._prepareContext(options);

		context.heading = this.config.heading;

		// Dual-mode weapon attack type switcher (melee / ranged)
		if (this.config.attack?.allowTypeSwitch) {
			const currentAttackType = this.config.attack.type ?? "melee";
			context.attackTypeOptions = [
				{
					value: "melee",
					label: game.i18n.localize("SHADOWDARK.weapon.type.melee"),
					checked: currentAttackType === "melee",
				},
				{
					value: "ranged",
					label: game.i18n.localize("SHADOWDARK.weapon.type.ranged"),
					checked: currentAttackType === "ranged",
				},
			];
		}

		// Main Roll
		if (this.config?.mainRoll?.formula) {
			const displayFormula = RollDialogSD.formatDisplayFormula(this.config.mainRoll);
			this._initialMainDisplayFormula = displayFormula;
			context.mainRoll = {
				label: this.config.mainRoll.label,
				key: "mainRoll.formula",
				formula: displayFormula,
			};
		}

		// advantage
		if (this.config?.mainRoll) {
			const currentAdvantage = this.config.mainRoll.advantage ?? 0;
			context.advantageOptions = [
				{
					value: "1",
					label: game.i18n.localize("SHADOWDARK.roll.advantage"),
					checked: currentAdvantage === 1,
				},
				{
					value: "0",
					label: game.i18n.localize("SHADOWDARK.roll.normal"),
					checked: currentAdvantage === 0,
				},
				{
					value: "-1",
					label: game.i18n.localize("SHADOWDARK.roll.disadvantage"),
					checked: currentAdvantage === -1,
				},
			];
		}

		// Damage Roll
		if (this.config?.damageRoll?.formula) {
			context.damageRoll = {
				label: this.config.damageRoll.label,
				key: "damageRoll.formula",
				tooltip: this.config.damageRoll.tooltips,
				formula: this.config.damageRoll.formula,
			};
		}

		// Ammo Calculations
		if (this.config.attack?.ammunitionOptions?.length > 0) {
			context.ammunitionOptions = [];
			for (const uuid of this.config.attack.ammunitionOptions) {
				const item = await fromUuid(uuid);
				if (!item) continue;
				context.ammunitionOptions.push({
					uuid,
					name: item.name,
					quantity: item.system.quantity,
					perSlot: item.system.slots.per_slot,
					isDefault: uuid === this.config.attack.defaultAmmunitionUuid,
				});
			}
		}

		// Prepare situational options
		context.situationalOptions = [];
		if (this.config.situational?.length > 0) {
			for (const uuid of this.config.situational) {
				const effect = await fromUuid(uuid);
				if (!effect) continue;
				// Check if this option is in the selected array
				const isSelected = this.config.selected?.includes(uuid) ?? false;
				// Prefer PT-BR parent item description when effect description is empty or legacy English
				let rawDesc = effect.description ?? "";
				const parentDesc = effect.parent?.system?.description ?? "";
				const isLegacyEnglish = /^(\s*<p>)?\s*If you hit a creature/i.test(rawDesc)
					|| (effect.name === "Backstab" && parentDesc);
				if ((!rawDesc || isLegacyEnglish) && parentDesc) {
					rawDesc = parentDesc;
				}
				context.situationalOptions.push({
					name: effect.parent.name,
					description: shadowdark.utils.removeHTML(rawDesc),
					key: uuid,
					selected: isSelected,
				});
			}
		}

		// roll modes
		context.rollMode = this.config.rollMode;
		context.rollModes = CONFIG.Dice.rollModes;

		await Hooks.call("SD-Roll-Dialog", context);

		return context;
	}

	/** @override */
	_onRender(context, options) {
		super._onRender(context, options);

		if (!this._formListenersBound) {
			this._formListenersBound = true;
			// Add submit listener to the form for the roll button
			this.element.addEventListener("submit", this._onSubmit.bind(this));

			// Prevent form submission on Enter key press
			this.element.addEventListener("keydown", event => {
				if (event.key === "Enter") {
					event.preventDefault();
				}
			});
		}

		// Add change listeners to situational effect checkboxes
		const checkboxes = this.element.querySelectorAll('input[type="checkbox"][name="selected"]');
		checkboxes.forEach(checkbox => {
			checkbox.addEventListener("change", this._onCheckboxChange.bind(this));
		});

		// Add change listeners to attack type radio buttons (dual-mode weapons)
		const attackTypeRadios = this.element.querySelectorAll('input[type="radio"][name="attackType"]');
		attackTypeRadios.forEach(radio => {
			radio.addEventListener("change", this._onAttackTypeChange.bind(this));
		});
	}

	/**
	 * Handle attack type switch (melee vs ranged) for dual-mode weapons
	 */
	async _onAttackTypeChange(event) {
		const formData = new FormDataExtended(this.element).object;
		const selectedArray = formData.selected
			? (Array.isArray(formData.selected) ? formData.selected : [formData.selected])
			: [];

		this.config.selected = selectedArray;
		this.config.attack.type = event.currentTarget.value;
		this.config.situational = [];
		if (this.config.damageRoll) delete this.config.damageRoll.criticalMultiplier;

		const actor = await fromUuid(this.config.actorUuid);
		await actor?.system.rollConfigGenerators[this.config.type]?.(this.config);
		await this.render(true);
	}

	/**
	 * Handle situational checkbox changes
	 */
	async _onCheckboxChange() {
		// Get current selected values
		const formData = new FormDataExtended(this.element).object;
		const selectedArray = formData.selected
			? (Array.isArray(formData.selected) ? formData.selected : [formData.selected])
			: [];

		this.config.selected = selectedArray;

		const actor = await fromUuid(this.config.actorUuid);
		await actor?.system.rollConfigGenerators[this.config.type]?.(this.config);
		await this.render(true);
	}

	/**
	 * Handle form submission - only for the roll button
	 * @param {Event} event - The submit event
	 */
	_onSubmit(event) {
		event.preventDefault();

		// Get form data - this.element is the form since tag is "form"
		const formData = new FormDataExtended(this.element).object;

		// Update config.mainRoll.formula if present and changed by user
		if (formData["mainRoll.formula"] !== undefined && this.config?.mainRoll) {
			const submittedDisplay = String(formData["mainRoll.formula"]).trim();
			const initialDisplay = String(this._initialMainDisplayFormula ?? this.config.mainRoll.formula).trim();
			if (submittedDisplay !== initialDisplay) {
				const parsedFormula = RollDialogSD.parseDisplayFormula(submittedDisplay);
				this.config.mainRoll.modified = true;
				const fr = `${game.i18n.format("SHADOWDARK.roll.tooltip.formula_replaced",
					{ formula: this.config.mainRoll.formula })}, `;
				this.config.mainRoll.tooltips = fr.concat(this.config.mainRoll.tooltips ?? "");
				this.config.mainRoll.formula = parsedFormula;
				formData["mainRoll.formula"] = parsedFormula;
			}
			else {
				formData["mainRoll.formula"] = this.config.mainRoll.formula;
			}
		}

		// Update config.damageRoll.formula if present
		if (formData["damageRoll.formula"] !== undefined && this.config?.damageRoll) {
			if (formData["damageRoll.formula"] !== this.config.damageRoll.formula) {
				this.config.damageRoll.modified = true;
				const fr = `${game.i18n.format("SHADOWDARK.roll.tooltip.formula_replaced",
					{ formula: this.config.damageRoll.formula })}, `;
				this.config.damageRoll.tooltips = fr.concat(this.config.damageRoll.tooltips);
			}
			this.config.damageRoll.formula = formData["damageRoll.formula"];
		}

		// Convert advantage string to number and update config
		if (formData.advantage !== undefined) {
			const advantageValue = parseInt(formData.advantage);
			formData["mainRoll.advantage"] = advantageValue;
			delete formData.advantage;

			// Update config.mainRoll.advantage
			if (this.config?.mainRoll) {
				this.config.mainRoll.advantage = advantageValue;
			}
		}

		if (formData.attackType !== undefined && this.config.attack) {
			this.config.attack.type = formData.attackType;
		}

		if (formData.ammunitionId !== undefined) {
			this.config.attack.selectedAmmunition = formData.ammunitionId;
		}

		if (formData.rollMode !== undefined) {
			this.config.rollMode = formData.rollMode;
		}

		this.result = formData;
		this.submitted = true;

		this.close();
	}
}
