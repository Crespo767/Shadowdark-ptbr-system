export default class RollSD extends foundry.dice.Roll {

	static CHAT_TEMPLATE = "systems/shadowdark-ptbr-system/templates/dice/roll.hbs";

	static TOOLTIP_TEMPLATE = "systems/shadowdark-ptbr-system/templates/dice/tooltip.hbs";

	get criticalFailure() {
		if (this._evaluated && this.dice.length > 0 && this.options?.canCritical) {
			const baseDie = this.dice[0];
			const target = this.options?.criticalFailureAt ?? 1;
			return target ? baseDie.total <= target : false;
		}
		else {
			return null;
		}
	}

	get criticalSuccess() {
		if (this._evaluated && this.dice.length > 0 && this.options?.canCritical) {
			const baseDie = this.dice[0];
			const target = this.options?.criticalSuccessAt ?? baseDie.faces;
			return target ? baseDie.total >= target : false;
		}
		else {
			return null;
		}
	}

	get success() {
		if (!this._evaluated || !this.options?.dc) return null;
		if (this.criticalSuccess) return true;
		if (this.criticalFailure) return false;
		return this.total >= this.options?.dc;
	}

	_simplifyEvaluatedFormula(rawFormula) {
		const formula = String(rawFormula ?? "");
		if (!this._evaluated || !Array.isArray(this.terms) || !this.terms.length) return formula;
		if (!/\([^)]+\)\s*d/i.test(formula) && !/\b(?:floor|ceil|round|max|min)\s*\(/i.test(formula)) {
			return formula;
		}
		return this.terms.map(term => {
			if (term?.faces != null && typeof term.number === "number") {
				const mods = Array.isArray(term.modifiers) ? term.modifiers.join("") : "";
				return `${term.number}d${term.faces}${mods}`;
			}
			if (term?.operator) return ` ${term.operator} `;
			if (term?.isDeterministic && term.total !== undefined) return String(term.total);
			return String(term?.formula ?? term?.expression ?? "");
		}).join("").replace(/\s+/g, " ").trim();
	}

	async _prepareChatRenderContext({flavor, isPrivate=false, ...options}={}) {
		const context = await super._prepareChatRenderContext(
			{flavor, isPrivate, ...options}
		);

		context.options = this.options;
		context.damage = this.options.type === "damage";
		context.formula = this._simplifyEvaluatedFormula(context.formula);
		context.dcLabel = (this.options?.showDc && this.options?.dc)
			? `CD ${this.options.dc}`
			: "";

		// context for success or failure
		if (this.criticalSuccess) {
			context.success = "critical-success";
			context.successLabel = game.i18n.localize("SHADOWDARK.roll.label.critical_success");
		}
		else if (this.criticalFailure) {
			context.success = "critical-failure";
			context.successLabel = game.i18n.localize("SHADOWDARK.roll.label.critical_failure");
		}
		else if (this.success) {
			context.success = "success";
			context.successLabel = game.i18n.localize("SHADOWDARK.roll.label.success");
		}
		else if (this.success === false) {
			context.success = "failure";
			context.successLabel = game.i18n.localize("SHADOWDARK.roll.label.failure");
		}
		else {
			context.success = "";
			context.successLabel = ""; // No DC
		}

		return context;
	}

	async getTooltip() {
		const parts = this.dice.map(d => d.getTooltipData());
		return foundry.applications.handlebars.renderTemplate(
			this.constructor.TOOLTIP_TEMPLATE,
			{parts, rollTooltips: this.options?.tooltips});
	}

}
