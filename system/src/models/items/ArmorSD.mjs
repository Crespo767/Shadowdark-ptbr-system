import { PhysicalItemSD } from "./_PhysicalItemSD.mjs";

const fields = foundry.data.fields;

export default class ArmorSD extends PhysicalItemSD {
	static defineSchema() {
		const schema = {
			ac: new fields.SchemaField({
				attribute: new fields.StringField({
					initial: "dex",
					blank: true,
					choices: Object.keys(CONFIG.SHADOWDARK.ARMOR_BONUS_ATTRIBUTES),
				}),
				base: new fields.NumberField({ integer: true, initial: 0}),
				modifier: new fields.NumberField({ integer: true, initial: 0}),
			}),
			baseArmor: new fields.StringField(),
		};

		return Object.assign(super.defineSchema(), schema);
	}

	get canBeEquipped() {
		return true;
	}

	get isArmor() {
		return true;
	}

	get isAShield() {
		return this.hasProperty("shield");
	}

	get acSummary() {
		const base = Number(this.ac.base) || 0;
		const mod = Number(this.ac.modifier) || 0;
		const attrKey = this.ac.attribute
			? (CONFIG.SHADOWDARK.ARMOR_BONUS_ATTRIBUTES[this.ac.attribute] ?? `SHADOWDARK.ability_${this.ac.attribute}`)
			: "";
		const attr = attrKey ? game.i18n.localize(attrKey) : "";

		let acPart = "";
		if (base && mod) acPart = `CA ${base + mod}`;
		else if (base) acPart = `CA ${base}`;
		else if (mod) acPart = `${mod.signedString()} CA`;

		if (acPart && attr) return `${acPart} + ${attr}`;
		return acPart || attr;
	}

	get propertiesSummary() {
		return this.propertyDisplayNames.filter(Boolean).join(", ");
	}

	get subtext() {
		const base = this.ac.base;
		const mod = this.ac.modifier ? Number(this.ac.modifier).signedString() : "";
		const ac = base || mod ? `CA ${base || ""}${mod}` : "";
		const attrKey = this.ac.attribute
			? (CONFIG.SHADOWDARK.ARMOR_BONUS_ATTRIBUTES[this.ac.attribute] ?? `SHADOWDARK.ability_${this.ac.attribute}`)
			: "";
		const attr = attrKey ? game.i18n.localize(attrKey) : "";
		const properties = this.propertyDisplayNames.filter(Boolean).join(", ");
		return [ac, attr, properties].filter(Boolean).join(" • ");
	}

}
