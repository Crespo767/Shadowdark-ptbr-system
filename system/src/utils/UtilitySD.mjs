const SLUG_PAIRS = [
	["arrows", "flechas"],
	["crossbow-bolts", "virotes-de-besta"],
	["spear-(obsidian)", "lanca-(obsidiana)"],
	["spear", "lanca"],
	["bastard-sword", "espada-bastarda"],
	["longsword", "espada-longa"],
	["shortsword", "espada-curta"],
	["greatsword", "espada-grande"],
	["greataxe", "machado-grande"],
	["handaxe", "machadinha"],
	["dagger", "adaga"],
	["club", "clava"],
	["staff", "cajado"],
	["stave", "bastao"],
	["mace", "maca"],
	["morningstar", "maca-estrela"],
	["warhammer", "martelo-de-guerra"],
	["javelin", "azagaia"],
	["pike", "pique"],
	["scimitar", "cimitarra"],
	["sling", "funda"],
	["shortbow", "arco-curto"],
	["longbow", "arco-longo"],
	["crossbow", "besta"],
	["whip", "chicote"],
	["razor-chain", "chicote-de-laminas"],
	["blowgun", "zarabatana"],
	["bolas", "boleadeira"],
	["boomerang", "bumerangue"],
	["shuriken", "shuriken"],
	["spear-thrower", "propulsor"],
	["leather-armor", "armadura-de-couro"],
	["chainmail", "cota-de-malha"],
	["plate-mail", "armadura-de-placas"],
	["shield", "escudo"],
	["round-shield", "escudo-redondo"],
	["magic-missile", "missil-magico"],
];

const SLUG_ALIAS_MAP = new Map();
for (const [en, pt] of SLUG_PAIRS) {
	if (!SLUG_ALIAS_MAP.has(en)) SLUG_ALIAS_MAP.set(en, new Set([en]));
	if (!SLUG_ALIAS_MAP.has(pt)) SLUG_ALIAS_MAP.set(pt, new Set([pt]));
	SLUG_ALIAS_MAP.get(en).add(pt);
	SLUG_ALIAS_MAP.get(pt).add(en);
}

export default class UtilitySD {

	static getSlugAliases(slug) {
		const norm = (slug || "").slugify();
		if (!norm) return [];
		const out = new Set([norm]);
		const direct = SLUG_ALIAS_MAP.get(norm);
		if (direct) {
			for (const alias of direct) out.add(alias);
		}
		return Array.from(out);
	}

	// Checks that the current user has permissions to create Actors
	//
	static canCreateCharacter() {
		return game.permissions.ACTOR_CREATE.includes(game.user.role);
	}


	static combineCollection(map1, map2) {
		map2.forEach(value => {
			if (map1.has(value._id)) {
				shadowdark.warn(`Map already contains an item with key ${key}`);
			}
			else {
				map1.set(value._id, value);
			}
		});

		return map1;
	}


	/** Create a roll Macro from an Item dropped on the hotbar.
	 *  Get an existing item macro if one exists, otherwise create a new one.
	 *
	 * @param {object} data - The dropped data
	 * @param {number} slot - The hotbar slot to use
	 * @returns {Promise} - Promise of assigned macro or a notification
	 */
	static async createHotbarMacro(data, slot) {
		const itemData = await Item.implementation.fromDropData(data);

		if (!itemData) {
			return ui.notifications.warn(
				game.i18n.localize("SHADOWDARK.macro.warn.create_item_requires_ownership")
			);
		}

		let command = `await Hotbar.toggleDocumentSheet("${itemData.uuid}");`;
		let flags = {};
		let name = itemData.name;

		if (itemData.system.isRollable) {
			command = `shadowdark.macro.rollItemMacro("${itemData.name}")`;
			flags = {"shadowdark-ptbr-system": {itemMacro: true}};
			name = `${game.i18n.localize("SHADOWDARK.macro.roll")} ${name}`;
		}
		else {
			name = `${game.i18n.localize("SHADOWDARK.macro.display")} ${name}`;
		}

		const macroData = {
			command,
			flags,
			img: itemData.img,
			name,
			scope: "actor",
			type: CONST.MACRO_TYPES.SCRIPT,
		};

		// Assign the macro to the hotbar
		const macro =
			game.macros.find(m => m.name === macroData.name
				&& m.command === macroData.command
				&& m.author.isSelf
			) || (await Macro.create(macroData));

		game.user.assignHotbarMacro(macro, slot);
	}


