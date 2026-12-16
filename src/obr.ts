import OBR, { isImage, Item, Metadata } from "@owlbear-rodeo/sdk";
import { useEffect, useState } from "react";
import { ACTIONS, ActionKey, Combatant, Initiative, Side } from "./order";

const ID = "com.hyp3e-combat-tracker";
/** Per-token metadata: which side it is on and its declared action. */
const COMBATANT_KEY = `${ID}/combatant`;
/** Scene metadata: round number, initiative rolls and whose turn it is. */
const STATE_KEY = `${ID}/state`;

/** Absolute URL of a file in public/, wherever the extension is hosted. */
function assetUrl(file: string): string {
  return new URL(import.meta.env.BASE_URL + file, window.location.origin).href;
}

export const SIDE_NAMES: Record<Side, string> = { A: "Party", B: "Foes" };

export interface CombatState {
  round: number;
  init: Initiative;
  activeId: string | null;
}

const EMPTY_STATE: CombatState = {
  round: 1,
  init: { A: null, B: null },
  activeId: null,
};

interface CombatantData {
  side: Side;
  action: ActionKey | null;
}

function readCombatantData(item: Item): CombatantData | null {
  const data = item.metadata[COMBATANT_KEY] as Partial<CombatantData> | undefined;
  if (!data || (data.side !== "A" && data.side !== "B")) return null;
  const action = ACTIONS.includes(data.action as ActionKey) ? data.action! : null;
  return { side: data.side, action };
}

function toCombatant(item: Item): Combatant | null {
  const data = readCombatantData(item);
  if (!data) return null;
  const label = isImage(item) ? item.text.plainText.trim() : "";
  return {
    id: item.id,
    name: (label || item.name).replace(/\s+/g, " "),
    imageUrl: isImage(item) ? item.image.url : undefined,
    visible: item.visible,
    ...data,
  };
}

function readState(metadata: Metadata): CombatState {
  const raw = metadata[STATE_KEY] as Partial<CombatState> | undefined;
  if (!raw) return EMPTY_STATE;
  const die = (n: unknown) => (typeof n === "number" ? n : null);
  return {
    round: typeof raw.round === "number" ? raw.round : 1,
    init: { A: die(raw.init?.A), B: die(raw.init?.B) },
    activeId: typeof raw.activeId === "string" ? raw.activeId : null,
  };
}

export function writeState(state: CombatState) {
  return OBR.scene.setMetadata({ [STATE_KEY]: state });
}

export function setSide(ids: string[], side: Side) {
  return OBR.scene.items.updateItems(ids, (items) => {
    for (const item of items) {
      const existing = readCombatantData(item);
      item.metadata[COMBATANT_KEY] = { side, action: existing?.action ?? null };
    }
  });
}

export function setAction(ids: string[], action: ActionKey | null) {
  return OBR.scene.items.updateItems(ids, (items) => {
    for (const item of items) {
      const existing = readCombatantData(item);
      if (existing) item.metadata[COMBATANT_KEY] = { ...existing, action };
    }
  });
}

export function removeCombatants(ids: string[]) {
  return OBR.scene.items.updateItems(ids, (items) => {
    for (const item of items) delete item.metadata[COMBATANT_KEY];
  });
}

export function selectOnMap(id: string) {
  return OBR.player.select([id]);
}

export function rollD6(): number {
  return Math.floor(Math.random() * 6) + 1;
}

/** Right-click entries on tokens, GM only. */
export function registerContextMenu() {
  const tokenLayers = [
    { key: "layer", value: "CHARACTER", coordinator: "||" as const },
    { key: "layer", value: "MOUNT" },
  ];
  for (const side of ["A", "B"] as const) {
    OBR.contextMenu.create({
      id: `${ID}/add-${side}`,
      icons: [
        {
          icon: assetUrl(side === "A" ? "party.svg" : "foes.svg"),
          label: `Combat: add to ${SIDE_NAMES[side]}`,
          filter: { roles: ["GM"], every: tokenLayers },
        },
      ],
      onClick: (context) => {
        setSide(context.items.map((item) => item.id), side);
      },
    });
  }
  OBR.contextMenu.create({
    id: `${ID}/remove`,
    icons: [
      {
        icon: assetUrl("remove.svg"),
        label: "Combat: remove",
        filter: {
          roles: ["GM"],
          every: [{ key: ["metadata", COMBATANT_KEY], value: undefined, operator: "!=" }],
        },
      },
    ],
    onClick: (context) => {
      removeCombatants(context.items.map((item) => item.id));
    },
  });
}

/** Live view of everything the tracker needs from Owlbear Rodeo. */
export function useCombat() {
  const [sceneReady, setSceneReady] = useState(false);
  const [combatants, setCombatants] = useState<Combatant[]>([]);
  const [state, setState] = useState<CombatState>(EMPTY_STATE);
  const [isGM, setIsGM] = useState(false);
  const [selection, setSelection] = useState<string[]>([]);

  useEffect(() => {
    OBR.scene.isReady().then(setSceneReady);
    return OBR.scene.onReadyChange(setSceneReady);
  }, []);

  useEffect(() => {
    OBR.player.getRole().then((role) => setIsGM(role === "GM"));
    OBR.player.getSelection().then((ids) => setSelection(ids ?? []));
    return OBR.player.onChange((player) => {
      setIsGM(player.role === "GM");
      setSelection(player.selection ?? []);
    });
  }, []);

  useEffect(() => {
    if (!sceneReady) {
      setCombatants([]);
      setState(EMPTY_STATE);
      return;
    }
    const onItems = (items: Item[]) =>
      setCombatants(items.map(toCombatant).filter((c): c is Combatant => c !== null));
    const onMetadata = (metadata: Metadata) => setState(readState(metadata));
    OBR.scene.items.getItems().then(onItems);
    OBR.scene.getMetadata().then(onMetadata);
    const stopItems = OBR.scene.items.onChange(onItems);
    const stopMetadata = OBR.scene.onMetadataChange(onMetadata);
    return () => {
      stopItems();
      stopMetadata();
    };
  }, [sceneReady]);

  return { sceneReady, combatants, state, isGM, selection };
}
