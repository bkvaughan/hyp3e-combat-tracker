import OBR from "@owlbear-rodeo/sdk";
import {
  answerStatusRequests,
  listenForPlayerDeclarations,
  registerContextMenu,
  watchActiveCombatant,
  watchTurnMarker,
} from "./obr";

// The background page stays loaded for the whole session, unlike the popover,
// so anything that must keep working while the tracker is closed lives here.
OBR.onReady(() => {
  answerStatusRequests();
  registerContextMenu();
  listenForPlayerDeclarations();
  watchTurnMarker();
  watchActiveCombatant();
});
