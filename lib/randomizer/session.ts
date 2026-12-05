import { evolutionChoiceAllowed, isValidBattlePokemonId } from "@/lib/data/evolution";
import { requiredFormItemId } from "@/lib/data/formItems";
import type { AbilityRandomizerResult } from "@/lib/randomizer/abilities";
import {
  MOVES_ASSIGNED_PER_POKEMON,
  requiredMovesPerPokemon,
} from "@/lib/randomizer/applyExtras";
import {
  cloneRandomizerConfig,
  DEFAULT_RANDOMIZER_CONFIG,
} from "@/lib/randomizer/defaults";
import {
  canClearExtraPool,
  canOpenRandomizerTab,
  enabledRandomizerSteps,
  firstOpenRandomizerTab,
  isExtraBeforePokemon,
} from "@/lib/randomizer/flow";
import { NONE_ITEM_ID } from "@/lib/randomizer/items";
import type { ItemRandomizerResult } from "@/lib/randomizer/items";
import {
  chunkMoveSets,
  FULL_MOVESET_SIZE,
  sameMoveSet,
} from "@/lib/randomizer/moveSets";
import type { MoveRandomizerResult } from "@/lib/randomizer/moves";
import type { PokemonRandomizerResult } from "@/lib/randomizer/pokemon";
import type { PokemonForm } from "@/lib/types/pokemon";
import type { RandomizerConfig, RandomizerTab } from "@/lib/types/randomizer";
import type {
  PokemonSetDraft,
  PokemonRoll,
  RandomizerSession,
} from "@/lib/types/session";

export function createInitialSession(
  config: RandomizerConfig = DEFAULT_RANDOMIZER_CONFIG,
): RandomizerSession {
  const cloned = cloneRandomizerConfig(config);
  return {
    config: cloned,
    step: "configure",
    tab: firstOpenRandomizerTab(cloned),
    resultPokemonIds: [],
    pokemonRolls: [],
    viewedRollIndex: 0,
    abilityOptions: [],
    moveOptions: [],
    itemOptions: [],
    passedExtras: [],
    draft: {
      moveIds: emptyMoveSlots(),
    },
  };
}

/** Default setup again: no rolls, selections, drafts, or finished set from the last run. */
export function startNextRandomizer(): RandomizerSession {
  return createInitialSession();
}

/**
 * The next Pokémon for a draft team. Filters, enabled steps, and their order stay.
 * The roll, the selection, and the extra pools start over.
 */
export function nextRollKeepingConfig(session: RandomizerSession): RandomizerSession {
  return createInitialSession(session.config);
}

export function applyPokemonRoll(
  session: RandomizerSession,
  result: Omit<PokemonRandomizerResult, "shinyIds"> & { shinyIds?: readonly string[] },
): RandomizerSession {
  const pokemonIds = result.pokemon.map((form) => form.id);
  const latest: PokemonRoll = {
    seed: result.seed,
    pokemonIds,
    shinyPokemonIds: [...(result.shinyIds ?? [])],
  };
  const pokemonRolls = [latest, ...session.pokemonRolls];
  const selectedPokemonId = selectionStillPresent(session.selectedPokemonId, pokemonRolls)
    ? session.selectedPokemonId
    : undefined;
  const evolvedPokemonId = selectedPokemonId
    ? keptEvolutionId(session, selectedPokemonId)
    : undefined;

  return withExtraState(
    {
      ...session,
      config: cloneRandomizerConfig({ ...session.config, seed: result.seed }),
      step: "results",
      resultPokemonIds: latest.pokemonIds,
      pokemonRolls,
      viewedRollIndex: 0,
      selectedPokemonId,
      evolvedPokemonId,
      editingTeamSlot: undefined,
      buildingDraft: undefined,
      draftLocks: undefined,
      draft: freshTraining(
        {
          ...session.draft,
          pokemonId: evolvedPokemonId,
          moveIds: [...session.draft.moveIds],
        },
        selectedPokemonId ? rolledAsShiny(pokemonRolls, 0, selectedPokemonId) : false,
      ),
    },
    session,
  );
}

export function selectRolledPokemon(
  session: RandomizerSession,
  pokemonId: string,
): RandomizerSession {
  if (!rolledPokemonIds(session).includes(pokemonId)) {
    return session;
  }

  if (
    assignsAbilitiesBeforePokemon(session) &&
    !appliedAbilityIdForPokemon(session, pokemonId)
  ) {
    return session;
  }

  if (!pokemonMeetsMoveApplyRequirement(session, pokemonId)) {
    return session;
  }

  if (
    assignsItemsBeforePokemon(session) &&
    appliedItemIdForPokemon(session, pokemonId) === undefined &&
    !requiredFormItemId(pokemonId)
  ) {
    return session;
  }

  const samePokemon = session.selectedPokemonId === pokemonId && session.evolvedPokemonId === pokemonId;
  return withExtraState(
    {
      ...session,
      selectedPokemonId: pokemonId,
      evolvedPokemonId: pokemonId,
      editingTeamSlot: undefined,
      buildingDraft: undefined,
      draftLocks: undefined,
      draft: samePokemon
        ? {
            ...session.draft,
            pokemonId,
            moveIds: [...session.draft.moveIds],
          }
        : freshTraining(
            {
              ...session.draft,
              pokemonId,
              moveIds: [...session.draft.moveIds],
            },
            isRolledShiny(session, pokemonId),
          ),
    },
    session,
  );
}

export function chooseEvolvedPokemon(
  session: RandomizerSession,
  selected: PokemonForm,
  nextBattlePokemonId: string,
): RandomizerSession {
  if (session.selectedPokemonId !== selected.id) {
    return session;
  }

  if (!isValidBattlePokemonId(selected, nextBattlePokemonId)) {
    return session;
  }

  return withExtraState(
    {
      ...session,
      evolvedPokemonId: nextBattlePokemonId,
      editingTeamSlot: undefined,
      buildingDraft: undefined,
      draftLocks: undefined,
      // The same Pokémon evolving stays shiny if it rolled shiny.
      draft: freshTraining(
        {
          ...session.draft,
          pokemonId: nextBattlePokemonId,
          moveIds: [...session.draft.moveIds],
        },
        isRolledShiny(session, selected.id),
      ),
    },
    session,
  );
}

