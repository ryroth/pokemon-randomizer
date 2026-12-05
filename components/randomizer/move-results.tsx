"use client";

import { RerollButton } from "@/components/randomizer/reroll-button";
import { MOVE_GENERATE_STEPS, GenerateButton } from "@/components/randomizer/staged-generate";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatMoveAccuracy, formatMovePower } from "@/lib/data/moveDisplay";
import { MOVES_ASSIGNED_PER_POKEMON } from "@/lib/randomizer/applyExtras";
import { partitionMoveSets } from "@/lib/randomizer/moveSets";
import { filledMoveCount } from "@/lib/randomizer/session";
import { MOVE_CATEGORY_LABELS } from "@/lib/types/catalog-entities";
import type { Move } from "@/lib/types/catalog-entities";
import { TYPE_LABELS } from "@/lib/types/pokemon-type";
import { cn } from "@/lib/utils";

interface MoveResultsProps {
  moves: readonly Move[];
  selectedMoveIds: readonly (string | undefined)[];
  selectable: boolean;
  canGenerate: boolean;
  canClear: boolean;
  errorMessage: string | null;
  onGenerate: () => void;
  onClear: () => void;
  onSelect: (moveId: string) => void;
  onReroll: (moveId: string) => void;
  /** Full movesets are shown as groups of four, in the order they were generated. */
  groupIntoSets?: boolean;
}

export function MoveResults({
  moves,
  selectedMoveIds,
  selectable,
  canGenerate,
  canClear,
  errorMessage,
  onGenerate,
  onClear,
  onSelect,
  onReroll,
  groupIntoSets = false,
}: MoveResultsProps) {
  const selectedCount = filledMoveCount(selectedMoveIds);

  return (
    <section id="moves" aria-label="Move results" className="space-y-4">
      {errorMessage ? (
        <p
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {errorMessage}
        </p>
      ) : null}
      {canGenerate ? (
        <GenerateButton label="Generate moves" steps={MOVE_GENERATE_STEPS} onGenerate={onGenerate} />
      ) : (
        <p className="text-sm text-muted-foreground">
          {canClear
            ? "These moves are already set. Re-roll one to replace it, or clear them to generate again."
            : "These moves are already set. Re-roll one to replace it."}
        </p>
      )}
      {canClear ? (
        <Button type="button" variant="ghost" className="w-fit" onClick={onClear}>
          Clear generated moves
        </Button>
      ) : null}
      {selectable && moves.length > 0 ? (
        <p aria-live="polite" className="text-sm text-muted-foreground">
          {selectedCount} of {MOVES_ASSIGNED_PER_POKEMON} moves selected.
        </p>
      ) : null}
      {moves.length > 0 ? (
        groupIntoSets ? (
          <MoveSetGroups
            moves={moves}
            selectable={selectable}
            selectedMoveIds={selectedMoveIds}
            selectedCount={selectedCount}
            onSelect={onSelect}
            onReroll={onReroll}
          />
        ) : (
          <MoveCardList
            moves={moves}
            label="Generated moves"
            selectable={selectable}
            selectedMoveIds={selectedMoveIds}
            selectedCount={selectedCount}
            status="In this pool"
            onSelect={onSelect}
            onReroll={onReroll}
          />
        )
      ) : null}
    </section>
  );
}

