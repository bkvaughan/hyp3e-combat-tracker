import OBR, {
  buildEffect,
  buildShape,
  isEffect,
  isImage,
  isShape,
  Item,
  Metadata,
} from "@owlbear-rodeo/sdk";
import { useEffect, useState } from "react";
import { MARKER_HEX, MARKER_RADIUS, MARKER_RGB, MARKER_SCALE, MARKER_SKSL } from "./marker";
import {
  ACTIONS,
  ActionKey,
  Combatant,
  Initiative,
  Side,
  Surprise,
  successor,
  turnOrder,
} from "./order";

const ID = "com.hyp3e-combat-tracker";
/** Per-token metadata: side, declaration and dexterity. */
const COMBATANT_KEY = `${ID}/combatant`;
/** Scene metadata: round number, initiative, surprise and whose turn it is. */
const STATE_KEY = `${ID}/state`;
/** Marks the ring drawn around the active token. */
const MARKER_KEY = `${ID}/turn-marker`;
/** Players ask the GM's client to record their declarations on this channel. */
const DECLARE_CHANNEL = `${ID}/declare`;

/** The background page tells the popover on the same client how it is doing. */
const STATUS_CHANNEL = `${ID}/background-status`;

const NOTE_MAX_LENGTH = 60;

export const SIDE_NAMES: Record<Side, string> = { A: "Party", B: "Foes" };
/** Players may declare for anyone on this side, like the rulebook's "caller". */
export const PLAYER_SIDE: Side = "A";

export interface CombatState {
  round: number;
  init: Initiative;
  surprise: Surprise;
  activeId: string | null;
  /**
   * Set while a delaying combatant has cut in: whoever was interrupted, and
   * so who the turn goes back to afterwards.
   */
  resumeId: string | null;
}

export const EMPTY_STATE: CombatState = {
  round: 1,
  init: { A: null, B: null },
  surprise: { A: false, B: false },
  activeId: null,
  resumeId: null,
};

type CombatantData = Pick<
  Combatant,
  "side" | "action" | "delay" | "acted" | "lastStrike" | "dx" | "note" | "condition"
>;
/** What a player states for a combatant each round. */
export type Declaration = Partial<
  Pick<Combatant, "action" | "delay" | "lastStrike" | "note" | "condition">
>;
/** Everything that is made afresh each round, as it stands before declaring. */
export const NO_DECLARATION = {
  action: null,
  delay: false,
  acted: false,
  lastStrike: false,
  note: "",
  condition: "",
} satisfies Partial<CombatantData>;
/** Changes only the referee makes: dexterity, and calling on a delayer. */
type RefereePatch = Partial<Pick<Combatant, "dx" | "acted">>;

function readCombatantData(item: Item): CombatantData | null {
  const data = item.metadata[COMBATANT_KEY] as Partial<CombatantData> | undefined;
  if (!data || (data.side !== "A" && data.side !== "B")) return null;
  return {
    side: data.side,
    action: ACTIONS.includes(data.action as ActionKey) ? data.action! : null,
    delay: data.delay === true,
    acted: data.acted === true,
    lastStrike: data.lastStrike === true,
    dx: typeof data.dx === "number" ? data.dx : null,
    note: typeof data.note === "string" ? data.note : "",
    condition: typeof data.condition === "string" ? data.condition : "",
  };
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
    surprise: { A: raw.surprise?.A === true, B: raw.surprise?.B === true },
    activeId: typeof raw.activeId === "string" ? raw.activeId : null,
    resumeId: typeof raw.resumeId === "string" ? raw.resumeId : null,
  };
}

export function writeState(state: CombatState) {
  return OBR.scene.setMetadata({ [STATE_KEY]: state });
}

/** Adds tokens to a side, keeping whatever they had already declared. */
export function setSide(ids: string[], side: Side) {
  return OBR.scene.items.updateItems(ids, (items) => {
    for (const item of items) {
      const existing = readCombatantData(item);
      item.metadata[COMBATANT_KEY] = {
        ...NO_DECLARATION,
        dx: null,
        ...existing,
        side,
      };
    }
  });
}