/**
 * After the Evolution stages filter changes, an evolution the user already chose may sit in a stage
 * that is no longer selected. That choice goes back to the Pokémon that was rolled.
 */
export function resetDisallowedEvolution(
  session: RandomizerSession,
  formById: ReadonlyMap<string, PokemonForm>,
): RandomizerSession {
  const { selectedPokemonId, evolvedPokemonId } = session;
  if (!selectedPokemonId || !evolvedPokemonId || evolvedPokemonId === selectedPokemonId) {
    return session;
  }
  const evolved = formById.get(evolvedPokemonId);
  const selected = formById.get(selectedPokemonId);
  if (!evolved || !selected || evolutionChoiceAllowed(session.config.evolutionStages)) {
    return session;
  }
  return chooseEvolvedPokemon(session, selected, selected.id);
}

export function clearPokemonRolls(session: RandomizerSession): RandomizerSession {
  const keepAbilityPool = assignsAbilitiesBeforePokemon(session);
  const keepMovePool = assignsMovesBeforePokemon(session);
  const keepItemPool = assignsItemsBeforePokemon(session);

  return {
    ...session,
    step: "configure",
    tab: "pokemon",
    resultPokemonIds: [],
    pokemonRolls: [],
    viewedRollIndex: 0,
    selectedPokemonId: undefined,
    evolvedPokemonId: undefined,
    editingTeamSlot: undefined,
    buildingDraft: undefined,
    draftLocks: undefined,
    abilityOptions: keepAbilityPool ? [...session.abilityOptions] : [],
    moveOptions: keepMovePool ? [...session.moveOptions] : [],
    itemOptions: keepItemPool ? [...session.itemOptions] : [],
    draft: freshTraining({
      ...session.draft,
      pokemonId: undefined,
      abilityId: undefined,
      itemId: undefined,
      moveIds: emptyMoveSlots(),
    }),
  };
}

/** Drops a generated ability pool so it can be rolled again. Applied abilities go with it. */
export function clearAbilityPool(session: RandomizerSession): RandomizerSession {
  if (!canClearExtraPool(session, "ability")) {
    return session;
  }

  if (assignsAbilitiesBeforePokemon(session)) {
    return withSelectionMatchingAppliedAbility({
      ...session,
      abilityOptions: [],
      pokemonRolls: session.pokemonRolls.map((roll) =>
        roll.appliedAbilityIds ? { ...roll, appliedAbilityIds: undefined } : roll,
      ),
      draft: withDraftAbility(session.draft, undefined),
    });
  }

  return {
    ...session,
    abilityOptions: [],
    draft: withDraftAbility(session.draft, undefined),
  };
}

/** Drops a generated move pool so it can be rolled again. Applied moves go with it. */
export function clearMovePool(session: RandomizerSession): RandomizerSession {
  if (!canClearExtraPool(session, "move")) {
    return session;
  }

  if (assignsMovesBeforePokemon(session)) {
    return withSelectionMatchingAppliedMoves({
      ...session,
      moveOptions: [],
      pokemonRolls: session.pokemonRolls.map((roll) =>
        roll.appliedMoveIds ? { ...roll, appliedMoveIds: undefined } : roll,
      ),
      draft: withDraftMoves(session.draft, emptyMoveSlots()),
    });
  }

  return {
    ...session,
    moveOptions: [],
    draft: withDraftMoves(session.draft, emptyMoveSlots()),
  };
}

/** Drops a generated item pool so it can be rolled again. Applied items go with it. */
export function clearItemPool(session: RandomizerSession): RandomizerSession {
  if (!canClearExtraPool(session, "item")) {
    return session;
  }

  if (assignsItemsBeforePokemon(session)) {
    return withRequiredFormItem(
      withSelectionMatchingAppliedItem({
        ...session,
        itemOptions: [],
        pokemonRolls: session.pokemonRolls.map((roll) =>
          roll.appliedItemIds ? { ...roll, appliedItemIds: undefined } : roll,
        ),
        draft: withDraftItem(session.draft, undefined),
      }),
    );
  }

  return withRequiredFormItem({
    ...session,
    itemOptions: [],
    draft: withDraftItem(session.draft, undefined),
  });
}

export function applyAbilityRoll(
  session: RandomizerSession,
  result: AbilityRandomizerResult,
  forPokemonId?: string,
): RandomizerSession {
  if (assignsAbilitiesBeforePokemon(session) && session.abilityOptions.length > 0) {
    return session;
  }

  const abilityOptions = result.abilities.map((ability) => ability.id);

  if (assignsAbilitiesBeforePokemon(session)) {
    const pokemonRolls = session.pokemonRolls.map((roll) =>
      pruneAppliedAbilities(roll, abilityOptions),
    );
    const next: RandomizerSession = {
      ...session,
      abilityOptions,
      pokemonRolls,
    };
    return withSelectionMatchingAppliedAbility(next);
  }

  if (battlePokemonId(session) !== forPokemonId) {
    return session;
  }

  return {
    ...session,
    abilityOptions,
    draft: withDraftAbility(session.draft, keptAbilityId(session.draft.abilityId, abilityOptions)),
  };
}

export function selectRolledAbility(
  session: RandomizerSession,
  abilityId: string,
): RandomizerSession {
  if (!session.abilityOptions.includes(abilityId)) {
    return session;
  }

  return {
    ...session,
    draft: withDraftAbility(session.draft, abilityId),
  };
}