	static async createItemFromSpell(type, spellobj) {
		const spell = spellobj.toObject();
		const name = (type !== "Spell")
			? game.i18n.format(
				`SHADOWDARK.item.name_from_spell.${type}`,
				{ spellName: spell.name }
			)
			: spell.name;

		if (type === "Spell") {
			return { type, name, img: spell.img, system: spell.system };
		}

		if (type === "Wand") {
			return {
				type,
				name,
				system: { spells: [{uuid: spellobj.uuid, lost: false}] },
			};
		}

		return {
			type,
			name,
			system: { spellUuid: spellobj.uuid },
		};
	}


	static diceSound(playToAllUsers=false) {
		const sounds = [CONFIG.sounds.dice];
		const src = sounds[0];
		foundry.audio.AudioHelper.play({src, volume: 1}, playToAllUsers);
	}


	static foundryMinVersion(version) {
		const majorVersion = parseInt(game.version.split(".")[0]);
		return majorVersion >= version;
	}


	// Work out the current Actor.
	// If the user is the GM then use the current token they have selected.
	//
	static async getCurrentActor() {
		let actor = null;

		if (game.user.isGM) {
			const controlledTokenCount = canvas.tokens.controlled.length;
			if (controlledTokenCount > 0) {
				if (controlledTokenCount !== 1) {
					return ui.notifications.warn(
						game.i18n.localize("SHADOWDARK.error.too_many_tokens_selected")
					);
				}
				else {
					actor = canvas.tokens.controlled[0].actor;
				}
			}
		}
		else {
			actor = game.user.character;
		}

		return actor;
	}


	/**
	 * Creates de-duplicated lists of Selected and Unselected Items.
	 *
	 * @param {allItems} Array A list of all available items
	 * @param {items} Array A list of currently selected items
	 *
	 * @returns {Promise} Promise which represents an array containing both the
	 * selected and unselected skill arrays
	 */
	static async getDedupedSelectedItems(allItems, items) {
		const unselectedItems = [];
		const selectedItems = [];

		allItems.forEach(item => {
			if (!items.includes(item.uuid)) {
				unselectedItems.push(item);
			}
		});

		for (const itemUuid of items) {
			selectedItems.push(await this.getFromUuid(itemUuid));
		}

		selectedItems.sort((a, b) => a.name.localeCompare(b.name));

		return [selectedItems, unselectedItems];
	}


	static async getFromUuid(uuid) {
		try {
			const itemObj = await fromUuid(uuid);
			if (itemObj) return itemObj;
		}
		catch(error) {

		}
		return {name: "[Invalid ID]", uuid: uuid};
	}


	static getFromUuidSync(uuid) {
		try {
			const itemObj = fromUuidSync(uuid);
			if (itemObj) return itemObj;
		}
		catch(error) {

		}
		return {name: "[Invalid ID]", uuid: uuid};
	}


	static async getItemsFromRollResults(results) {
		const items = [];

		for (const result of results) {
			const uuid = result.documentUuid ?? undefined;
			if (uuid) items.push(await fromUuid(uuid));
		}

		return items;
	}


	static getNextDieInList(die, allDice) {
		if (die === false) return die;

		for (let i = 0; i < allDice.length; i++) {
			if (allDice[i] === die && allDice.length > i + 1) {
				return allDice[i + 1];
			}
		}

		return die;
	}


	static async getSlugifiedItemList(items) {
		const itemList = {};
		const sorted = Array.from(items).sort((a, b) => a.name.length - b.name.length);
		for (const i of sorted) {
			const origSlug = (i.flags?.["shadowdark-ptbr-system"]?.originalName || "").slugify();
			const nameSlug = i.name.slugify();
			const key = origSlug && !(origSlug in itemList) ? origSlug : nameSlug;
			if (!(key in itemList)) {
				itemList[key] = i.name;
			}
			else if (!(nameSlug in itemList)) {
				itemList[nameSlug] = i.name;
			}
		}
		return itemList;
	}


