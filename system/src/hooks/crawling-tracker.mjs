// Scene control button for the GM Crawling Tracker (Item 6)

export const CrawlingTrackerHooks = {
	attach: () => {
		Hooks.on("getSceneControlButtons", controls => {
			if (!globalThis.game?.user?.isGM) return;

			if (Array.isArray(controls)) {
				// Foundry v12 array shape (use onClick only)
				const tokenControl = controls.find(c => c?.name === "token");
				if (!tokenControl?.tools) return;
				if (tokenControl.tools.some(t => t?.name === "crawlingTracker")) return;
				tokenControl.tools.push({
					name: "crawlingTracker",
					title: "SHADOWDARK.app.crawling_tracker.title",
					icon: "fa-solid fa-dungeon",
					button: true,
					visible: true,
					onClick: () => globalThis.game?.shadowdark?.crawlingTracker?.toggleInterface(),
				});
			}
			else if (controls?.tokens?.tools) {
				// Foundry v13+ record shape (use onChange only)
				controls.tokens.tools.crawlingTracker = {
					name: "crawlingTracker",
					title: "SHADOWDARK.app.crawling_tracker.title",
					icon: "fa-solid fa-dungeon",
					order: 99,
					button: true,
					visible: true,
					onChange: () => globalThis.game?.shadowdark?.crawlingTracker?.toggleInterface(),
				};
			}
		});
	},
};