export function applyItemRoll(
  session: RandomizerSession,
  result: ItemRandomizerResult,
  forPokemonId?: string,
): RandomizerSession {
  if (
    !assignsItemsBeforePokemon(session) &&
    requiredFormItemId(battlePokemonId(session))
  ) {
    return session;
  }

  if (assignsItemsBeforePokemon(session) && session.itemOptions.length > 0) {
    return session;
  }

  const itemOptions = result.items.map((item) => item.id);

  if (assignsItemsBeforePokemon(session)) {
    const pokemonRolls = session.pokemonRolls.map((roll) =>
      pruneAppliedItems(roll, itemOptions),
    );
    const next: RandomizerSession = {
      ...session,
      itemOptions,
      pokemonRolls,
    };
    return withSelectionMatchingAppliedItem(next);
  }

  if (battlePokemonId(session) !== forPokemonId) {
    return session;
  }

  return {
    ...session,
    itemOptions,
    draft: withDraftItem(session.draft, keptItemId(session.draft.itemId, itemOptions)),
  };
}

export function selectRolledItem(
  session: RandomizerSession,
  itemId: string | null,
): RandomizerSession {
  if (requiredFormItemId(battlePokemonId(session))) {
    return session;
  }
  if (assignsItemsBeforePokemon(session)) {
    return session;
  }
  if (itemId === NONE_ITEM_ID) {
    return {
      ...session,
      draft: withDraftItem(session.draft, NONE_ITEM_ID),
    };
  }
  if (!session.itemOptions.includes(itemId)) {
    return session;
  }

  return {
    ...session,
    draft: withDraftItem(session.draft, itemId),
  };
}

export function applyMoveRoll(
  session: RandomizerSession,
  result: MoveRandomizerResult,
  forPokemonId?: string,
): RandomizerSession {
  if (assignsMovesBeforePokemon(session) && session.moveOptions.length > 0) {
    return session;
  }

  const moveOptions = result.moves.map((move) => move.id);

  if (assignsMovesBeforePokemon(session)) {
    const pokemonRolls = session.pokemonRolls.map((roll) =>
      pruneAppliedMoves(roll, moveOptions),
    );
    return syncDraftMovesFromSelection({
      ...session,
      moveOptions,
      pokemonRolls,
    });
  }

  if (battlePokemonId(session) !== forPokemonId) {
    return session;
  }

  return {
    ...session,
    moveOptions,
    draft: withDraftMoves(
      session.draft,
      padMoveSlots(session.draft.moveIds).map((id) =>
        id && moveOptions.includes(id) ? id : undefined,
      ),
    ),
  };
}

export function selectRolledMove(
  session: RandomizerSession,
  moveId: string,
): RandomizerSession {
  if (assignsMovesBeforePokemon(session)) {
    return session;
  }
  if (!session.moveOptions.includes(moveId)) {
    return session;
  }

  const current = padMoveSlots(session.draft.moveIds);
  const existingIndex = current.indexOf(moveId);
  if (existingIndex !== -1) {
    current[existingIndex] = undefined;
    return {
      ...session,
      draft: withDraftMoves(session.draft, current),
    };
  }

  const emptyIndex = current.findIndex((id) => !id);
  if (emptyIndex === -1) {
    return session;
  }

  current[emptyIndex] = moveId;
  return {
    ...session,
    draft: withDraftMoves(session.draft, current),
  };
}

export function openRandomizerTab(
  session: RandomizerSession,
  tab: RandomizerTab,
): RandomizerSession {
  if (!canOpenRandomizerTab(session, tab) || session.tab === tab) {
    return session;
  }

  return {
    ...passReachedRandomizer(session, tab),
    tab,
  };
}

/**
 * Records ability, move, and item steps the user has moved past.
 * The furthest of the current tab and `destination` counts. `"builder"` is after every step.
 */
export function passReachedRandomizer(
  session: RandomizerSession,
  destination: RandomizerTab | "builder",
): RandomizerSession {
  const order = enabledRandomizerSteps(session.config);
  const currentIndex = order.indexOf(session.tab);
  const destinationIndex = destination === "builder" ? order.length : order.indexOf(destination);
  const reached = Math.max(currentIndex, destinationIndex);
  if (reached <= 0) {
    return session;
  }

  const passed = new Set(session.passedExtras ?? []);
  let changed = false;
  for (const step of order.slice(0, reached)) {
    if (step === "pokemon" || passed.has(step)) {
      continue;
    }
    passed.add(step);
    changed = true;
  }
  if (!changed) {
    return session;
  }

  return { ...session, passedExtras: [...passed] };
}

export function syncRandomizerTab(session: RandomizerSession): RandomizerSession {
  if (canOpenRandomizerTab(session, session.tab)) {
    return session;
  }

  return {
    ...session,
    tab: firstOpenRandomizerTab(session.config),
  };
}

/**
 * Applies a config change. When the change puts a different randomizer first (reordering the
 * steps, or turning one on or off), the session moves to that first step so the user starts there
 * without an extra click.
 */
export function applySessionConfig(
  session: RandomizerSession,
  config: RandomizerConfig,
): RandomizerSession {
  const firstBefore = firstOpenRandomizerTab(session.config);
  const firstAfter = firstOpenRandomizerTab(config);
  const next = syncRandomizerTab(
    withSelectionMatchingAppliedMoves(
      trimAppliedMoveSlots({
        ...session,
        config,
      }),
    ),
  );
  return firstBefore === firstAfter ? next : { ...next, tab: firstAfter };
}

export function showPreviousPokemonRoll(session: RandomizerSession): RandomizerSession {
  const viewedRollIndex = clampViewedRollIndex(session);
  if (viewedRollIndex >= session.pokemonRolls.length - 1) {
    return session;
  }

  return {
    ...session,
    viewedRollIndex: viewedRollIndex + 1,
  };
}

export function showNextPokemonRoll(session: RandomizerSession): RandomizerSession {
  const viewedRollIndex = clampViewedRollIndex(session);
  if (viewedRollIndex <= 0) {
    return session;
  }

  return {
    ...session,
    viewedRollIndex: viewedRollIndex - 1,
  };
}

