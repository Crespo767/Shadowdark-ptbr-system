// Scene control button for GM batch XP awarding (Item 9)

export const AwardXpHooks = {
	attach: () => {
		Hooks.on("getSceneControlButtons", controls => {
			if (!globalThis.game?.user?.isGM) return;

			if (Array.isArray(controls)) {
				// Foundry v12 array shape (use onClick only)
				const tokenControl = controls.find(c => c?.name === "token");
				if (!tokenControl?.tools) return;
				if (tokenControl.tools.some(t => t?.name === "awardXp")) return;
				tokenControl.tools.push({
					name: "awardXp",
					title: "SHADOWDARK.dialog.award_xp.title",
					icon: "fa-solid fa-star",
					button: true,
					visible: true,
					onClick: () => globalThis.game?.shadowdark?.awardXp?.(),
				});
			}
			else if (controls?.tokens?.tools) {
				// Foundry v13+ record shape (use onChange only)
				controls.tokens.tools.awardXp = {
					name: "awardXp",
					title: "SHADOWDARK.dialog.award_xp.title",
					icon: "fa-solid fa-star",
					order: 100,
					button: true,
					visible: true,
					onChange: () => globalThis.game?.shadowdark?.awardXp?.(),
				};
			}
		});
	},
};
