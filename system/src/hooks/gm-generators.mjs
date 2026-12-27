// Scene control button for GM one-click generators (Item 10)

export const GmGeneratorsHooks = {
	attach: () => {
		Hooks.on("getSceneControlButtons", controls => {
			if (!globalThis.game?.user?.isGM) return;

			if (Array.isArray(controls)) {
				// Foundry v12 array shape (use onClick only)
				const tokenControl = controls.find(c => c?.name === "token");
				if (!tokenControl?.tools) return;
				if (tokenControl.tools.some(t => t?.name === "gmGenerators")) return;
				tokenControl.tools.push({
					name: "gmGenerators",
					title: "SHADOWDARK.app.gm_generators.title",
					icon: "fa-solid fa-wand-magic-sparkles",
					button: true,
					visible: true,
					onClick: () => globalThis.game?.shadowdark?.gmGenerators?.toggleInterface(),
				});
			}
			else if (controls?.tokens?.tools) {
				// Foundry v13+ record shape (use onChange only)
				controls.tokens.tools.gmGenerators = {
					name: "gmGenerators",
					title: "SHADOWDARK.app.gm_generators.title",
					icon: "fa-solid fa-wand-magic-sparkles",
					order: 101,
					button: true,
					visible: true,
					onChange: () => globalThis.game?.shadowdark?.gmGenerators?.toggleInterface(),
				};
			}
		});
	},
};