export function rolledPokemonIds(session: RandomizerSession): string[] {
  if (session.pokemonRolls.length > 0) {
    return session.pokemonRolls.flatMap((roll) => roll.pokemonIds);
  }

  return session.resultPokemonIds;
}

export function viewedPokemonRoll(session: RandomizerSession): PokemonRoll | undefined {
  return session.pokemonRolls[clampViewedRollIndex(session)];
}

/** Did this Pokémon roll shiny? Looks at the viewed roll first, then any other roll that has it. */
export function isRolledShiny(session: RandomizerSession, pokemonId: string): boolean {
  return rolledAsShiny(session.pokemonRolls, clampViewedRollIndex(session), pokemonId);
}

function rolledAsShiny(
  rolls: readonly PokemonRoll[],
  viewedIndex: number,
  pokemonId: string,
): boolean {
  const viewed = rolls[viewedIndex];
  const roll = viewed?.pokemonIds.includes(pokemonId)
    ? viewed
    : rolls.find((candidate) => candidate.pokemonIds.includes(pokemonId));
  return roll?.shinyPokemonIds?.includes(pokemonId) ?? false;
}

/** The replacement rolls its own shiny chance. Pass whether it came up shiny. */
export function replaceRolledPokemon(
  session: RandomizerSession,
  previousId: string,
  nextId: string,
  nextIsShiny = false,
): RandomizerSession {
  if (previousId === nextId) {
    return session;
  }

  const viewedIndex = clampViewedRollIndex(session);
  const roll = session.pokemonRolls[viewedIndex];
  if (!roll) {
    return session;
  }

  const slot = roll.pokemonIds.indexOf(previousId);
  if (slot === -1 || roll.pokemonIds.includes(nextId)) {
    return session;
  }

  const pokemonIds = [...roll.pokemonIds];
  pokemonIds[slot] = nextId;
  const pokemonRolls = [...session.pokemonRolls];
  const shinyPokemonIds = (roll.shinyPokemonIds ?? []).filter((id) => id !== previousId);
  if (nextIsShiny) {
    shinyPokemonIds.push(nextId);
  }
  pokemonRolls[viewedIndex] = { ...roll, pokemonIds, shinyPokemonIds };

  const next: RandomizerSession = {
    ...session,
    pokemonRolls,
    resultPokemonIds: viewedIndex === 0 ? pokemonIds : session.resultPokemonIds,
  };

  if (session.selectedPokemonId !== previousId) {
    return next;
  }

  return selectRolledPokemon(next, nextId);
}

export function replaceRolledAbility(
  session: RandomizerSession,
  previousId: string,
  nextId: string,
): RandomizerSession {
  if (
    previousId === nextId ||
    !session.abilityOptions.includes(previousId) ||
    session.abilityOptions.includes(nextId)
  ) {
    return session;
  }

  const abilityOptions = session.abilityOptions.map((id) => (id === previousId ? nextId : id));
  const pokemonRolls = session.pokemonRolls.map((roll) => {
    if (!roll.appliedAbilityIds) {
      return roll;
    }
    return {
      ...roll,
      appliedAbilityIds: roll.appliedAbilityIds.map((id) => (id === previousId ? nextId : id)),
    };
  });

  return {
    ...session,
    abilityOptions,
    pokemonRolls,
    draft: withDraftAbility(
      session.draft,
      session.draft.abilityId === previousId ? nextId : session.draft.abilityId,
    ),
  };
}

export function replaceRolledMove(
  session: RandomizerSession,
  previousId: string,
  nextId: string,
): RandomizerSession {
  if (
    previousId === nextId ||
    !session.moveOptions.includes(previousId) ||
    session.moveOptions.includes(nextId)
  ) {
    return session;
  }

  const moveOptions = session.moveOptions.map((id) => (id === previousId ? nextId : id));
  const pokemonRolls = session.pokemonRolls.map((roll) => {
    if (!roll.appliedMoveIds) {
      return roll;
    }
    return {
      ...roll,
      appliedMoveIds: roll.appliedMoveIds.map((slots) =>
        padMoveSlots(slots).map((id) => (id === previousId ? nextId : id)),
      ),
    };
  });

  return {
    ...session,
    moveOptions,
    pokemonRolls,
    draft: withDraftMoves(
      session.draft,
      padMoveSlots(session.draft.moveIds).map((id) => (id === previousId ? nextId : id)),
    ),
  };
}

export function replaceRolledItem(
  session: RandomizerSession,
  previousId: string,
  nextId: string,
): RandomizerSession {
  if (
    previousId === nextId ||
    !session.itemOptions.includes(previousId) ||
    session.itemOptions.includes(nextId)
  ) {
    return session;
  }

  const itemOptions = session.itemOptions.map((id) => (id === previousId ? nextId : id));
  const pokemonRolls = session.pokemonRolls.map((roll) => {
    if (!roll.appliedItemIds) {
      return roll;
    }
    return {
      ...roll,
      appliedItemIds: roll.appliedItemIds.map((id) => (id === previousId ? nextId : id)),
    };
  });

  return {
    ...session,
    itemOptions,
    pokemonRolls,
    draft: withDraftItem(
      session.draft,
      session.draft.itemId === previousId ? nextId : session.draft.itemId,
    ),
  };
}

export function clampViewedRollIndex(session: RandomizerSession): number {
  if (session.pokemonRolls.length === 0) {
    return 0;
  }

  return Math.min(Math.max(session.viewedRollIndex, 0), session.pokemonRolls.length - 1);
}

export function battlePokemonId(session: RandomizerSession): string | undefined {
  return session.evolvedPokemonId ?? session.selectedPokemonId;
}

