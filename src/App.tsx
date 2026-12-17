import OBR from "@owlbear-rodeo/sdk";
import {
  ArrowLeftRight,
  BowArrow,
  ChevronLeft,
  ChevronRight,
  Dices,
  Footprints,
  Hand,
  Hourglass,
  LucideIcon,
  Plus,
  RotateCcw,
  Sparkles,
  Sword,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  CombatState,
  Declaration,
  EMPTY_STATE,
  NO_DECLARATION,
  PLAYER_SIDE,
  SIDE_NAMES,
  patchCombatants,
  removeCombatants,
  requestDeclaration,
  rollD6,
  selectOnMap,
  setSide,
  useBackgroundStatus,
  useCombat,
  writeState,
} from "./obr";
import {
  ACTIONS,
  ActionKey,
  Combatant,
  Side,
  isMagic,
  rosterSide,
  sideOrder,
  sortSide,
  step,
  surprisedSide,
  takesNote,
  turnOrder,
} from "./order";

const MAX_HEIGHT = 720;
/** Room to leave for Owlbear's toolbar above the popover and a margin below. */
const VIEWPORT_MARGIN = 110;

const ACTION_INFO: Record<ActionKey, { label: string; icon: LucideIcon; moving: boolean }> = {
  melee: { label: "Melee", icon: Sword, moving: false },
  missile: { label: "Missile", icon: BowArrow, moving: false },
  magic: { label: "Magic", icon: Sparkles, moving: false },
  move: { label: "Move", icon: Footprints, moving: false },
  moveMelee: { label: "Move and melee / charge", icon: Sword, moving: true },
  moveMissile: { label: "Move and missile", icon: BowArrow, moving: true },
  moveMagic: { label: "Move and magic", icon: Sparkles, moving: true },
  other: { label: "Other action", icon: Hand, moving: false },
};

function ActionIcon({ action }: { action: ActionKey }) {
  const { icon: Icon, moving } = ACTION_INFO[action];
  return (
    <span className="action-icon">
      <Icon size={16} />
      {moving && <Footprints size={10} className="moving-mark" />}
    </span>
  );
}

/**
 * Keeps the Owlbear popover as tall as its content, but never taller than the
 * window can show: past that point the page inside the popover scrolls.
 */
