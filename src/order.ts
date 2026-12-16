export type Side = "A" | "B";
export const SIDES: Side[] = ["A", "B"];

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
  imageUrl?: string;
  visible: boolean;
}

export type Initiative = Record<Side, number | null>;

/** Undeclared combatants sort after every declared action. */
export function phaseRank(action: ActionKey | null): number {
  return action ? ACTIONS.indexOf(action) : ACTIONS.length;
}

function byName(a: Combatant, b: Combatant): number {
  return (
    a.name.localeCompare(b.name, undefined, { numeric: true }) ||
    a.id.localeCompare(b.id)
  );
}

export function sortSide(combatants: Combatant[], side: Side): Combatant[] {
  return combatants
    .filter((c) => c.side === side)
    .sort((a, b) => phaseRank(a.action) - phaseRank(b.action) || byName(a, b));
}

/** Which side acts first. Until both sides have rolled, keep a fixed order. */
export function sideOrder(init: Initiative): { sides: Side[]; tie: boolean } {
  const { A, B } = init;
  if (A === null || B === null) return { sides: ["A", "B"], tie: false };
  if (A === B) return { sides: ["A", "B"], tie: true };
  return { sides: A > B ? ["A", "B"] : ["B", "A"], tie: false };
}

/**
 * The order combatants are stepped through. On a tied roll both sides act
 * simultaneously, so they are interleaved phase by phase.
 */
export function turnOrder(combatants: Combatant[], init: Initiative): Combatant[] {
  const { sides, tie } = sideOrder(init);
  if (tie) {
    return [...combatants].sort(
      (a, b) =>
        phaseRank(a.action) - phaseRank(b.action) ||
        a.side.localeCompare(b.side) ||
        byName(a, b),
    );
  }
  return sides.flatMap((side) => sortSide(combatants, side));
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
