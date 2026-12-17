import { describe, expect, it } from "vitest";
import { Combatant, allowsLastStrike, isWaiting, rosterSide, sideOrder, sortSide, step, successor, surprisedSide, turnOrder } from "./order";

function c(
  id: string,
  side: "A" | "B",
  action: Combatant["action"],
  extra: Partial<Combatant> = {},
): Combatant {
  return {
    id,
    name: id,
    side,
    action,
    delay: false,
    acted: false,
    lastStrike: false,
    dx: null,
    note: "",
    condition: "",
    visible: true,
    ...extra,
  };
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

  it("interleaves both sides by phase on a tie when nobody has DX", () => {
    expect(ids(turnOrder(all, { A: 3, B: 3 }))).toEqual([
      "orc", "archer", "mage", "shaman", "fighter", "undecided",
    ]);
  });
});

describe("delay and last strike", () => {
  const chargingFighter = c("fighter", "A", "moveMelee", { lastStrike: true });
  const chargingOrc = c("orc", "B", "moveMelee", { lastStrike: true });
  const goblin = c("goblin", "B", "missile");
  const waitingMage = c("mage", "A", "magic", { delay: true });
  const waitingShaman = c("shaman", "B", "magic", { delay: true });

  it("puts last strikers at the end of the round, in initiative order", () => {
    const order = turnOrder([chargingFighter, archer, chargingOrc, goblin], { A: 2, B: 5 });
    expect(ids(order)).toEqual(["goblin", "archer", "orc", "fighter"]);
  });

  it("brings up delayers nobody called on after the normal order, before last strikers", () => {
    const order = turnOrder(
      [chargingFighter, waitingMage, archer, waitingShaman, goblin],
      { A: 5, B: 2 },
    );
    expect(ids(order)).toEqual(["archer", "goblin", "mage", "shaman", "fighter"]);
  });

  it("drops a delayer from the order once they have been called on", () => {
    const calledOn = { ...waitingMage, acted: true };
    expect(ids(turnOrder([calledOn, archer, goblin], { A: 5, B: 2 }))).toEqual(["archer", "goblin"]);
    expect(isWaiting(waitingMage)).toBe(true);
    expect(isWaiting(calledOn)).toBe(false);
  });

  it("treats a combatant marked both ways as delaying", () => {
    const both = c("both", "A", "moveMelee", { delay: true, lastStrike: true });
    expect(ids(turnOrder([both, chargingFighter], { A: 5, B: 2 }))).toEqual(["both", "fighter"]);
  });

  it("shows delayers below the normal order and last strikers at the bottom", () => {
    expect(ids(sortSide([chargingFighter, waitingMage, archer], "A"))).toEqual([
      "archer", "mage", "fighter",
    ]);
  });

  it("offers last strike only for moving attacks", () => {
    expect(allowsLastStrike("moveMelee")).toBe(true);
    expect(allowsLastStrike("moveMissile")).toBe(true);
    expect(allowsLastStrike("melee")).toBe(false);
    expect(allowsLastStrike("moveMagic")).toBe(false);
  });
});

describe("rosterSide", () => {
  it("lists a side by name whatever has been declared", () => {
    const waiting = c("archer", "A", "missile", { delay: true, dx: 3 });
    expect(ids(rosterSide([mage, fighter, waiting, orc, undecided], "A"))).toEqual([
      "archer", "fighter", "mage", "undecided",
    ]);
  });
});

describe("dexterity", () => {
  const quick = c("quick", "A", "melee", { dx: 16 });
  const slow = c("slow", "A", "melee", { dx: 8 });
  const caster = c("caster", "A", "magic", { dx: 18 });
  const wolf = c("wolf", "B", "melee", { dx: 12 });
  const zombie = c("zombie", "B", "melee");

  it("orders combatants taking the same action by DX, without overriding the sequence", () => {
    expect(ids(turnOrder([slow, caster, quick], { A: 4, B: 1 }))).toEqual(["quick", "slow", "caster"]);
  });

  it("orders everyone by DX on a tie, regardless of the sequence", () => {
    expect(ids(turnOrder([slow, caster, quick, wolf, zombie], { A: 3, B: 3 }))).toEqual([
      "caster", "quick", "wolf", "slow", "zombie",
    ]);
  });
});

describe("surprise", () => {
  it("skips the surprised side", () => {
    const order = turnOrder(all, { A: 1, B: 6 }, { A: false, B: true });
    expect(ids(order)).toEqual(["archer", "mage", "fighter", "undecided"]);
  });

  it("cancels out when both sides are surprised", () => {
    expect(surprisedSide({ A: true, B: true })).toBe(null);
    expect(turnOrder(all, { A: 1, B: 6 }, { A: true, B: true })).toHaveLength(all.length);
  });
});

describe("successor", () => {
  const order = ["a", "b", "c", "d"];
  it("hands the turn to whoever was due next", () => {
    expect(successor(order, "b", ["a", "c", "d"])).toBe("c");
    expect(successor(order, "b", ["a", "d"])).toBe("d");
  });
  it("falls back to the one before when the last combatant leaves", () => {
    expect(successor(order, "d", ["a", "b", "c"])).toBe("c");
  });
  it("returns null when nobody is left", () => {
    expect(successor(order, "b", [])).toBe(null);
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