function MoveSetGroups({
  moves,
  selectable,
  selectedMoveIds,
  selectedCount,
  onSelect,
  onReroll,
}: {
  moves: readonly Move[];
  selectable: boolean;
  selectedMoveIds: readonly (string | undefined)[];
  selectedCount: number;
  onSelect: (moveId: string) => void;
  onReroll: (moveId: string) => void;
}) {
  const { sets, remainder } = partitionMoveSets(moves);

  return (
    <div className="space-y-6">
      {sets.map((set, index) => (
        <section key={set.map((move) => move.id).join(":")} aria-label={`Set ${index + 1}`} className="space-y-3">
          <h3 className="text-sm font-medium">Set {index + 1}</h3>
          <MoveCardList
            moves={set}
            label={`Set ${index + 1}`}
            selectable={selectable}
            selectedMoveIds={selectedMoveIds}
            selectedCount={selectedCount}
            status="In this set"
            columns="set"
            onSelect={onSelect}
            onReroll={onReroll}
          />
        </section>
      ))}
      {remainder.length > 0 ? (
        <section aria-label="Moves left out of a set" className="space-y-3">
          <h3 className="text-sm font-medium">Not in a set</h3>
          <p className="text-sm text-muted-foreground">
            These moves do not fill a set of 4, so they cannot be applied to a Pokémon.
          </p>
          <MoveCardList
            moves={remainder}
            label="Moves left out of a set"
            selectable={selectable}
            selectedMoveIds={selectedMoveIds}
            selectedCount={selectedCount}
            status="Not in a set"
            onSelect={onSelect}
            onReroll={onReroll}
          />
        </section>
      ) : null}
    </div>
  );
}

function MoveCardList({
  moves,
  label,
  selectable,
  selectedMoveIds,
  selectedCount,
  status,
  columns = "pool",
  onSelect,
  onReroll,
}: {
  moves: readonly Move[];
  label: string;
  selectable: boolean;
  selectedMoveIds: readonly (string | undefined)[];
  selectedCount: number;
  status: string;
  columns?: "pool" | "set";
  onSelect: (moveId: string) => void;
  onReroll: (moveId: string) => void;
}) {
  return (
    <ul
      aria-label={label}
      className={cn(
        "grid grid-cols-1 gap-4 sm:grid-cols-2",
        columns === "set" ? "xl:grid-cols-4" : "lg:grid-cols-3",
      )}
    >
      {moves.map((move) => {
        const selected = selectable && selectedMoveIds.includes(move.id);
        const canPick = !selectable || selected || selectedCount < MOVES_ASSIGNED_PER_POKEMON;

        return (
          <li key={move.id}>
            <Card
              className={cn(
                "flex h-full flex-col",
                selected && "ring-2 ring-primary ring-offset-2 ring-offset-background",
              )}
            >
              {selectable ? (
                <button
                  type="button"
                  className="flex w-full flex-1 flex-col text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60"
                  aria-pressed={selected}
                  disabled={!canPick}
                  onClick={() => onSelect(move.id)}
                >
                  <MoveCardBody move={move} selected={selected} selectable canPick={canPick} status={status} />
                </button>
              ) : (
                <MoveCardBody move={move} selected={false} selectable={false} canPick status={status} />
              )}
              <RerollButton name={move.name} onClick={() => onReroll(move.id)} />
            </Card>
          </li>
        );
      })}
    </ul>
  );
}

function MoveCardBody({
  move,
  selected,
  selectable,
  canPick,
  status,
}: {
  move: Move;
  selected: boolean;
  selectable: boolean;
  canPick: boolean;
  status: string;
}) {
  return (
    <>
      <CardHeader>
        <CardTitle>
          <h3 className="contents">{move.name}</h3>
        </CardTitle>
        {selectable ? (
          selected ? (
            <p className="text-sm font-medium text-primary">Selected</p>
          ) : canPick ? (
            <p className="text-sm text-muted-foreground">Click to select</p>
          ) : (
            <p className="text-sm text-muted-foreground">Four moves already selected</p>
          )
        ) : (
          <p className="text-sm text-muted-foreground">{status}</p>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="flex flex-wrap gap-1.5">
          <span className="rounded-full border border-border px-2 py-0.5 text-xs">
            {TYPE_LABELS[move.type]}
          </span>
          <span className="rounded-full border border-border px-2 py-0.5 text-xs">
            {MOVE_CATEGORY_LABELS[move.category]}
          </span>
          <span className="rounded-full border border-border px-2 py-0.5 text-xs">
            {formatMovePower(move.power)}
          </span>
          <span className="rounded-full border border-border px-2 py-0.5 text-xs">
            {formatMoveAccuracy(move.accuracy)}
          </span>
        </p>
        {move.description ? (
          <p className="text-sm leading-6 text-muted-foreground">{move.description}</p>
        ) : null}
      </CardContent>
    </>
  );
}
