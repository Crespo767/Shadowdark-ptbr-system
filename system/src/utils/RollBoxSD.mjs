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

/**
 * Renders the D&D 5e-inspired stacked roll box (formula bar on top, large centered total below).
 * Optional status classes: "success" | "failure", plus double border on critical/fumble,
 * and an expandable right chevron button when tied to a bottom table drawer.
 */
export function renderDndRollBox({
	formula = "",
	total = "",
	state = "",
	critical = false,
	clickable = false,
	multi = false,
	tooltip = "",
} = {}) {
	const classes = ["sd-dnd-total-box"];
	if (state === "success") classes.push("is-success");
	else if (state === "failure") classes.push("is-failure");
	if (critical) classes.push("is-critical");
	if (clickable) classes.push("is-clickable");

	const clsAttr = classes.join(" ");
	const totalCls = multi ? "sd-dnd-total is-multi" : "sd-dnd-total";
	const totalText = escapeHtml(total);
	const formulaHtml = formula
		? `<div class="sd-dnd-formula">${escapeHtml(formula)}</div>`
		: "";

	if (clickable) {
		const titleAttr = tooltip ? ` title="${escapeHtml(tooltip)}"` : "";
		return `
<div class="sd-dnd-roll">
	${formulaHtml}
	<button type="button" class="${clsAttr}" data-action="toggle-gen-drawer" aria-expanded="false"${titleAttr}>
		<span class="${totalCls}">${totalText}</span>
		<span class="sd-dnd-chevron" aria-hidden="true">›</span>
	</button>
</div>`;
	}

	return `
<div class="sd-dnd-roll">
	${formulaHtml}
	<div class="${clsAttr}">
		<span class="${totalCls}">${totalText}</span>
	</div>
</div>`;
}
