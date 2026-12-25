import OBR from "@owlbear-rodeo/sdk";
import {
  ArrowDownToLine,
  ArrowLeftRight,
  BowArrow,
  Check,
  ChevronLeft,
  ChevronRight,
  Dices,
  Flag,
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
  Zap,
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
  allowsLastStrike,
  isMagic,
  isWaiting,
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

/** A line of free text on a declaration, saved on blur or Enter. */
function NoteInput(props: { value: string; placeholder: string; onCommit: (text: string) => void }) {
  return (
    <input
      // Remount when the stored text changes so the field shows it.
      key={props.value}
      className="note-input"
      defaultValue={props.value}
      maxLength={60}
      placeholder={props.placeholder}
      onBlur={(event) => {
        const text = event.target.value.trim();
        if (text !== props.value) props.onCommit(text);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
    />
  );
}

/** How long a confirmation ignores clicks, so a double-click cannot confirm it. */
const CONFIRM_ARM_MS = 500;
/** How long a confirmation stays up before reverting to its icon. */
const CONFIRM_TIMEOUT_MS = 4000;
/** "end" keeps the Party for the next fight; "clear" removes everyone. */
type ConfirmKind = "end" | "clear";

export function App() {
  const { sceneReady, combatants, state, isGM, selection } = useCombat();
  const [pickerOpenId, setPickerOpenId] = useState<string | null>(null);
  /** Which confirmation is showing and since when, or null while none is. */
  const [confirm, setConfirm] = useState<{ kind: ConfirmKind; since: number } | null>(null);
  const rootRef = useAutoHeight();
  const background = useBackgroundStatus();

  // Disarm on a timer, not on blur: Safari and Firefox on macOS do not focus
  // a clicked button, so blur would never fire there.
  useEffect(() => {
    if (confirm === null) return;
    const timer = setTimeout(() => setConfirm(null), CONFIRM_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [confirm]);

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
  /** A delayer has cut in: they act outside the order, then play resumes. */
  const interrupted = started && activeIndex === -1 && state.resumeId !== null;

  const update = (patch: Partial<CombatState>) => writeState({ ...state, ...patch });

  const startNewRound = async () => {
    // Actions are declared and initiative rolled afresh every round.
    await patchCombatants(combatants.map((c) => c.id), NO_DECLARATION);
    await writeState({ ...EMPTY_STATE, round: state.round + 1 });
  };

  const stepBy = (direction: 1 | -1) => {
    // Whichever way the referee steps, the turn goes back to whoever the
    // delayer interrupted.
    if (interrupted) return update({ activeId: state.resumeId, resumeId: null });
    const next = step(order, state.activeId, direction);
    if (next === "end") return startNewRound();
    // The ring marks the active token. Selecting it too would pop up Owlbear's
    // token controls on every step.
    return update({ activeId: next, resumeId: null });
  };

  /** The delayer's condition has been met: they act now, whoever's turn it is. */
  const actNow = async (combatant: Combatant) => {
    // Marked first, so they are already out of the waiting order when the
    // background page sees them become active.
    await patchCombatants([combatant.id], { acted: true });
    await update({ activeId: combatant.id, resumeId: state.resumeId ?? state.activeId });
  };

  /** True once the showing confirmation has been up long enough to accept a click. */
  const takeConfirm = () => {
    if (confirm === null || Date.now() - confirm.since < CONFIRM_ARM_MS) return false;
    setConfirm(null);
    return true;
  };

  /** The fight is over: Foes go, the Party stays (with DX) ready for the next one. */
  const endCombat = async () => {
    if (!takeConfirm()) return;
    const idsWhere = (keep: (c: Combatant) => boolean) => combatants.filter(keep).map((c) => c.id);
    // State first: once nobody is active, the background page has no turn to
    // hand on and will not write over this reset.
    await writeState(EMPTY_STATE);
    await removeCombatants(idsWhere((c) => c.side !== PLAYER_SIDE));
    await patchCombatants(idsWhere((c) => c.side === PLAYER_SIDE), NO_DECLARATION);
  };

  const clearAll = async () => {
    if (!takeConfirm()) return;
    // State first, for the same reason as endCombat.
    await writeState(EMPTY_STATE);
    await removeCombatants(combatants.map((c) => c.id));
  };

  const declare = (combatant: Combatant, declaration: Declaration) => {
    // Declaring on a token that is part of the map selection applies to every
    // selected combatant on that side, so a pack of monsters takes one click.
    const group = selection.includes(combatant.id)
      ? visible.filter((c) => c.side === combatant.side && selection.includes(c.id))
      : [combatant];
    // Typed text only goes to group members whose declaration takes it.
    const fits = (c: Combatant) =>
      c === combatant ||
      ((!declaration.note || takesNote(c.action)) && (!declaration.condition || c.delay));
    const ids = group.filter(fits).map((c) => c.id);
    if (isGM) patchCombatants(ids, declaration);
    else requestDeclaration(ids, declaration);
  };

  const declareAction = (combatant: Combatant, action: ActionKey) => {
    const next = combatant.action === action ? null : action;
    const declaration: Declaration = { action: next };
    // The note describes the old action, so it goes when the action changes,
    // unless it is still the same spell.
    const keepNote = isMagic(combatant.action) && isMagic(next);
    if (!keepNote) declaration.note = "";
    if (combatant.lastStrike && !allowsLastStrike(next)) declaration.lastStrike = false;
    declare(combatant, declaration);
    setPickerOpenId(null);
  };

  const toggleDelay = (combatant: Combatant) => {
    const delay = !combatant.delay;
    // Holding an action and striking last are different ways to act late;
    // a combatant does one or the other.
    declare(combatant, delay ? { delay, lastStrike: false } : { delay, condition: "" });
  };

  const toggleLastStrike = (combatant: Combatant) => {
    if (combatant.lastStrike) return declare(combatant, { lastStrike: false });
    declare(combatant, { lastStrike: true, delay: false, condition: "" });
  };

  const timingLabel = (combatant: Combatant) => {
    if (combatant.delay) return combatant.acted ? ", delayed (has acted)" : ", delaying";
    return combatant.lastStrike ? ", last strike" : "";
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
          combatant.delay ? "delaying" : "",
          combatant.delay && combatant.acted ? "done" : "",
        ].join(" ")}
      >
        <button className="who" onClick={() => selectOnMap(combatant.id)} title="Select on map">
          {combatant.imageUrl ? <img src={combatant.imageUrl} alt="" /> : <span className="no-img" />}
          <span className="name">{combatant.name}</span>
          {combatant.note && <span className="note">{combatant.note}</span>}
          {combatant.condition && (
            <span className="note" title="Holding until this happens">
              <Hourglass size={10} /> {combatant.condition}
            </span>
          )}
        </button>
        {!showPicker && canSee(combatant.side) && (
          <button
            className="badge"
            disabled={!editable}
            onClick={() => setPickerOpenId(combatant.id)}
            title={
              (combatant.action ? ACTION_INFO[combatant.action].label : "No action declared") +
              timingLabel(combatant)
            }
          >
            {combatant.action ? <ActionIcon action={combatant.action} /> : "–"}
            {isWaiting(combatant) && <Hourglass size={12} />}
            {combatant.delay && combatant.acted && <Check size={12} />}
            {combatant.lastStrike && !combatant.delay && <ArrowDownToLine size={12} />}
          </button>
        )}
        {isGM &&
          started &&
          isWaiting(combatant) &&
          combatant.id !== state.activeId &&
          combatant.side !== skippedSide && (
            <button
              className="act-now"
              onClick={() => actNow(combatant)}
              title="Act now: the condition they were waiting for has been met"
            >
              <Zap size={14} />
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
              className={combatant.delay ? "chosen timing-toggle" : "timing-toggle"}
              onClick={() => toggleDelay(combatant)}
              title="Delay: hold this action until a stated condition is met"
            >
              <Hourglass size={16} />
            </button>
            {allowsLastStrike(combatant.action) && (
              <button
                className={combatant.lastStrike ? "chosen" : ""}
                onClick={() => toggleLastStrike(combatant)}
                title={
                  combatant.action === "moveMissile"
                    ? "Last strike: full move, then one shot at the end of the round (fighters only)"
                    : "Last strike: full move and attack, or double move and charge, at the end of the round"
                }
              >
                <ArrowDownToLine size={16} />
              </button>
            )}
            {takesNote(combatant.action) && (
              <NoteInput
                value={combatant.note}
                placeholder={isMagic(combatant.action) ? "Spell being cast" : "Action being taken"}
                onCommit={(note) => declare(combatant, { note })}
              />
            )}
            {combatant.delay && (
              <NoteInput
                value={combatant.condition}
                placeholder="Holding until…"
                onCommit={(condition) => declare(combatant, { condition })}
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
  const stepLabel = !started ? "Start" : interrupted ? "Resume" : atEnd ? "End round" : "Next";
  // The order is not known until both sides have rolled. A surprise round is
  // the exception: only one side acts, so there is nothing to roll for.
  const canStart = bothRolled || skippedSide !== null;
  const startBlocked = !started && !canStart;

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
          <button onClick={() => stepBy(-1)} disabled={!started} title="Previous combatant">
            <ChevronLeft size={16} />
          </button>
          <button
            className="text primary"
            onClick={() => stepBy(1)}
            disabled={order.length === 0 || startBlocked}
            title={startBlocked ? "Roll initiative for both sides first" : undefined}
          >
            {stepLabel} <ChevronRight size={16} />
          </button>
          <span className="spacer" />
          <button onClick={startNewRound} title="New round: clear declarations and initiative">
            <RotateCcw size={14} />
          </button>
          {confirm?.kind === "end" ? (
            <button className="text danger" onClick={endCombat}>
              End combat?
            </button>
          ) : (
            <button
              onClick={() => setConfirm({ kind: "end", since: Date.now() })}
              title="End combat: remove Foes, keep the Party, back to round 1"
            >
              <Flag size={14} />
            </button>
          )}
          {confirm?.kind === "clear" ? (
            <button className="text danger" onClick={clearAll}>
              Clear all?
            </button>
          ) : (
            <button
              onClick={() => setConfirm({ kind: "clear", since: Date.now() })}
              title="Clear all: remove everyone"
            >
              <Trash2 size={14} />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

