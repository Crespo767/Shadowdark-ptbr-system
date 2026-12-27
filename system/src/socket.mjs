import DeathTimerSD from "./system/DeathTimerSD.mjs";
import FocusTrackerSD from "./system/FocusTrackerSD.mjs";
import PassLuckDialogSD from "./apps/PassLuckDialogSD.mjs";

export default function listenOnSocket() {

	game.socket.on("system.shadowdark-ptbr-system", event => {
		if (event.type === "createCharacter") {
			// only the GM should handle this event
			if (!game.user.isGM) return;

			shadowdark.apps.CharacterGeneratorSD.createActorFromData(
				event.payload.characterData,
				event.payload.characterItems,
				event.payload.userId,
				event.payload.level0
			);
		}

		if (event.type === "dropLightSourceOnScene" && game.user.isGM) {
			game.shadowdark.lightSourceTracker.dropLightSourceOnScene(
				event.data.item,
				event.data.itemOwner,
				event.data.actorData,
				event.data.dropData,
				event.data.speaker
			);
		}

		if (event.type === "openNewCharacter") {
			if (event.payload.userId === game.userId) {
				const actor = game.actors.get(event.payload.actorId);
				actor.sheet.render(true);

				return ui.notifications.info(
					game.i18n.localize("SHADOWDARK.apps.character-generator.success"),
					{permanent: false}
				);
			}
		}

		if (event.type === "pickupLightSourceFromScene" && game.user.isGM) {
			game.shadowdark.lightSourceTracker.pickupLightSourceFromScene(
				event.data.character,
				event.data.lightActor,
				event.data.speaker
			);
		}

		if (event.type === "toggleLightSource" && game.user.isGM) {
			game.shadowdark.lightSourceTracker.toggleLightSource(
				event.data.actor,
				event.data.item
			);
		}

		if (event.type === "deathTimerStabilize") {
			const activeGM = game.users?.activeGM;
			const shouldHandle = activeGM ? activeGM.id === game.user.id : game.user.isGM;
			if (!shouldHandle) return;
			DeathTimerSD.handleStabilizeSocket(event.payload);
		}

		if (event.type === "passLuckToken") {
			const activeGM = game.users?.activeGM;
			const shouldHandle = activeGM ? activeGM.id === game.user.id : game.user.isGM;
			if (!shouldHandle) return;
			PassLuckDialogSD.handlePassLuckSocket(event.payload);
		}

		if (event.type === "resolveFocusPrompt") {
			const activeGM = game.users?.activeGM;
			const shouldHandle = activeGM ? activeGM.id === game.user.id : game.user.isGM;
			if (!shouldHandle) return;
			FocusTrackerSD.handleResolvePromptSocket(event.data ?? event.payload);
		}
	});
}