/** Writes to tokens directly. Only the GM is guaranteed permission to do this. */
export function patchCombatants(ids: string[], patch: Declaration | RefereePatch) {
  return OBR.scene.items.updateItems(ids, (items) => {
    for (const item of items) {
      const existing = readCombatantData(item);
      if (existing) item.metadata[COMBATANT_KEY] = { ...existing, ...patch };
    }
  });
}

/**
 * Players may lack permission to edit tokens, so their declarations go to the
 * GM's client as a message and are written from there.
 */
export function requestDeclaration(ids: string[], declaration: Declaration) {
  return OBR.broadcast.sendMessage(DECLARE_CHANNEL, { ids, declaration });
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

async function isGM(): Promise<boolean> {
  return (await OBR.player.getRole()) === "GM";
}

/** Absolute URL of a file in public/, wherever the extension is hosted. */
function assetUrl(file: string): string {
  return new URL(import.meta.env.BASE_URL + file, window.location.origin).href;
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

/** Keeps only the fields a player is allowed to set, with safe values. */
function sanitizeDeclaration(raw: unknown): Declaration {
  const input = (raw ?? {}) as Record<string, unknown>;
  const clean: Declaration = {};
  if (input.action === null || ACTIONS.includes(input.action as ActionKey)) {
    clean.action = input.action as ActionKey | null;
  }
  if (typeof input.delay === "boolean") clean.delay = input.delay;
  if (typeof input.lastStrike === "boolean") clean.lastStrike = input.lastStrike;
  if (typeof input.note === "string") clean.note = input.note.slice(0, NOTE_MAX_LENGTH);
  if (typeof input.condition === "string") {
    clean.condition = input.condition.slice(0, NOTE_MAX_LENGTH);
  }
  return clean;
}

/** GM side of requestDeclaration: applies player declarations for their own side. */
export function listenForPlayerDeclarations() {
  OBR.broadcast.onMessage(DECLARE_CHANNEL, async (event) => {
    if (!(await isGM())) return;
    const { ids, declaration } = (event.data ?? {}) as { ids?: unknown; declaration?: unknown };
    if (!Array.isArray(ids)) return;
    const requested = await OBR.scene.items.getItems(ids.filter((id) => typeof id === "string"));
    const allowed = requested
      .filter((item) => item.visible && readCombatantData(item)?.side === PLAYER_SIDE)
      .map((item) => item.id);
    if (allowed.length > 0) await patchCombatants(allowed, sanitizeDeclaration(declaration));
  });
}

/**
 * Why the animated ring is not being drawn, or null when all is well. Kept so
 * the popover can show it: the background page has no window of its own, and
 * its errors would otherwise only reach the browser console.
 */
let markerProblem: string | null = null;

function announceStatus() {
  return OBR.broadcast.sendMessage(
    STATUS_CHANNEL,
    { type: "status", markerProblem },
    { destination: "LOCAL" },
  );
}

function setMarkerProblem(problem: string | null) {
  if (problem === markerProblem) return;
  markerProblem = problem;
  announceStatus();
}

/** Background side of useBackgroundStatus. */
export function answerStatusRequests() {
  OBR.broadcast.onMessage(STATUS_CHANNEL, (event) => {
    if ((event.data as { type?: string } | null)?.type === "ask") announceStatus();
  });
}

function describe(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

interface RingPlacement {
  tokenId: string;
  visible: boolean;
  center: { x: number; y: number };
  /** The token's larger dimension. */
  extent: number;
  /** The token's own layer and stacking position. */
  layer: Item["layer"];
  zIndex: number;
}

/** Settings every ring shares, whichever way it is drawn. */
const RING_NAME = "Turn marker";

function buildAnimatedRing(placement: RingPlacement): Item {
  const { tokenId, visible, center, extent } = placement;
  const size = extent * MARKER_SCALE;
  return (
    buildEffect()
      .effectType("STANDALONE")
      .width(size)
      .height(size)
      // A standalone effect is positioned by its top-left corner.
      .position({ x: center.x - size / 2, y: center.y - size / 2 })
      .sksl(MARKER_SKSL)
      .uniforms([
        { name: "color", value: MARKER_RGB },
        { name: "radius", value: MARKER_RADIUS },
      ])
      .attachedTo(tokenId)
      // A duplicated token should not come with its own ring.
      .disableAttachmentBehavior(["COPY"])
      // Just beneath the token on its own layer, so the ring never covers
      // the token's name label.
      .layer(placement.layer)
      .zIndex(placement.zIndex - 1)
      .disableAutoZIndex(true)
      .locked(true)
      .disableHit(true)
      .visible(visible)
      .name(RING_NAME)
      .metadata({ [MARKER_KEY]: true })
      .build()
  );
}

/** A plain circle, for when Owlbear will not take the animated effect. */
function buildPlainRing(placement: RingPlacement): Item {
  const { tokenId, visible, center, extent } = placement;
  const diameter = extent * 1.15;
  return buildShape()
    .shapeType("CIRCLE")
    .width(diameter)
    .height(diameter)
    .position(center)
    .fillOpacity(0)
    .strokeColor(MARKER_HEX)
    .strokeOpacity(1)
    .strokeWidth(diameter * 0.05)
    .attachedTo(tokenId)
    .disableAttachmentBehavior(["COPY"])
    .layer(placement.layer)
    .zIndex(placement.zIndex - 1)
    .disableAutoZIndex(true)
    .locked(true)
    .disableHit(true)
    .visible(visible)
    .name(RING_NAME)
    .metadata({ [MARKER_KEY]: true })
    .build();
}

const isMarker = (item: Item) => item.metadata[MARKER_KEY] !== undefined;

/**
 * Makes the ring on the map match the active combatant. Owlbear only accepts
 * effects as local items, which are never shared, so every client draws its
 * own ring from the shared state.
 */
async function syncTurnMarker() {
  if (!(await OBR.scene.isReady())) return;
  const gm = await isGM();
  if (gm) {
    // Earlier versions put a shared ring in the scene; clear any left behind.
    const legacy = await OBR.scene.items.getItems(isMarker);
    if (legacy.length > 0) await OBR.scene.items.deleteItems(legacy.map((item) => item.id));
  }

  const { activeId } = readState(await OBR.scene.getMetadata());
  const markers = await OBR.scene.local.getItems(isMarker);
  // Only a ring of today's kind counts: an earlier shader, or a plain shape
  // while the effect works, gets replaced.
  const isCurrentRing = (marker: Item) =>
    markerProblem === null
      ? isEffect(marker) && marker.sksl === MARKER_SKSL
      : isShape(marker);
  const current = activeId
    ? markers.find((marker) => marker.attachedTo === activeId && isCurrentRing(marker))
    : undefined;
  const stale = markers.filter((marker) => marker !== current).map((marker) => marker.id);
  if (stale.length > 0) await OBR.scene.local.deleteItems(stale);
  if (!activeId || current) return;

  const [token] = await OBR.scene.items.getItems([activeId]);
  // Players get no ring for a token that is hidden from them.
  if (!token || (!gm && !token.visible)) return;
  const bounds = await OBR.scene.items.getItemBounds([token.id]);
  const placement: RingPlacement = {
    tokenId: token.id,
    visible: token.visible,
    center: bounds.center,
    extent: Math.max(bounds.width, bounds.height),
    layer: token.layer,
    zIndex: token.zIndex,
  };
  if (markerProblem === null) {
    try {
      await OBR.scene.local.addItems([buildAnimatedRing(placement)]);
      return;
    } catch (error) {
      setMarkerProblem(`Owlbear refused the animated ring: ${describe(error)}`);
    }
  }
  await OBR.scene.local.addItems([buildPlainRing(placement)]);
}

/** Changes can arrive faster than a task finishes; run them one at a time. */
function inSequence(task: () => Promise<void>): () => void {
  let queue: Promise<void> = Promise.resolve();
  return () => {
    queue = queue.then(task).catch((error) => console.error(error));
  };
}

/** Runs on every client: each draws its own local ring. */
export function watchTurnMarker() {
  const schedule = inSequence(async () => {
    try {
      await syncTurnMarker();
    } catch (error) {
      setMarkerProblem(`The turn ring could not be drawn: ${describe(error)}`);
      throw error;
    }
  });
  OBR.scene.onMetadataChange(schedule);
  OBR.scene.onReadyChange(schedule);
  schedule();
}

/**
 * When the active combatant leaves the order (removed from combat, token
 * deleted, side surprised), passes the turn to whoever was due next. Without
 * this the tracker loses its place and the round starts over. Lives on the
 * GM's background page so it covers every way a combatant can disappear.
 */
export function watchActiveCombatant() {
  let previousOrder: string[] = [];
  const check = async () => {
    if (!(await OBR.scene.isReady()) || !(await isGM())) {
      previousOrder = [];
      return;
    }
    const [items, metadata] = await Promise.all([
      OBR.scene.items.getItems((item) => item.metadata[COMBATANT_KEY] !== undefined),
      OBR.scene.getMetadata(),
    ]);
    const state = readState(metadata);
    const combatants = items.map(toCombatant).filter((c): c is Combatant => c !== null);
    const order = turnOrder(combatants, state.init, state.surprise).map((c) => c.id);
    const before = previousOrder;
    previousOrder = order;
    let next = state;
    const { activeId } = state;
    if (activeId && !order.includes(activeId)) {
      // A delayer who has cut in is rightly outside the order while they act.
      const cutIn = combatants.some((c) => c.id === activeId && c.delay && c.acted);
      if (!cutIn && state.resumeId) {
        next = { ...next, activeId: state.resumeId, resumeId: null };
      } else if (!cutIn && before.includes(activeId)) {
        next = { ...next, activeId: successor(before, activeId, order) };
      }
    }
    // The interrupted combatant can leave too; go back to whoever follows.
    if (next.resumeId && !order.includes(next.resumeId)) {
      const follows = before.includes(next.resumeId)
        ? successor(before, next.resumeId, order)
        : null;
      next = { ...next, resumeId: follows };
    }
    if (next !== state) await writeState(next);
  };
  const schedule = inSequence(check);
  OBR.scene.items.onChange(schedule);
  OBR.scene.onMetadataChange(schedule);
  OBR.scene.onReadyChange(schedule);
  schedule();
}

export type BackgroundStatus =
  | { state: "checking" }
  | { state: "missing" }
  | { state: "running"; markerProblem: string | null };

/**
 * Whether this client's background page is alive, and any trouble it has
 * reported. The turn ring and player declarations both depend on it.
 */
export function useBackgroundStatus(): BackgroundStatus {
  const [status, setStatus] = useState<BackgroundStatus>({ state: "checking" });

  useEffect(() => {
    const stop = OBR.broadcast.onMessage(STATUS_CHANNEL, (event) => {
      const data = event.data as { type?: string; markerProblem?: unknown } | null;
      if (data?.type !== "status") return;
      setStatus({
        state: "running",
        markerProblem: typeof data.markerProblem === "string" ? data.markerProblem : null,
      });
    });
    OBR.broadcast.sendMessage(STATUS_CHANNEL, { type: "ask" }, { destination: "LOCAL" });
    // No answer in this time means nothing is listening.
    const timer = setTimeout(
      () => setStatus((now) => (now.state === "checking" ? { state: "missing" } : now)),
      3000,
    );
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, []);

  return status;
}

/** Live view of everything the tracker needs from Owlbear Rodeo. */
export function useCombat() {
  const [sceneReady, setSceneReady] = useState(false);
  const [combatants, setCombatants] = useState<Combatant[]>([]);
  const [state, setState] = useState<CombatState>(EMPTY_STATE);
  const [gm, setGM] = useState(false);
  const [selection, setSelection] = useState<string[]>([]);

  useEffect(() => {
    OBR.scene.isReady().then(setSceneReady);
    return OBR.scene.onReadyChange(setSceneReady);
  }, []);

  useEffect(() => {
    isGM().then(setGM);
    OBR.player.getSelection().then((ids) => setSelection(ids ?? []));
    return OBR.player.onChange((player) => {
      setGM(player.role === "GM");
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

  return { sceneReady, combatants, state, isGM: gm, selection };
}