export function appliedAbilityIdForPokemon(
  session: RandomizerSession,
  pokemonId: string | undefined,
): string | undefined {
  if (!pokemonId) {
    return undefined;
  }

  for (const roll of session.pokemonRolls) {
    const index = roll.pokemonIds.indexOf(pokemonId);
    if (index === -1) {
      continue;
    }
    return roll.appliedAbilityIds?.[index];
  }

  return undefined;
}

export function appliedItemIdForPokemon(
  session: RandomizerSession,
  pokemonId: string | undefined,
): string | null | undefined {
  if (!pokemonId) {
    return undefined;
  }

  for (const roll of session.pokemonRolls) {
    const index = roll.pokemonIds.indexOf(pokemonId);
    if (index === -1) {
      continue;
    }
    return roll.appliedItemIds?.[index];
  }

  return undefined;
}

export function appliedMoveIdsForPokemon(
  session: RandomizerSession,
  pokemonId: string | undefined,
): Array<string | undefined> {
  if (!pokemonId) {
    return emptyMoveSlots();
  }

  for (const roll of session.pokemonRolls) {
    const index = roll.pokemonIds.indexOf(pokemonId);
    if (index === -1) {
      continue;
    }
    return padMoveSlots(roll.appliedMoveIds?.[index]);
  }

  return emptyMoveSlots();
}

export function applyAbilityToRolledPokemon(
  session: RandomizerSession,
  pokemonId: string,
  abilityId: string | undefined,
): RandomizerSession {
  if (!assignsAbilitiesBeforePokemon(session)) {
    return session;
  }
  if (abilityId && !session.abilityOptions.includes(abilityId)) {
    return session;
  }
  if (!rolledPokemonIds(session).includes(pokemonId)) {
    return session;
  }

  const pokemonRolls = session.pokemonRolls.map((roll) => {
    const index = roll.pokemonIds.indexOf(pokemonId);
    if (index === -1) {
      return roll;
    }

    const appliedAbilityIds = appliedAbilitySlots(roll);
    if (abilityId) {
      for (let slot = 0; slot < appliedAbilityIds.length; slot += 1) {
        if (appliedAbilityIds[slot] === abilityId) {
          appliedAbilityIds[slot] = undefined;
        }
      }
    }
    appliedAbilityIds[index] = abilityId;
    return { ...roll, appliedAbilityIds };
  });

  return withItemState(
    withMoveState(
      withSelectionMatchingAppliedAbility({
        ...session,
        pokemonRolls,
      }),
      session,
    ),
    session,
  );
}

export function applyMoveToRolledPokemon(
  session: RandomizerSession,
  pokemonId: string,
  slotIndex: number,
  moveId: string | undefined,
): RandomizerSession {
  if (!assignsMovesBeforePokemon(session) || assignsFullMoveSets(session)) {
    return session;
  }
  if (slotIndex < 0 || slotIndex >= moveApplyLimit(session)) {
    return session;
  }
  if (moveId && !session.moveOptions.includes(moveId)) {
    return session;
  }
  if (!rolledPokemonIds(session).includes(pokemonId)) {
    return session;
  }

  const pokemonRolls = session.pokemonRolls.map((roll) => {
    const pokemonIndex = roll.pokemonIds.indexOf(pokemonId);
    if (pokemonIndex === -1) {
      return roll;
    }

    const appliedMoveIds = appliedMoveSlots(roll);
    if (moveId) {
      for (const slots of appliedMoveIds) {
        for (let slot = 0; slot < slots.length; slot += 1) {
          if (slots[slot] === moveId) {
            slots[slot] = undefined;
          }
        }
      }
    }
    const currentSlots = padMoveSlots(appliedMoveIds[pokemonIndex]);
    currentSlots[slotIndex] = moveId;
    appliedMoveIds[pokemonIndex] = currentSlots;
    return { ...roll, appliedMoveIds };
  });

  return withItemState(
    withSelectionMatchingAppliedMoves({
      ...session,
      pokemonRolls,
    }),
    session,
  );
}

/**
 * Applies one generated set of four moves, or clears that Pokémon's moves.
 * The set has to be one of the groups of four in roll order. Those four moves
 * stay together, and a move in the set comes off any other Pokémon in the roll.
 */
export function applyMoveSetToRolledPokemon(
  session: RandomizerSession,
  pokemonId: string,
  moveIds: readonly string[] | undefined,
): RandomizerSession {
  if (!assignsFullMoveSets(session) || !rolledPokemonIds(session).includes(pokemonId)) {
    return session;
  }

  const sets = chunkMoveSets(session.moveOptions);
  if (moveIds && !sets.some((set) => sameMoveSet(moveIds, set))) {
    return session;
  }

  const current = appliedMoveIdsForPokemon(session, pokemonId);
  if (moveIds) {
    if (sameMoveSet(current, moveIds)) {
      return session;
    }
  } else if (filledMoveCount(current) === 0) {
    return session;
  }

  const claimed = new Set(moveIds ?? []);
  const pokemonRolls = session.pokemonRolls.map((roll) => {
    const pokemonIndex = roll.pokemonIds.indexOf(pokemonId);
    if (pokemonIndex === -1) {
      return roll;
    }

    const appliedMoveIds = appliedMoveSlots(roll);
    if (moveIds) {
      for (const slots of appliedMoveIds) {
        for (let slot = 0; slot < slots.length; slot += 1) {
          const id = slots[slot];
          if (id && claimed.has(id)) {
            slots[slot] = undefined;
          }
        }
      }
    }
    appliedMoveIds[pokemonIndex] = moveIds ? [...moveIds] : emptyMoveSlots();
    return { ...roll, appliedMoveIds };
  });

  return withItemState(
    withSelectionMatchingAppliedMoves({
      ...session,
      pokemonRolls,
    }),
    session,
  );
}

