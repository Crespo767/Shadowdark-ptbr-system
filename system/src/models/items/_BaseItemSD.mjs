const fields = foundry.data.fields;

const PROPERTY_ALIASES = {
	"shield": "escudo",
	"two-handed": "duas-maos",
	"finesse": "acuidade",
	"thrown": "arremesso",
	"versatile": "versatil",
	"loading": "recarregavel",
	"returning": "retorna",
	"breakable": "quebravel",
	"sundering": "ruptura",
	"occupies-one-hand": "ocupa-uma-mao",
	"no-swim": "nao-nada",
	"disadvantage-stealth": "desvantagem-em-furtividade",
	"disadvantage-swim": "desvantagem-em-nado",
	"blowgun": "zarabatana",
	"bolas": "boleadeira",
	"lash": "alca",
	"shuriken": "shuriken",
};

const PROPERTY_ALIASES_REV = Object.fromEntries(
	Object.entries(PROPERTY_ALIASES).map(([en, pt]) => [pt, en])
);

export class BaseItemSD extends foundry.abstract.TypeDataModel {
	static defineSchema() {
		return {
			description: new fields.HTMLField(),
			source: new fields.SchemaField({
				title: new fields.StringField({initial: ""}),
			}),
			properties: new fields.ArrayField(new fields.DocumentUUIDField()),
		};
	}

	get isPhysical() {
		return false;
	}

	get propertyNames() {
		const propertyItems = [];
		for (const uuid of this.properties ?? []) {
			const item = fromUuidSync(uuid);
			if (item) propertyItems.push(item);
		}
		return propertyItems.map(p => {
			const orig = p.flags?.["shadowdark-ptbr-system"]?.originalName;
			return (orig || p.name).slugify();
		});
	}

	get propertyDisplayNames() {
		const propertyItems = [];
		for (const uuid of this.properties ?? []) {
			const item = fromUuidSync(uuid);
			if (item) propertyItems.push(item);
		}
		return propertyItems.map(p => p.name);
	}

	hasProperty(property) {
		const propertyItems = [];
		for (const uuid of this.properties ?? []) {
			const item = fromUuidSync(uuid);
			if (item) propertyItems.push(item);
		}
		const targetSlug = (property || "").slugify();
		const targetCandidates = new Set([
			targetSlug,
			PROPERTY_ALIASES[targetSlug],
			PROPERTY_ALIASES_REV[targetSlug],
		].filter(Boolean));

		const propertyItem = propertyItems.find(p => {
			const nameSlug = (p.name || "").slugify();
			const origSlug = (p.flags?.["shadowdark-ptbr-system"]?.originalName || "").slugify();
			return targetCandidates.has(nameSlug) || (origSlug && targetCandidates.has(origSlug));
		});
		return propertyItem ? true : false;
	}

	async render(data={}, template=null) {
		template ??= "systems/shadowdark-ptbr-system/templates/chat/item-card.hbs";
		data.subtext ??= this.subtext;
		data.item ??= this.parent;
		data.description = await foundry.applications.ux.TextEditor.implementation.enrichHTML(
			data.description ?? this.description, {async: true}
		);

		return await foundry.applications.handlebars.renderTemplate(template, data);
	}

}
