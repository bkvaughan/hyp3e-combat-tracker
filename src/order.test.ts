import { describe, expect, it } from "vitest";
import { Combatant, sideOrder, step, turnOrder } from "./order";

function c(id: string, side: "A" | "B", action: Combatant["action"]): Combatant {
  return { id, name: id, side, action, visible: true };
}

const fighter = c("fighter", "A", "moveMelee");
const archer = c("archer", "A", "missile");
const mage = c("mage", "A", "magic");
const undecided = c("undecided", "A", null);
const orc = c("orc", "B", "melee");
const shaman = c("shaman", "B", "magic");
const all = [fighter, archer, mage, undecided, orc, shaman];
const ids = (list: Combatant[]) => list.map((x) => x.id);

describe("turnOrder", () => {
  it("puts the winning side first, each side in combat sequence order", () => {
    expect(ids(turnOrder(all, { A: 5, B: 2 }))).toEqual([
      "archer", "mage", "fighter", "undecided", "orc", "shaman",
    ]);
    expect(ids(turnOrder(all, { A: 1, B: 2 }))).toEqual([
      "orc", "shaman", "archer", "mage", "fighter", "undecided",
    ]);
  });

  it("keeps a fixed side order until both sides have rolled", () => {
    expect(sideOrder({ A: null, B: 6 })).toEqual({ sides: ["A", "B"], tie: false });
  });

  it("interleaves both sides by phase on a tie", () => {
    expect(ids(turnOrder(all, { A: 3, B: 3 }))).toEqual([
      "orc", "archer", "mage", "shaman", "fighter", "undecided",
    ]);
  });
});

describe("step", () => {
  const order = ["a", "b", "c"];
  it("starts, advances and ends the round", () => {
    expect(step(order, null, 1)).toBe("a");
    expect(step(order, "a", 1)).toBe("b");
    expect(step(order, "c", 1)).toBe("end");
  });
  it("steps back, and restarts if the active combatant was removed", () => {
    expect(step(order, "b", -1)).toBe("a");
    expect(step(order, "a", -1)).toBe(null);
    expect(step(order, "gone", 1)).toBe("a");
  });
});