function useAutoHeight() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const observer = new ResizeObserver(async ([entry]) => {
      const content = Math.ceil(entry.borderBoxSize[0].blockSize) + 1;
      const available = (await OBR.viewport.getHeight()) - VIEWPORT_MARGIN;
      OBR.action.setHeight(Math.max(200, Math.min(content, MAX_HEIGHT, available)));
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return ref;
}

/**
 * Saves on blur or Enter rather than per keystroke: a half-typed score would
 * re-sort the row mid-edit, which moves the field and drops focus.
 */
function DxInput({ value, onCommit }: { value: number | null; onCommit: (dx: number | null) => void }) {
  const stored = value === null ? "" : String(value);
  const [draft, setDraft] = useState(stored);
  useEffect(() => setDraft(stored), [stored]);

  const commit = () => {
    const parsed = parseInt(draft, 10);
    const next = Number.isNaN(parsed) ? null : parsed;
    if (next === value) setDraft(stored);
    else onCommit(next);
  };

  return (
    <input
      type="number"
      min={1}
      max={25}
      value={draft}
      placeholder="DX"
      title="Dexterity: breaks ties (optional)"
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
    />
  );
}

/** How long "Clear all?" ignores clicks, so a double-click cannot confirm it. */
const CONFIRM_ARM_MS = 500;
/** How long "Clear all?" stays up before reverting to the trash can. */
const CONFIRM_TIMEOUT_MS = 4000;

export function App() {
  const { sceneReady, combatants, state, isGM, selection } = useCombat();
  const [pickerOpenId, setPickerOpenId] = useState<string | null>(null);
  /** When the end-combat confirmation was shown, or null while it is not. */
  const [confirmSince, setConfirmSince] = useState<number | null>(null);
  const rootRef = useAutoHeight();
  const background = useBackgroundStatus();

  // Disarm on a timer, not on blur: Safari and Firefox on macOS do not focus
  // a clicked button, so blur would never fire there.
  useEffect(() => {
    if (confirmSince === null) return;
    const timer = setTimeout(() => setConfirmSince(null), CONFIRM_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [confirmSince]);

  const { sides, tie } = sideOrder(state.init);
  const bothRolled = state.init.A !== null && state.init.B !== null;
  const skippedSide = surprisedSide(state.surprise);
  // The referee declares for the opposition in secret, so players only see the
  // other side's declarations (and the order they imply) once the round is set.
  const revealAll = isGM || bothRolled || skippedSide !== null;
  const canSee = (side: Side) => revealAll || side === PLAYER_SIDE;
  const canEdit = (side: Side) => isGM || side === PLAYER_SIDE;
  const visible = (isGM ? combatants : combatants.filter((c) => c.visible)).map((c) =>
    canSee(c.side) ? c : { ...c, ...NO_DECLARATION },
  );
  const order = turnOrder(visible, state.init, state.surprise).map((c) => c.id);
  const activeIndex = state.activeId ? order.indexOf(state.activeId) : -1;
  /** The referee has pressed Start: the order is set and initiative is locked. */
  const started = state.activeId !== null;

  const update = (patch: Partial<CombatState>) => writeState({ ...state, ...patch });

  const startNewRound = async () => {
    // Actions are declared and initiative rolled afresh every round.
    await patchCombatants(combatants.map((c) => c.id), NO_DECLARATION);
    await writeState({ ...EMPTY_STATE, round: state.round + 1 });
  };

  const stepBy = (direction: 1 | -1) => {
    const next = step(order, state.activeId, direction);
    if (next === "end") return startNewRound();
    // The ring marks the active token. Selecting it too would pop up Owlbear's
    // token controls on every step.
    return update({ activeId: next });
  };

  const endCombat = async () => {
    if (confirmSince === null || Date.now() - confirmSince < CONFIRM_ARM_MS) return;
    setConfirmSince(null);
    // State first: once nobody is active, the background page has no turn to
    // hand on and will not write over this reset.
    await writeState(EMPTY_STATE);
    await removeCombatants(combatants.map((c) => c.id));
  };

  const declare = (combatant: Combatant, declaration: Declaration) => {
    // Declaring on a token that is part of the map selection applies to every
    // selected combatant on that side, so a pack of monsters takes one click.
    const group = selection.includes(combatant.id)
      ? visible.filter((c) => c.side === combatant.side && selection.includes(c.id))
      : [combatant];
    // A typed note only goes to group members whose declaration takes one.
    const writingNote = Boolean(declaration.note);
    const ids = group
      .filter((c) => !writingNote || c === combatant || takesNote(c.action, c.late))
      .map((c) => c.id);
    if (isGM) patchCombatants(ids, declaration);
    else requestDeclaration(ids, declaration);
  };

  const declareAction = (combatant: Combatant, action: ActionKey) => {
    const next = combatant.action === action ? null : action;
    // The note describes the old action, so it goes when the action changes,
    // unless it is still the same spell or it explains a delay.
    const keepNote = combatant.late || (isMagic(combatant.action) && isMagic(next));
    declare(combatant, keepNote ? { action: next } : { action: next, note: "" });
    setPickerOpenId(null);
  };

  const toggleLate = (combatant: Combatant) => {
    const late = !combatant.late;
    const keepNote = takesNote(combatant.action, late);
    declare(combatant, keepNote ? { late } : { late, note: "" });
  };

  const notePlaceholder = (combatant: Combatant) => {
    if (isMagic(combatant.action)) return "Spell being cast";
    if (combatant.action === "other") return "Action being taken";
    return "Delay or last strike";
  };

  if (!sceneReady) {
    return (
      <div ref={rootRef} className="app">
        <p className="notice">Open a scene to track combat.</p>
      </div>
    );
  }

  const renderRow = (combatant: Combatant) => {
    const editable = canEdit(combatant.side);
    const showPicker = editable && (!bothRolled || pickerOpenId === combatant.id);
    return (
      <li
        key={combatant.id}
        className={[
          "row",
          combatant.id === state.activeId ? "active" : "",
          selection.includes(combatant.id) ? "selected" : "",
          combatant.visible ? "" : "hidden-token",
          combatant.late ? "late" : "",
        ].join(" ")}
      >
        <button className="who" onClick={() => selectOnMap(combatant.id)} title="Select on map">
          {combatant.imageUrl ? <img src={combatant.imageUrl} alt="" /> : <span className="no-img" />}
          <span className="name">{combatant.name}</span>
          {combatant.note && <span className="note">{combatant.note}</span>}
        </button>
        {!showPicker && canSee(combatant.side) && (
          <button
            className="badge"
            disabled={!editable}
            onClick={() => setPickerOpenId(combatant.id)}
            title={
              (combatant.action ? ACTION_INFO[combatant.action].label : "No action declared") +
              (combatant.late ? ", at end of round" : "")
            }
          >
            {combatant.action ? <ActionIcon action={combatant.action} /> : "–"}
            {combatant.late && <Hourglass size={12} />}
          </button>
        )}
        {isGM && (
          <span className="row-tools">
            <DxInput
              value={combatant.dx}
              onCommit={(dx) => patchCombatants([combatant.id], { dx })}
            />
            <button
              onClick={() => setSide([combatant.id], combatant.side === "A" ? "B" : "A")}
              title={`Move to ${SIDE_NAMES[combatant.side === "A" ? "B" : "A"]}`}
            >
              <ArrowLeftRight size={14} />
            </button>
            <button onClick={() => removeCombatants([combatant.id])} title="Remove from combat">
              <X size={14} />
            </button>
          </span>
        )}
        {showPicker && (
          <div className="picker">
            {ACTIONS.map((action) => (
              <button
                key={action}
                className={combatant.action === action ? "chosen" : ""}
                onClick={() => declareAction(combatant, action)}
                title={ACTION_INFO[action].label}
              >
                <ActionIcon action={action} />
              </button>
            ))}
            <button
              className={combatant.late ? "chosen late-toggle" : "late-toggle"}
              onClick={() => toggleLate(combatant)}
              title="Act at end of round (delay or last strike)"
            >
              <Hourglass size={16} />
            </button>
            {takesNote(combatant.action, combatant.late) && (
              <input
                // Remount when the stored note changes so the field shows it.
                key={combatant.note}
                className="note-input"
                defaultValue={combatant.note}
                maxLength={60}
                placeholder={notePlaceholder(combatant)}
                onBlur={(event) => {
                  const note = event.target.value.trim();
                  if (note !== combatant.note) declare(combatant, { note });
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") event.currentTarget.blur();
                }}
              />
            )}
          </div>
        )}
      </li>
    );
  };

  const renderSide = (side: Side, position: number) => {
    // Rows only snap into acting order once the referee starts the round;
    // until then they hold still so declaring does not shuffle the list.
    const members = started ? sortSide(visible, side, tie) : rosterSide(visible, side);
    const surprised = state.surprise[side];
    const addable = selection.filter((id) => !members.some((c) => c.id === id));
    const roll = state.init[side];
    return (
      <section
        key={side}
        className={`side side-${side} ${skippedSide === side ? "skipped" : ""}`}
      >
        <header>
          <h2>{SIDE_NAMES[side]}</h2>
          {bothRolled && <span className="rank">{tie ? "tie" : position === 0 ? "1st" : "2nd"}</span>}
          {isGM && state.round === 1 ? (
            <button
              className={surprised ? "chip on" : "chip"}
              onClick={() => update({ surprise: { ...state.surprise, [side]: !surprised } })}
              title="Surprised: takes no actions in round 1"
            >
              Surprised
            </button>
          ) : (
            surprised && <span className="chip on">Surprised</span>
          )}
          <span className="spacer" />
          {isGM ? (
            <>
              <button
                onClick={() => setSide(addable, side)}
                disabled={addable.length === 0}
                title={`Add selected tokens to ${SIDE_NAMES[side]}`}
              >
                <Plus size={14} />
              </button>
              <input
                type="number"
                min={1}
                max={6}
                value={roll ?? ""}
                placeholder="d6"
                disabled={started}
                title={started ? "Initiative is locked once the round has started" : "Initiative (type a roll or use the dice)"}
                onChange={(event) => {
                  const value = parseInt(event.target.value, 10);
                  update({ init: { ...state.init, [side]: value >= 1 && value <= 6 ? value : null } });
                }}
              />
              <button
                onClick={() => update({ init: { ...state.init, [side]: rollD6() } })}
                disabled={started}
                title={`Roll initiative for ${SIDE_NAMES[side]}`}
              >
                <Dices size={14} />
              </button>
            </>
          ) : (
            <span className="roll">{roll ?? "–"}</span>
          )}
        </header>
        {members.length > 0 ? (
          <ul>{members.map(renderRow)}</ul>
        ) : (
          <p className="empty">{isGM ? "Select tokens on the map, then press +" : "No combatants"}</p>
        )}
      </section>
    );
  };

  const atEnd = activeIndex !== -1 && activeIndex === order.length - 1;
  // The order is not known until both sides have rolled. A surprise round is
  // the exception: only one side acts, so there is nothing to roll for.
  const canStart = bothRolled || skippedSide !== null;
  const startBlocked = activeIndex === -1 && !canStart;

  return (
    <div ref={rootRef} className="app">
      <div className="topbar">
        <strong>Round {state.round}</strong>
        <span className="spacer" />
        {isGM && (
          <button
            className="text"
            onClick={() => update({ init: { A: rollD6(), B: rollD6() } })}
            disabled={started}
          >
            <Dices size={14} /> Roll both
          </button>
        )}
      </div>
      {isGM && background.state === "missing" && (
        <p className="problem">
          The tracker's background page is not answering, so the turn ring and player
          declarations will not work. Reload Owlbear Rodeo; if this stays, tell the developer.
        </p>
      )}
      {isGM && background.state === "running" && background.markerProblem && (
        <p className="problem">{background.markerProblem}</p>
      )}
      {tie && (
        <p className="tie">
          Tied roll: everyone acts in DX order; those without a DX follow, phase by phase.
        </p>
      )}
      {state.surprise.A && state.surprise.B && (
        <p className="tie">Both sides surprised: it cancels out.</p>
      )}
      <div className="sides">{sides.map(renderSide)}</div>
      {isGM && (
        <div className="controls">
          <button onClick={() => stepBy(-1)} disabled={activeIndex <= -1} title="Previous combatant">
            <ChevronLeft size={16} />
          </button>
          <button
            className="text primary"
            onClick={() => stepBy(1)}
            disabled={order.length === 0 || startBlocked}
            title={startBlocked ? "Roll initiative for both sides first" : undefined}
          >
            {activeIndex === -1 ? "Start" : atEnd ? "End round" : "Next"} <ChevronRight size={16} />
          </button>
          <span className="spacer" />
          <button onClick={startNewRound} title="New round: clear declarations and initiative">
            <RotateCcw size={14} />
          </button>
          {confirmSince !== null ? (
            <button className="text danger" onClick={endCombat}>
              Clear all?
            </button>
          ) : (
            <button onClick={() => setConfirmSince(Date.now())} title="End combat: remove everyone">
              <Trash2 size={14} />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