/** Sets of four this Pokémon can take. A set already on another Pokémon is left out. */
export function moveSetChoicesForPokemon(
  session: RandomizerSession,
  pokemonId: string,
): string[][] {
  if (!assignsFullMoveSets(session) || !rolledPokemonIds(session).includes(pokemonId)) {
    return [];
  }

  const currentIds = new Set(
    appliedMoveIdsForPokemon(session, pokemonId).filter((id): id is string => Boolean(id)),
  );
  const usedElsewhere = new Set(
    appliedMoveIdsOnSameRoll(session, pokemonId).filter((id) => !currentIds.has(id)),
  );
  return chunkMoveSets(session.moveOptions).filter((set) =>
    set.every((id) => !usedElsewhere.has(id)),
  );
}

export function applyItemToRolledPokemon(
  session: RandomizerSession,
  pokemonId: string,
  itemId: string | null | undefined,
): RandomizerSession {
  if (!assignsItemsBeforePokemon(session)) {
    return session;
  }
  if (itemId && !session.itemOptions.includes(itemId)) {
    return session;
  }
  if (!rolledPokemonIds(session).includes(pokemonId)) {
    return session;
  }

  const pokemonRolls = session.pokemonRolls.map((roll) => {
    const index = roll.pokemonIds.indexOf(pokemonId);
    if (index === -1) {
      return roll;
    }

    const appliedItemIds = appliedItemSlots(roll);
    if (itemId) {
      for (let slot = 0; slot < appliedItemIds.length; slot += 1) {
        if (appliedItemIds[slot] === itemId) {
          appliedItemIds[slot] = undefined;
        }
      }
    }
    appliedItemIds[index] = itemId;
    return { ...roll, appliedItemIds };
  });

  return withMoveState(
    withAbilityState(
      withSelectionMatchingAppliedItem({
        ...session,
        pokemonRolls,
      }),
      session,
    ),
    session,
  );
}

export function abilityChoicesForPokemon(
  session: RandomizerSession,
  pokemonId: string,
): string[] {
  const current = appliedAbilityIdForPokemon(session, pokemonId);
  const used = new Set(
    appliedAbilityIdsOnSameRoll(session, pokemonId).filter((id) => id !== current),
  );
  return session.abilityOptions.filter((id) => !used.has(id));
}

export function moveChoicesForPokemon(
  session: RandomizerSession,
  pokemonId: string,
  slotIndex: number,
): string[] {
  const current = appliedMoveIdsForPokemon(session, pokemonId)[slotIndex];
  const used = new Set(
    appliedMoveIdsOnSameRoll(session, pokemonId).filter((id) => id !== current),
  );
  return session.moveOptions.filter((id) => !used.has(id));
}

export function itemChoicesForPokemon(
  session: RandomizerSession,
  pokemonId: string,
): string[] {
  const current = appliedItemIdForPokemon(session, pokemonId);
  const used = new Set(
    appliedItemIdsOnSameRoll(session, pokemonId).filter((id) => id !== current),
  );
  return session.itemOptions.filter((id) => !used.has(id));
}

export function unassignedAbilityIds(session: RandomizerSession): string[] {
  const roll = viewedPokemonRoll(session);
  const used = new Set(
    (roll?.appliedAbilityIds ?? []).filter((id): id is string => Boolean(id)),
  );
  return session.abilityOptions.filter((id) => !used.has(id));
}

export function unassignedMoveIds(session: RandomizerSession): string[] {
  const roll = viewedPokemonRoll(session);
  const used = new Set(
    (roll?.appliedMoveIds ?? []).flat().filter((id): id is string => Boolean(id)),
  );
  return session.moveOptions.filter((id) => !used.has(id));
}

export function unassignedItemIds(session: RandomizerSession): string[] {
  const roll = viewedPokemonRoll(session);
  const used = new Set(
    (roll?.appliedItemIds ?? []).filter((id): id is string => typeof id === "string"),
  );
  return session.itemOptions.filter((id) => !used.has(id));
}

export function filledMoveCount(moveIds: readonly (string | undefined)[]): number {
  return moveIds.filter((id): id is string => Boolean(id)).length;
}

function withExtraState(
  next: RandomizerSession,
  previous: RandomizerSession,
): RandomizerSession {
  return withItemState(withMoveState(withAbilityState(next, previous), previous), previous);
}

function withAbilityState(
  next: RandomizerSession,
  previous: RandomizerSession,
): RandomizerSession {
  if (assignsAbilitiesBeforePokemon(next)) {
    const samePick = next.selectedPokemonId === previous.selectedPokemonId;
    const abilityId =
      samePick && previous.draft.abilityId
        ? previous.draft.abilityId
        : appliedAbilityIdForPokemon(next, next.selectedPokemonId);

    return {
      ...next,
      abilityOptions: [...previous.abilityOptions],
      draft: withDraftAbility(next.draft, abilityId),
    };
  }

  const sameBattle = sameBattlePokemon(next, previous);
  if (!next.config.randomizeAbilities) {
    return {
      ...next,
      abilityOptions: [...previous.abilityOptions],
      draft: withDraftAbility(next.draft, sameBattle ? previous.draft.abilityId : undefined),
    };
  }

  return {
    ...next,
    abilityOptions: sameBattle ? previous.abilityOptions : [],
    draft: withDraftAbility(next.draft, sameBattle ? previous.draft.abilityId : undefined),
  };
}

function withMoveState(
  next: RandomizerSession,
  previous: RandomizerSession,
): RandomizerSession {
  if (assignsMovesBeforePokemon(next)) {
    const samePick = next.selectedPokemonId === previous.selectedPokemonId;
    const moveIds =
      samePick && filledMoveCount(previous.draft.moveIds) > 0
        ? padMoveSlots(previous.draft.moveIds)
        : appliedMoveIdsForPokemon(next, next.selectedPokemonId);

    return {
      ...next,
      moveOptions: [...previous.moveOptions],
      draft: withDraftMoves(next.draft, moveIds),
    };
  }

  const sameBattle = sameBattlePokemon(next, previous);
  if (!next.config.randomizeMoves) {
    return {
      ...next,
      moveOptions: [...previous.moveOptions],
      draft: withDraftMoves(next.draft, sameBattle ? previous.draft.moveIds : emptyMoveSlots()),
    };
  }

  return {
    ...next,
    moveOptions: sameBattle ? previous.moveOptions : [],
    draft: withDraftMoves(next.draft, sameBattle ? previous.draft.moveIds : emptyMoveSlots()),
  };
}