	static isPrimaryGM() {
		if (!game.user.isGM) return false;

		// if primaryGM flag is true, return
		if (game.user.getFlag("shadowdark-ptbr-system", "primaryGM")) {
			return true;
		}
		else {
			// locate the primary GM
			const primaryGMs = game.users.filter(x =>
				x.active === true && x.flags["shadowdark-ptbr-system"].primaryGM === true
			);
			if (primaryGMs.length === 0) {
				// if no primary GM, set current user as primary GM
				game.user.setFlag("shadowdark-ptbr-system", "primaryGM", true);
				shadowdark.log("Promoted to Primary GM");
				return true;
			}
			else {
				return false;
			}
		}
	}


	static async loadLegacyArtMappings() {
		// search modules for legacy art mappings and convert to new format
		for (const module of game.modules) {
			if (!module.active) continue;
			const flags = module.flags?.[module.id];
			if (flags?.["shadowdark-art"]) {
				module.flags.compendiumArtMappings = {
					shadowdark: {
						mapping: flags["shadowdark-art"],
					},
				};
			}
		}
	}

	static removeHTML(text) {
		const el = document.createElement("div");
		el.innerHTML = text;
		return el.textContent;
	}

	/**
	 * Resolves an array of spellcasting class name to their compendium objects.
	 * @param {string[]} spellClasses - Array of class name (e.g. ["wizard", "priest"])
	 * @returns {Promise<Array<{name: string, label: string, uuid: string}>>}
	 */
	static async resolveSpellClasses(spellClasses) {
		const castingClasses = await shadowdark.compendiums.spellcastingClasses();
		return spellClasses.reduce((acc, className) => {
			const target = (className || "").slugify();
			const found = castingClasses.find(c =>
				c.name.slugify() === target
				|| c.flags?.["shadowdark-ptbr-system"]?.originalName?.slugify() === target
			);
			if (found) acc.push({ name: className, label: found.name, uuid: found.uuid });
			return acc;
		}, []);
	}

	// If this is a new release, show the release notes to the GM the first time
	// they login
	static async showNewReleaseNotes() {
		if (game.user.isGM) {
			const savedVersion = game.settings.get("shadowdark-ptbr-system", "systemVersion");
			const systemVersion = game.system.version;

			if (systemVersion !== savedVersion) {
				Hotbar.toggleDocumentSheet(
					CONFIG.SHADOWDARK.JOURNAL_UUIDS.RELEASE_NOTES
				);

				game.settings.set(
					"shadowdark-ptbr-system", "systemVersion",
					systemVersion
				);
			}
		}
	}


	static async sleep(millisecs=1000) {
		return new Promise((resolve, reject) => {
  			setTimeout(resolve, millisecs);
		});
	}


	static async clearClassTalents(actorUuid) {
		const actor = await fromUuid(actorUuid);
		if (!actor) return;

		const currentClass = await fromUuid(actor.system.class);
		if (!currentClass || currentClass.system.talents.length === 0) return;

		// match talents based on name
		const talentNames = [];
		for (const uuid of currentClass.system.talents) {
			const talent = await fromUuid(uuid);
			if (talent) talentNames.push(talent.name);
		}

		const toDelete = actor.items
			.filter(item => item.system.isTalent
				&& item.system.talentClass === "class"
				&& talentNames.includes(item.name))
			.map(item => item.id);

		if (toDelete.length > 0) {
			await actor.deleteEmbeddedDocuments("Item", toDelete);
		}
	}


	static async toggleItemDetails(target) {
		const listObj = $(target).parent();

		// if details are already shown, close details
		if (listObj.hasClass("expanded")) {
			const detailsDiv = listObj.find(".item-details");
			detailsDiv.slideUp(200, () => detailsDiv.remove());
		}
		else {

			const itemId = listObj.data("uuid");
			const item = await fromUuid(itemId);

			let details = "";
			if (item) {
				const spell = target.closest("[data-spell-id]");
				const templatePath = "systems/shadowdark-ptbr-system/templates/_partials/item-description.hbs";
				details = await item.system.render({
					spellUuid: spell?.dataset?.spellId,
				}, templatePath);
			}

			const detailsDiv = document.createElement("div");
			detailsDiv.setAttribute("style", "display: none");
			detailsDiv.classList.add("item-details");
			detailsDiv.insertAdjacentHTML("afterbegin", details);
			listObj.append(detailsDiv);
			$(detailsDiv).slideDown(200);
		}

		listObj.toggleClass("expanded");
	}

}
