export type Side = "A" | "B";

// Listed in the rulebook's combat sequence order: the index is the sort rank.
export const ACTIONS = [
  "melee",
  "missile",
  "magic",
  "move",
  "moveMelee",
  "moveMissile",
  "moveMagic",
  "other",
] as const;
export type ActionKey = (typeof ACTIONS)[number];

export interface Combatant {
  id: string;
  name: string;
  side: Side;
  action: ActionKey | null;
  /**
   * Holding the action for a stated condition. The combatant is taken out of
   * the normal order and acts when the referee says the condition is met.
   */
  delay: boolean;
  /** A delaying combatant who has been called on and taken the held action. */
  acted: boolean;
  /** Optional rule: move further and attack last, whatever the initiative. */
  lastStrike: boolean;
  /** Dexterity, used to break ties. Optional. */
  dx: number | null;
  /** Free text for the declaration: the spell, the "other" action, the delay. */
  note: string;
  imageUrl?: string;
  visible: boolean;
}

export type Initiative = Record<Side, number | null>;
export type Surprise = Record<Side, boolean>;

export function isMagic(action: ActionKey | null): boolean {
  return action === "magic" || action === "moveMagic";
}

/**
 * Declarations that need a few words to be clear: which spell, what the
 * "other" action is, or what a delay or last strike is waiting for.
 */
export function takesNote(action: ActionKey | null, delay: boolean): boolean {
  return isMagic(action) || action === "other" || delay;
}

/**
 * Last strike trades initiative for a longer move, so it only goes with moving
 * attacks. The rules open it to any melee combatant; with missiles it is for
 * fighters, which the tracker leaves to the table.
 */
export function allowsLastStrike(action: ActionKey | null): boolean {
  return action === "moveMelee" || action === "moveMissile";
}

/** Waiting on a condition, and not yet called on. */
export function isWaiting(c: Combatant): boolean {
  return c.delay && !c.acted;
}

/** A delay takes precedence if both are somehow set. */
function strikesLast(c: Combatant): boolean {
  return c.lastStrike && !c.delay;
}

/** 0: acts in the normal order. 1: delaying. 2: last strike. */
function timingRank(c: Combatant): number {
  return c.delay ? 1 : c.lastStrike ? 2 : 0;
}

/** Undeclared combatants sort after every declared action. */
export function phaseRank(action: ActionKey | null): number {
  return action ? ACTIONS.indexOf(action) : ACTIONS.length;
}

function byPhase(a: Combatant, b: Combatant): number {
  return phaseRank(a.action) - phaseRank(b.action);
}

/** Highest dexterity first; combatants without a score go last. */
function byDx(a: Combatant, b: Combatant): number {
  return (b.dx ?? -1) - (a.dx ?? -1);
}

function byName(a: Combatant, b: Combatant): number {
  return (
    a.name.localeCompare(b.name, undefined, { numeric: true }) ||
    a.id.localeCompare(b.id)
  );
}

/**
 * Normally the combat sequence decides order and DX only separates combatants
 * taking the same action. On a tied initiative roll DX decides first,
 * regardless of the sequence.
 */
function comparator(tie: boolean) {
  return (a: Combatant, b: Combatant) =>
    tie
      ? byDx(a, b) || byPhase(a, b) || a.side.localeCompare(b.side) || byName(a, b)
      : byPhase(a, b) || byDx(a, b) || byName(a, b);
}

/**
 * One side as displayed while actions are still being declared: a fixed order
 * by name, so rows do not jump around under people as they pick.
 */
export function rosterSide(combatants: Combatant[], side: Side): Combatant[] {
  return combatants.filter((c) => c.side === side).sort(byName);
}

/** One side as displayed once the round is under way: end-of-round combatants sink to the bottom. */
export function sortSide(combatants: Combatant[], side: Side, tie = false): Combatant[] {
  const compare = comparator(tie);
  return combatants
    .filter((c) => c.side === side)
    .sort((a, b) => timingRank(a) - timingRank(b) || compare(a, b));
}

/** Which side acts first. Until both sides have rolled, keep a fixed order. */
export function sideOrder(init: Initiative): { sides: Side[]; tie: boolean } {
  const { A, B } = init;
  if (A === null || B === null) return { sides: ["A", "B"], tie: false };
  if (A === B) return { sides: ["A", "B"], tie: true };
  return { sides: A > B ? ["A", "B"] : ["B", "A"], tie: false };
}

/** The side that loses its actions this round. Mutual surprise cancels out. */
export function surprisedSide(surprise: Surprise): Side | null {
  if (surprise.A === surprise.B) return null;
  return surprise.A ? "A" : "B";
}

/**
 * The order combatants are stepped through: everyone acting normally, then
 * everyone who delayed or chose last strike, each subset in initiative order.
 */
export function turnOrder(
  combatants: Combatant[],
  init: Initiative,
  surprise: Surprise = { A: false, B: false },
): Combatant[] {
  const { sides, tie } = sideOrder(init);
  const skipped = surprisedSide(surprise);
  const acting = combatants.filter((c) => c.side !== skipped);

  const inInitiativeOrder = (subset: Combatant[]) =>
    tie
      ? [...subset].sort(comparator(true))
      : sides.flatMap((side) =>
          subset.filter((c) => c.side === side).sort(comparator(false)),
        );

  return [
    ...inInitiativeOrder(acting.filter((c) => !c.delay && !c.lastStrike)),
    ...inInitiativeOrder(acting.filter(isWaiting)),
    ...inInitiativeOrder(acting.filter(strikesLast)),
  ];
}

/**
 * Who takes over when the active combatant drops out of the order: whoever
 * was due next, so the round carries on from the same place. If nobody was
 * left to act it falls back to the one before, never restarting the round.
 */
export function successor(
  previousOrder: string[],
  activeId: string,
  remaining: string[],
): string | null {
  const index = previousOrder.indexOf(activeId);
  if (index === -1) return null;
  const stillHere = (id: string) => remaining.includes(id);
  return (
    previousOrder.slice(index + 1).find(stillHere) ??
    previousOrder.slice(0, index).reverse().find(stillHere) ??
    null
  );
}

/**
 * The next active combatant. Returns "end" when stepping past the last one,
 * and null when stepping back before the first.
 */
export function step(
  order: string[],
  activeId: string | null,
  direction: 1 | -1,
): string | null | "end" {
  if (order.length === 0) return null;
  const index = activeId === null ? -1 : order.indexOf(activeId);
  if (direction === 1) {
    if (index === -1) return order[0];
    return index < order.length - 1 ? order[index + 1] : "end";
  }
  return index > 0 ? order[index - 1] : null;
}