function withItemState(
  next: RandomizerSession,
  previous: RandomizerSession,
): RandomizerSession {
  if (assignsItemsBeforePokemon(next)) {
    const samePick = next.selectedPokemonId === previous.selectedPokemonId;
    const itemId =
      samePick && previous.draft.itemId !== undefined
        ? previous.draft.itemId
        : appliedItemIdForPokemon(next, next.selectedPokemonId);

    return withRequiredFormItem({
      ...next,
      itemOptions: [...previous.itemOptions],
      draft: withDraftItem(next.draft, itemId),
    });
  }

  const sameBattle = sameBattlePokemon(next, previous);
  if (!next.config.randomizeItems) {
    return withRequiredFormItem({
      ...next,
      itemOptions: [...previous.itemOptions],
      draft: withDraftItem(next.draft, sameBattle ? previous.draft.itemId : undefined),
    });
  }

  return withRequiredFormItem({
    ...next,
    itemOptions: sameBattle ? previous.itemOptions : [],
    draft: withDraftItem(next.draft, sameBattle ? previous.draft.itemId : undefined),
  });
}

/** Puts the form's required item on the draft. The same session comes back when it already holds it. */
export function withRequiredFormItem(session: RandomizerSession): RandomizerSession {
  const itemId = requiredFormItemId(battlePokemonId(session));
  if (!itemId || session.draft.itemId === itemId) {
    return session;
  }
  return {
    ...session,
    draft: withDraftItem(session.draft, itemId),
  };
}

function sameBattlePokemon(next: RandomizerSession, previous: RandomizerSession): boolean {
  const nextId = battlePokemonId(next);
  return Boolean(nextId && nextId === battlePokemonId(previous));
}

function assignsAbilitiesBeforePokemon(session: RandomizerSession): boolean {
  return (
    session.config.randomizeAbilities && isExtraBeforePokemon(session.config, "ability")
  );
}

function assignsMovesBeforePokemon(session: RandomizerSession): boolean {
  return session.config.randomizeMoves && isExtraBeforePokemon(session.config, "move");
}

function assignsFullMoveSets(session: RandomizerSession): boolean {
  return (
    assignsMovesBeforePokemon(session) &&
    requiredMovesPerPokemon(session.config.movesPerPokemon) === FULL_MOVESET_SIZE
  );
}

function assignsItemsBeforePokemon(session: RandomizerSession): boolean {
  return session.config.randomizeItems && isExtraBeforePokemon(session.config, "item");
}

function withSelectionMatchingAppliedAbility(session: RandomizerSession): RandomizerSession {
  const assigned = appliedAbilityIdForPokemon(session, session.selectedPokemonId);
  if (session.selectedPokemonId && !assigned) {
    return {
      ...session,
      selectedPokemonId: undefined,
      evolvedPokemonId: undefined,
      draft: {
        ...withDraftAbility(session.draft, undefined),
        pokemonId: undefined,
        itemId: undefined,
      },
    };
  }

  return {
    ...session,
    draft: withDraftAbility(session.draft, assigned),
  };
}

function withSelectionMatchingAppliedMoves(session: RandomizerSession): RandomizerSession {
  if (!assignsMovesBeforePokemon(session) || !session.selectedPokemonId) {
    return session;
  }

  if (pokemonMeetsMoveApplyRequirement(session, session.selectedPokemonId)) {
    return syncDraftMovesFromSelection(session);
  }

  return {
    ...session,
    selectedPokemonId: undefined,
    evolvedPokemonId: undefined,
    draft: {
      ...withDraftMoves(session.draft, emptyMoveSlots()),
      pokemonId: undefined,
      abilityId: undefined,
      itemId: undefined,
    },
  };
}

function withSelectionMatchingAppliedItem(session: RandomizerSession): RandomizerSession {
  const assigned = appliedItemIdForPokemon(session, session.selectedPokemonId);
  if (session.selectedPokemonId && assigned === undefined) {
    return {
      ...session,
      selectedPokemonId: undefined,
      evolvedPokemonId: undefined,
      draft: {
        ...withDraftItem(session.draft, undefined),
        pokemonId: undefined,
      },
    };
  }

  return {
    ...session,
    draft: withDraftItem(session.draft, assigned),
  };
}

function syncDraftMovesFromSelection(session: RandomizerSession): RandomizerSession {
  if (!assignsMovesBeforePokemon(session) || !session.selectedPokemonId) {
    return session;
  }

  return {
    ...session,
    draft: withDraftMoves(
      session.draft,
      appliedMoveIdsForPokemon(session, session.selectedPokemonId),
    ),
  };
}

function trimAppliedMoveSlots(session: RandomizerSession): RandomizerSession {
  if (!assignsMovesBeforePokemon(session)) {
    return session;
  }

  const limit = moveApplyLimit(session);
  const pokemonRolls = session.pokemonRolls.map((roll) => {
    if (!roll.appliedMoveIds) {
      return roll;
    }

    return {
      ...roll,
      appliedMoveIds: appliedMoveSlots(roll).map((slots) =>
        padMoveSlots(slots.map((id, index) => (index < limit ? id : undefined))),
      ),
    };
  });

  return {
    ...session,
    pokemonRolls,
    draft: withDraftMoves(
      session.draft,
      padMoveSlots(session.draft.moveIds).map((id, index) => (index < limit ? id : undefined)),
    ),
  };
}

