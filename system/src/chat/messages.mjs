export async function welcomeMessage() {
	if (!game.user.getFlag("shadowdark-ptbr-system", "welcomeMessageShown")) {
		const template = "systems/shadowdark-ptbr-system/templates/chat/welcome-message.hbs";
		const chatCardData = {
			title: game.i18n.localize("SHADOWDARK.chat.welcome_message.title"),
			version: game.system?.version ?? "",
		};

		const content = await foundry.applications.handlebars.renderTemplate(
			template,
			chatCardData);

		const card = {
			content,
			user: game.user.id,
			whisper: [game.user.id],
			flags: { core: { canPopout: true } },
			speaker: { alias: "Shadowdark PT-BR" },
		};
		await ChatMessage.create(card);

		game.user.setFlag("shadowdark-ptbr-system", "welcomeMessageShown", true);
	}
}
