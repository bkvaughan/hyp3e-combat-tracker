import OBR from "@owlbear-rodeo/sdk";
import {
  ArrowLeftRight,
  BowArrow,
  ChevronLeft,
  ChevronRight,
  Dices,
  Footprints,
  Hand,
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
  SIDE_NAMES,
  removeCombatants,
  rollD6,
  selectOnMap,
  setAction,
  setSide,
  useCombat,
  writeState,
} from "./obr";
import {
  ACTIONS,
  ActionKey,
  Combatant,

  Side,
  sideOrder,
  sortSide,
  step,
  turnOrder,
} from "./order";

const MAX_HEIGHT = 720;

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

/** Keeps the Owlbear popover as tall as its content, up to a cap. */
function useAutoHeight() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const observer = new ResizeObserver(([entry]) => {
      OBR.action.setHeight(Math.min(Math.ceil(entry.contentRect.height) + 1, MAX_HEIGHT));
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return ref;
}

export function App() {
  const { sceneReady, combatants, state, isGM, selection } = useCombat();
  const [pickerOpenId, setPickerOpenId] = useState<string | null>(null);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const rootRef = useAutoHeight();

  const { sides, tie } = sideOrder(state.init);
  const bothRolled = state.init.A !== null && state.init.B !== null;
  // The referee declares for the opposition in secret, so players only see
  // declarations (and the order they imply) once initiative is settled.
  const showActions = isGM || bothRolled;
  const visible = (isGM ? combatants : combatants.filter((c) => c.visible)).map((c) =>
    showActions ? c : { ...c, action: null },
  );
  const order = turnOrder(visible, state.init).map((c) => c.id);
  const activeIndex = state.activeId ? order.indexOf(state.activeId) : -1;

  const update = (patch: Partial<CombatState>) => writeState({ ...state, ...patch });

  const startNewRound = async () => {
    // Actions are declared and initiative rolled afresh every round.
    await setAction(combatants.map((c) => c.id), null);
    await update({ round: state.round + 1, init: { A: null, B: null }, activeId: null });
  };

  const stepBy = (direction: 1 | -1) => {
    const next = step(order, state.activeId, direction);
    if (next === "end") return startNewRound();
    if (next) selectOnMap(next);
    return update({ activeId: next });
  };

  const endCombat = async () => {
    await removeCombatants(combatants.map((c) => c.id));
    await writeState({ round: 1, init: { A: null, B: null }, activeId: null });
    setConfirmEnd(false);
  };

  const declare = (combatant: Combatant, action: ActionKey) => {
    // Declaring on a token that is part of the map selection applies to every
    // selected combatant on that side, so a pack of monsters takes one click.
    const group = selection.includes(combatant.id)
      ? combatants.filter((c) => c.side === combatant.side && selection.includes(c.id))
      : [combatant];
    setAction(group.map((c) => c.id), combatant.action === action ? null : action);
    setPickerOpenId(null);
  };

  if (!sceneReady) {
    return (
      <div ref={rootRef} className="app">
        <p className="notice">Open a scene to track combat.</p>
      </div>
    );
  }

  const renderRow = (combatant: Combatant) => {
    const showPicker = isGM && (!bothRolled || pickerOpenId === combatant.id);
    return (
      <li
        key={combatant.id}
        className={[
          "row",
          combatant.id === state.activeId ? "active" : "",
          selection.includes(combatant.id) ? "selected" : "",
          combatant.visible ? "" : "hidden-token",
        ].join(" ")}
      >
        <button className="who" onClick={() => selectOnMap(combatant.id)} title="Select on map">
          {combatant.imageUrl ? <img src={combatant.imageUrl} alt="" /> : <span className="no-img" />}
          <span className="name">{combatant.name}</span>
        </button>
        {!showPicker && showActions && (
          <button
            className="badge"
            disabled={!isGM}
            onClick={() => setPickerOpenId(combatant.id)}
            title={combatant.action ? ACTION_INFO[combatant.action].label : "No action declared"}
          >
            {combatant.action ? <ActionIcon action={combatant.action} /> : "–"}
          </button>
        )}
        {isGM && (
          <span className="row-tools">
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
                onClick={() => declare(combatant, action)}
                title={ACTION_INFO[action].label}
              >
                <ActionIcon action={action} />
              </button>
            ))}
          </div>
        )}
      </li>
    );
  };

  const renderSide = (side: Side, position: number) => {
    const members = sortSide(visible, side);
    const addable = selection.filter((id) => !members.some((c) => c.id === id));
    const roll = state.init[side];
    return (
      <section key={side} className={`side side-${side}`}>
        <header>
          <h2>{SIDE_NAMES[side]}</h2>
          {bothRolled && <span className="rank">{tie ? "tie" : position === 0 ? "1st" : "2nd"}</span>}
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
                title="Initiative (type a roll or use the dice)"
                onChange={(event) => {
                  const value = parseInt(event.target.value, 10);
                  update({ init: { ...state.init, [side]: value >= 1 && value <= 6 ? value : null } });
                }}
              />
              <button
                onClick={() => update({ init: { ...state.init, [side]: rollD6() } })}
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

  return (
    <div ref={rootRef} className="app">
      <div className="topbar">
        <strong>Round {state.round}</strong>
        <span className="spacer" />
        {isGM && (
          <button className="text" onClick={() => update({ init: { A: rollD6(), B: rollD6() } })}>
            <Dices size={14} /> Roll both
          </button>
        )}
      </div>
      {tie && (
        <p className="tie">Tied roll: both sides act simultaneously, phase by phase. Reroll if you prefer.</p>
      )}
      <div className="sides">{sides.map(renderSide)}</div>
      {isGM && (
        <div className="controls">
          <button onClick={() => stepBy(-1)} disabled={activeIndex <= -1} title="Previous combatant">
            <ChevronLeft size={16} />
          </button>
          <button className="text primary" onClick={() => stepBy(1)} disabled={order.length === 0}>
            {activeIndex === -1 ? "Start" : atEnd ? "End round" : "Next"} <ChevronRight size={16} />
          </button>
          <span className="spacer" />
          <button onClick={startNewRound} title="New round: clear declarations and initiative">
            <RotateCcw size={14} />
          </button>
          {confirmEnd ? (
            <button className="text danger" onClick={endCombat} onBlur={() => setConfirmEnd(false)}>
              Clear all?
            </button>
          ) : (
            <button onClick={() => setConfirmEnd(true)} title="End combat: remove everyone">
              <Trash2 size={14} />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