function pokemonMeetsMoveApplyRequirement(
  session: RandomizerSession,
  pokemonId: string,
): boolean {
  if (!assignsMovesBeforePokemon(session)) {
    return true;
  }

  return filledMoveCount(appliedMoveIdsForPokemon(session, pokemonId)) >= moveApplyLimit(session);
}

function moveApplyLimit(session: RandomizerSession): number {
  return requiredMovesPerPokemon(session.config.movesPerPokemon);
}

function pruneAppliedAbilities(
  roll: PokemonRoll,
  abilityOptions: readonly string[],
): PokemonRoll {
  if (!roll.appliedAbilityIds) {
    return roll;
  }

  return {
    ...roll,
    appliedAbilityIds: roll.appliedAbilityIds.map((id) =>
      id && abilityOptions.includes(id) ? id : undefined,
    ),
  };
}

function pruneAppliedItems(roll: PokemonRoll, itemOptions: readonly string[]): PokemonRoll {
  if (!roll.appliedItemIds) {
    return roll;
  }

  return {
    ...roll,
    appliedItemIds: roll.appliedItemIds.map((id) =>
      id === NONE_ITEM_ID ? NONE_ITEM_ID : id && itemOptions.includes(id) ? id : undefined,
    ),
  };
}

function pruneAppliedMoves(roll: PokemonRoll, moveOptions: readonly string[]): PokemonRoll {
  if (!roll.appliedMoveIds) {
    return roll;
  }

  return {
    ...roll,
    appliedMoveIds: appliedMoveSlots(roll).map((slots) =>
      slots.map((id) => (id && moveOptions.includes(id) ? id : undefined)),
    ),
  };
}

function appliedAbilitySlots(roll: PokemonRoll): Array<string | undefined> {
  return roll.pokemonIds.map((_, index) => roll.appliedAbilityIds?.[index]);
}

function appliedItemSlots(roll: PokemonRoll): Array<string | null | undefined> {
  return roll.pokemonIds.map((_, index) => roll.appliedItemIds?.[index]);
}

function appliedMoveSlots(roll: PokemonRoll): Array<Array<string | undefined>> {
  return roll.pokemonIds.map((_, index) => padMoveSlots(roll.appliedMoveIds?.[index]));
}

function appliedAbilityIdsOnSameRoll(
  session: RandomizerSession,
  pokemonId: string,
): Array<string | undefined> {
  for (const roll of session.pokemonRolls) {
    if (roll.pokemonIds.includes(pokemonId)) {
      return appliedAbilitySlots(roll);
    }
  }
  return [];
}

function appliedItemIdsOnSameRoll(
  session: RandomizerSession,
  pokemonId: string,
): Array<string | null | undefined> {
  for (const roll of session.pokemonRolls) {
    if (roll.pokemonIds.includes(pokemonId)) {
      return appliedItemSlots(roll);
    }
  }
  return [];
}

function appliedMoveIdsOnSameRoll(session: RandomizerSession, pokemonId: string): string[] {
  for (const roll of session.pokemonRolls) {
    if (roll.pokemonIds.includes(pokemonId)) {
      return appliedMoveSlots(roll)
        .flat()
        .filter((id): id is string => Boolean(id));
    }
  }
  return [];
}

/**
 * What belongs to one Pokémon's build and must not carry over to the next: EVs, Nature, Tera type,
 * gender, shiny, and nickname. Shiny starts at Yes only when the Pokémon rolled shiny. Otherwise
 * the builder fills in No when it opens.
 */
function freshTraining(draft: PokemonSetDraft, rolledShiny = false): PokemonSetDraft {
  const next = { ...draft };
  delete next.evs;
  delete next.natureId;
  delete next.teraType;
  delete next.gender;
  delete next.shiny;
  delete next.nickname;
  delete next.customTypes;
  delete next.customBaseStats;
  if (rolledShiny) {
    next.shiny = true;
  }
  return next;
}

function withDraftAbility(draft: PokemonSetDraft, abilityId: string | undefined): PokemonSetDraft {
  return {
    ...draft,
    abilityId,
    moveIds: padMoveSlots(draft.moveIds),
  };
}

function withDraftMoves(
  draft: PokemonSetDraft,
  moveIds: readonly (string | undefined)[],
): PokemonSetDraft {
  return {
    ...draft,
    moveIds: padMoveSlots(moveIds),
  };
}

function withDraftItem(
  draft: PokemonSetDraft,
  itemId: string | null | undefined,
): PokemonSetDraft {
  return {
    ...draft,
    itemId,
    moveIds: padMoveSlots(draft.moveIds),
  };
}

function emptyMoveSlots(): Array<string | undefined> {
  return Array.from({ length: MOVES_ASSIGNED_PER_POKEMON }, () => undefined);
}

function padMoveSlots(slots?: readonly (string | undefined)[]): Array<string | undefined> {
  return Array.from({ length: MOVES_ASSIGNED_PER_POKEMON }, (_, index) => slots?.[index]);
}

function keptAbilityId(
  abilityId: string | undefined,
  abilityOptions: readonly string[],
): string | undefined {
  return abilityId && abilityOptions.includes(abilityId) ? abilityId : undefined;
}

function keptItemId(
  itemId: string | null | undefined,
  itemOptions: readonly string[],
): string | null | undefined {
  if (itemId === undefined) {
    return undefined;
  }
  if (itemId === NONE_ITEM_ID) {
    return NONE_ITEM_ID;
  }
  return itemOptions.includes(itemId) ? itemId : undefined;
}

function keptEvolutionId(session: RandomizerSession, selectedPokemonId: string): string {
  if (session.evolvedPokemonId && session.selectedPokemonId === selectedPokemonId) {
    return session.evolvedPokemonId;
  }

  return selectedPokemonId;
}

function selectionStillPresent(
  selectedPokemonId: string | undefined,
  rolls: readonly PokemonRoll[],
): selectedPokemonId is string {
  return Boolean(
    selectedPokemonId && rolls.some((roll) => roll.pokemonIds.includes(selectedPokemonId)),
  );
}
