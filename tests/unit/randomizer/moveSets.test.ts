import { describe, expect, it } from "vitest";
import {
  chunkMoveSets,
  nearestMoveSetCount,
  partitionMoveSets,
  sameMoveSet,
  stepMoveSetCount,
  usesFullMoveSets,
} from "@/lib/randomizer/moveSets";

describe("move sets", () => {
  it("groups a pool into sets of four and leaves a short tail out", () => {
    expect(chunkMoveSets(["a", "b", "c", "d", "e", "f", "g", "h", "i"])).toEqual([
      ["a", "b", "c", "d"],
      ["e", "f", "g", "h"],
    ]);
    expect(partitionMoveSets(["a", "b", "c", "d", "e"]).remainder).toEqual(["e"]);
    expect(chunkMoveSets(["a", "b", "c"])).toEqual([]);
  });

  it("matches a set only in roll order", () => {
    expect(sameMoveSet(["a", "b", "c", "d"], ["a", "b", "c", "d"])).toBe(true);
    expect(sameMoveSet(["a", "b", "c", "d"], ["d", "c", "b", "a"])).toBe(false);
    expect(sameMoveSet(["a", "b", "c"], ["a", "b", "c", "d"])).toBe(false);
  });

  it("treats four moves per Pokémon as a full moveset", () => {
    expect(usesFullMoveSets(4)).toBe(true);
    expect(usesFullMoveSets(3)).toBe(false);
    expect(usesFullMoveSets(9)).toBe(true);
  });

  it("steps and snaps counts onto sets of four", () => {
    expect(stepMoveSetCount(8, 1)).toBe(12);
    expect(stepMoveSetCount(8, -1)).toBe(4);
    expect(stepMoveSetCount(4, -1)).toBe(4);
    expect(stepMoveSetCount(12, 1)).toBe(12);
    expect(stepMoveSetCount(6, 1)).toBe(8);
    expect(stepMoveSetCount(6, -1)).toBe(4);
    expect(nearestMoveSetCount(6)).toBe(8);
    expect(nearestMoveSetCount(5)).toBe(4);
    expect(nearestMoveSetCount(10)).toBe(12);
    expect(nearestMoveSetCount(8)).toBe(8);
  });
});
