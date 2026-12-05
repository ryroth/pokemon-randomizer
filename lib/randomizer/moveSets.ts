import { requiredMovesPerPokemon } from "@/lib/randomizer/applyExtras";
import { MAX_MOVE_COUNT, MIN_MOVE_COUNT } from "@/lib/randomizer/defaults";

/** A full moveset is four moves, applied together. */
export const FULL_MOVESET_SIZE = 4;

export function usesFullMoveSets(movesPerPokemon: number): boolean {
  return requiredMovesPerPokemon(movesPerPokemon) === FULL_MOVESET_SIZE;
}

/**
 * Groups a generated pool into sets of four, in roll order.
 * Moves that do not fill a set are left out.
 */
export function chunkMoveSets(moveIds: readonly string[]): string[][] {
  return partitionMoveSets(moveIds).sets;
}

export function partitionMoveSets<T>(items: readonly T[]): {
  sets: T[][];
  remainder: T[];
} {
  const sets: T[][] = [];
  for (
    let index = 0;
    index + FULL_MOVESET_SIZE <= items.length;
    index += FULL_MOVESET_SIZE
  ) {
    sets.push(items.slice(index, index + FULL_MOVESET_SIZE));
  }
  return {
    sets,
    remainder: items.slice(sets.length * FULL_MOVESET_SIZE),
  };
}

/** True when the applied slots are this set, in the same order. */
export function sameMoveSet(
  applied: readonly (string | undefined)[],
  moveSet: readonly string[],
): boolean {
  if (moveSet.length !== FULL_MOVESET_SIZE) {
    return false;
  }
  return moveSet.every((id, index) => applied[index] === id);
}

/** Nearest count of 4, 8, or 12. Ties round up. */
export function nearestMoveSetCount(count: number): number {
  if (!Number.isFinite(count)) {
    return MIN_MOVE_COUNT;
  }
  const sets = Math.round(count / FULL_MOVESET_SIZE);
  const snapped = Math.min(MAX_MOVE_COUNT / FULL_MOVESET_SIZE, Math.max(1, sets)) * FULL_MOVESET_SIZE;
  return snapped;
}

/** Next or previous multiple of 4 inside the move-count range. */
export function stepMoveSetCount(count: number, direction: 1 | -1): number {
  if (direction > 0) {
    const next = Math.floor(count / FULL_MOVESET_SIZE) * FULL_MOVESET_SIZE + FULL_MOVESET_SIZE;
    return Math.min(MAX_MOVE_COUNT, Math.max(MIN_MOVE_COUNT, next));
  }
  const previous = Math.ceil(count / FULL_MOVESET_SIZE) * FULL_MOVESET_SIZE - FULL_MOVESET_SIZE;
  return Math.max(MIN_MOVE_COUNT, previous);
}
