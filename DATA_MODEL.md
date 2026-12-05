# Data model

The randomizable unit is a **Pokémon form**, not a National Dex species. `venusaur` and `venusaurmega` are two catalog rows that share `speciesId`.

## Catalogs

Stored as generated JSON (`data/generated/catalog.json` after Phase 2):

- `PokemonForm`
- `PokemonSpecies`
- `Ability`
- `Move`
- `Item`
- `Nature`

Every entity keeps both `pokeApiSlug` and `showdownName`. Catalog `id` values are Showdown ids for Pokémon forms, abilities, moves, items, and natures. Species ids are PokéAPI slugs (`raichu` is shared by Kanto and Alolan Raichu).

## Import

`npm run import:data` snapshots PokéAPI over HTTP (cached in `data/cache/pokeapi/`, gitignored) and joins `@pkmn/dex` at import time.

- Pokémon rows start from Showdown teambuilder species (including Past mega/Gmax forms; excluding CAP, LGPE, and cosmetic-only forms).
- PokéAPI supplies dex text, official artwork URLs, evolution chains, gender, baby flags, species color, species body shape, form height and weight, and English ability/move/item flavor plus `effect_entries`. Pokédex cards use the latest unique English flavor (control characters and in-game line breaks collapsed to spaces). Ability, move, and item `description` prefers PokéAPI `short_effect`/`effect` when that text includes numeric mechanics (20%, 1/16, 1.5×), then Showdown `shortDesc`/`desc` when PokéAPI only has flavor (Punk Rock 1.3×). Do not invent multipliers. Do not scrape Pokémon Database, Bulbapedia, or Serebii.
- Showdown `evos` supply `evolutionTargetIds` on each form: later stages in that form's line, excluding Mega, Primal, and Gigantamax. Showdown `eggGroups` are stored on the form.
- Pokédex color and body shape come from the species, so Alolan Raichu uses Raichu's color and shape. Height is PokéAPI decimeters divided by 10 (meters). Weight is hectograms divided by 10 (kilograms). A Mega keeps its own height and weight. A plate, memory, or drive form does not change shape, so it uses the base form's height, weight, egg groups, and cry. Arceus-Bug uses Arceus. Silvally-Fire uses Silvally. Genesect-Burn uses Genesect. A missing value stays null for every other form. Do not invent a color, shape, or measurement.
- Unmatched records are written to `data/generated/join-report.json` instead of being dropped silently. Showdown-only Pokémon stay in the catalog with empty dex/sprite fields. Typical leftovers are plate/drive/Tera/cosmetic forms that PokéAPI stores as form records rather than `/pokemon` varieties.
- Sprites are stored as PokéAPI official-artwork URLs. Images are not vendored.
- The app must not call PokéAPI in the browser. Re-run the importer when source data changes.
- `data/generated/pokemon-art.json` and `data/generated/item-icons.json` come from `npm run import:art`. They fill still artwork and shiny artwork for forms the main import left without any (PokéAPI official-artwork or HOME, then Showdown `home` / `home-shiny`, then the base form) and give held items an icon (PokéAPI, then Serebii). `loadGeneratedCatalog` overlays them onto `sprites.artwork`, `sprites.artworkShiny`, and `Item.iconUrl`. Do not hand-edit them. On screen, a Pokémon is a PokéRogue sprite animation from `data/generated/pokerogue-sprites.json`. These still pictures are the fallback when that atlas is missing. There are no 3D models or GIFs.
- `data/generated/genera.json` is the English PokéAPI genus (`npm run import:genera`). Do not hand-edit it. The recap name plate shows that genus under the species name.
- `data/generated/learnsets.json` (`npm run import:learnsets`) is each form's moves as `moveId:CODES` (L level-up, M TM, E egg, T tutor, V transfer, R form-change). A form with an empty Showdown learnset inherits the form it changes from. Do not hand-edit it. Unown's learnset is Hidden Power.
- `data/generated/form-items.json` (`npm run import:form-items`) maps an Other form or Mega Evolution to the one item it must hold. The builder locks that item until a different Pokémon is selected. A Mega uses its Mega Stone. Mega Rayquaza has no entry. Do not hand-edit it.
- Saved teams are not catalog data. They live in browser `localStorage` under `pokemon-randomizer.teams.v1`.

## Classification

### Evolution stage

Walk the PokéAPI evolution chain:

- depth 0 → `basic` (includes unevolving species and babies)
- depth 1 → `stage1`
- depth 2 or more → `stage2`

Branching lines (Eevee) assign each species its own depth. Alolan Raichu stays stage 2 of the Pichu line; its `generation` is 7 and `formType` is `regional`.

### Form type

- `mega` — Mega Evolutions (available as a filter, off by default)
- `regional` — Alola, Galar, Hisui, Paldea
- `primal` — Primal Kyogre / Groudon
- `gmax` — Gigantamax
- `base` — default form
- `other` — remaining named forms

Dynamax is not a form.

### Special flags

| App flag | Rule |
| --- | --- |
| `isLegendary` | Showdown tag `Restricted Legendary` |
| `isSubLegendary` | Showdown tag `Sub-Legendary` |
| `isMythical` | Showdown `Mythical`, cross-checked with PokéAPI |
| `isParadox` / `isUltraBeast` | Showdown tags |
| `isPseudoLegendary` | Explicit species list: Dragonite, Tyranitar, Salamence, Metagross, Garchomp, Hydreigon, Goodra, Kommo-o, Dragapult, Baxcalibur |

Generation on a form is the **form introduction generation**.

### Item teambuilder category

Each catalog item stores a mechanical `kind` (`held`, `berry`, `mega-stone`, `z-crystal`, `other`) and a Showdown teambuilder `category` used by the Item randomizer:

| Category | Showdown header |
| --- | --- |
| `popular` | Popular Items |
| `items` | Items |
| `pokemon-specific` | Pokémon-Specific Items |
| `usually-useless` | Usually Useless Items |
| `useless` | Useless Items |

Classification follows pokemonshowdown.com's default teambuilder (current-gen singles, not Doubles or Metronome Battle) from the client `build-indexes` script. Species-specific rows use `itemUser` or `megaStone`. Mail and most Gems, which that list hides as Unreleased, are stored as Useless Items. Do not invent a sixth Unreleased filter unless asked.

## Pokémon filters

`filterPokemonForms(pokemon, config)` in `lib/filters` is the only pool builder. It reads `PokemonForm` fields and `RandomizerConfig` filter keys; it does not use raw PokéAPI or Showdown objects.

- Generation, form type, and evolution stage are membership checks.
- Type OR: at least one of the form's types is selected. Type AND: every selected type is on the form.
- Special classifications are independent exclusions. Unchecking legendary does not affect mythicals, and so on.
- Empty generation / type / form-type / evolution-stage selections yield an empty pool.
- Name letter, Pokédex color, body shape, egg group, highest base stat, and lowest base stat follow the same rule: every choice starts selected, and clearing the list matches nothing. Choices inside one list combine with OR. A list that still contains every choice also keeps a form that is missing that field, so the defaults do not shrink the pool. A tie on the highest or lowest stat matches every stat that shares that number.
- One type or two types, and "can still evolve" or "does not evolve further", start at any. "Does not evolve further" is an empty `evolutionTargetIds`, which includes a Basic that never evolves.
- Base stat total, height, and weight are inclusive ranges. A blank side is unused. If the low number is above the high number, the pool is empty and Generate explains that. A Mega uses that form's own total, height, and weight. Height is stored in meters and weight in kilograms. `measurementSystem` only changes how those numbers are shown. It starts as imperial (feet and inches, and pounds). Metric shows meters and kilograms. Reset does not change the system.
- Species is one official English genus from `genera.json`, such as Mouse Pokémon. Blank means any species. A partial word does not match. The search does not invent a genus.
- These filters combine with AND, and with the generation, type, form, stage, and special filters above.
- `shownCardFacts` chooses which clues a generated card draws. Every clue starts selected, so the usual card stays, including the name and the picture. Those two are not clues. Reset restores the full list. It does not change which Pokémon can be rolled. `measurementSystem` is still left alone. A session saved before the list existed keeps every clue. One that had `showPokedexEntry` set to false drops the Pokédex entry clue. Anything short of every clue is a guessing round: the card uses a Premier Ball, and the name, picture, form, and a required held item stay off the card. Selecting one Pokémon in that generation opens every card in it to the full set, including the real ball, the form, the required item, and the full base-stat line. Highest and lowest are guessing clues only. Height and weight on the full card show both metric and imperial.

## Pokémon randomization

`randomizePokemon(pokemon, config, seed)` in `lib/randomizer` is the only Pokémon draw. It filters with `filterPokemonForms`, then picks `pokemonCount` forms that do not share an overlapping evolution path. Linear lines stay unique (Honedge excludes Doublade and Aegislash). Split branches may appear together: Cascoon can share a batch with Silcoon or Beautifly, but not with Wurmple or Dustox. Pool size is how many compatible Pokémon the filters can actually yield. The same seed and config reproduce the same ids. If the pool is smaller than the requested count, it throws `InsufficientPoolError` instead of returning a short list. Counts outside 1–12 throw `InvalidPokemonCountError`.

Each successful roll is stored on the session as `pokemonRolls` (newest first). `resultPokemonIds` is the latest roll. `viewedRollIndex` is which generation is on screen: 0 is current, higher values are older. Previous/Next steps through that history. Changing filters or the requested count does not drop earlier rolls, and a failed generate does not replace them. Users can select a Pokémon from any stored roll.

After a Pokémon is selected, `evolutionTargetIds` lists later stages in its Showdown evolution line (skipping Mega, Primal, and Gigantamax). The user may keep the rolled form or choose one of those later forms as `evolvedPokemonId` — the Pokémon they will use in battle. Default is to keep the selected form. The rolled pick stays on `selectedPokemonId`. Extras that run after Pokémon use `battlePokemonId` (`evolvedPokemonId` if set, otherwise `selectedPokemonId`). Extras assigned before Pokémon stay on the selected result when it evolves.

## Ability randomization

`randomizeAbilities(abilities, config, seed)` in `lib/randomizer` is the only ability draw. When randomization is on, it picks `abilityCount` unique abilities (1–12, default 3) from the full standard catalog by ability id. `abilityPoolMode: "legal"` is stored but not honored; V1 always uses `"all"`. The same seed and count reproduce the same ids. Insufficient pools throw `InsufficientPoolError`. Counts outside 1–12 throw `InvalidAbilityCountError`.

The user can put Pokémon, Ability, Move, and Item in any order (`randomizerOrder`). Default is Pokémon → Ability → Move → Item. Disabled extras are skipped. If Ability runs after Pokémon, generate/select happens on a separate Abilities tab for the current `battlePokemonId`. Changing the selected or evolved Pokémon then clears `abilityOptions` and `draft.abilityId`. If Ability runs before Pokémon, the pool is generated once; a later Generate does not replace it. The user applies each ability to a generated Pokémon they choose (`applyAbilityToRolledPokemon`, unique per roll, leftovers unused). Selecting a Pokémon requires an applied ability and copies it onto `draft.abilityId`. Evolving that pick keeps the assignment. If `randomizeAbilities` is off, Continue skips that tab. `builderAbilityPool` returns the battle Pokémon's usual `abilityIds` when skipped, or the rolled `abilityOptions` when on.

## Move randomization

`randomizeMoves(moves, config, seed)` in `lib/randomizer` is the only move draw. When randomization is on, it picks `moveCount` unique moves (4–12, default 8) from the standard catalog by move id, limited to `moveCategories` (Physical / Special / Status; all three on by default) and `moveTypes` (all 18 Pokémon types on by default). An empty category list or empty type list matches nothing. `movePoolMode: "learnset"` is stored but not honored; V1 always uses `"all"` plus the category and type filters. The same seed, count, categories, and types reproduce the same ids. Insufficient pools throw `InsufficientPoolError`. Counts outside 4–12 throw `InvalidMoveCountError`. Z-Moves, Max/G-Max moves, and CAP / Custom / Future / Let's Go moves are excluded at import. Struggle stays in the catalog and is left out of the randomizer, All Moves, and each Pokémon's moveset (`isLearnableMove`). Moves Showdown marks `Past` (removed from the current games, such as Return, Hidden Power, and Spider Web) stay in the catalog, so the move randomizer, All Moves, and a Pokémon's own moveset can offer them.

If Move runs after Pokémon, generate then pick four unique ids from `moveOptions` onto `draft.moveIds` for `battlePokemonId`. Changing the selected or evolved Pokémon then clears `moveOptions` and `draft.moveIds`. If Move runs before Pokémon, the pool is generated once; a later Generate does not replace it. `movesPerPokemon` (1–4, default 4) is how many unique moves the user must apply to the Pokémon they choose. When that number is 4, the pool is grouped into sets of 4 in roll order and the user applies one whole set (`applyMoveSetToRolledPokemon`). Moves left over from a count that is not a multiple of 4 are not part of a set. When the number is 1–3, the user applies moves one slot at a time (`applyMoveToRolledPokemon`). Applied moves stay unique across the roll, and leftovers stay unused. Remaining slots stay empty for the Builder. Selecting that Pokémon requires that many applied moves and copies them onto `draft.moveIds`, leaving holes. Empty slots are filled later in the Builder from the original learnset or the custom/rolled pool, depending on format. Clearing an applied move below the chosen count clears the Pokémon selection. If Ability is also before Pokémon, select still requires an applied ability. Moves are not auto-assigned in generate order. If `randomizeMoves` is off, Continue skips that tab.

## Item randomization

`randomizeItems(items, config, seed)` in `lib/randomizer` is the only item draw. When randomization is on, it picks `itemCount` unique holdables (1–12, default 3) from `catalog.items` by item id, limited to `itemCategories` (Popular Items, Items, Pokémon-Specific Items, Usually Useless Items, Useless Items; all five on by default). An empty category list matches nothing. Explicit None is not a catalog row and is not drawn by the RNG; it is always offered as an extra selectable choice and stored as `draft.itemId === null` or `appliedItemIds` `null`. The same seed, count, and categories reproduce the same ids. Insufficient pools throw `InsufficientPoolError`. Counts outside 1–12 throw `InvalidItemCountError`. Poké Balls / CAP / nonstandard are already excluded at import. Categories follow pokemonshowdown.com's default teambuilder (current-gen singles). Mail and most Gems, which Showdown hides under Unreleased, are stored as Useless Items.

If Item runs after Pokémon, generate then pick one id from `itemOptions` (or None) for `battlePokemonId`. Changing the selected or evolved Pokémon then clears `itemOptions` and `draft.itemId`. If Item runs before Pokémon, the pool is generated once; a later Generate does not replace it. The user applies each unique item to a generated Pokémon they choose (`applyItemToRolledPokemon`, unique catalog ids per roll, leftovers unused). None can be applied without consuming a catalog item. Selecting a Pokémon requires an applied item, including None, and copies it onto `draft.itemId`. Evolving that pick keeps the assignment. If Ability-before and/or Move-before are also on, those existing gates still apply. Items are not auto-assigned in generate order. If `randomizeItems` is off, Continue skips that tab.

## Re-roll

Each generated option can be replaced in place any number of times. A before-Pokémon ability, move, or item pool cannot be generated again; re-roll is how one result changes. Clear generated abilities, moves, or items removes that pool and anything already applied from it, so it can be generated again. Clear is only available on that step. Moving to a later randomizer or the builder records the step in `passedExtras` and Clear stays unavailable, including if the user goes back. `rerollPokemon` / `rerollAbility` / `rerollMove` / `rerollItem` pick one new id from the same filtered pool used to generate, excluding the current id and any id still shown in that generation. Pokémon replacements also exclude overlapping evolution paths with the **kept** forms. `replaceRolledPokemon` edits the viewed `pokemonRolls` entry (and `resultPokemonIds` when that entry is current) instead of prepending a new generation. If the replaced id was selected, the session reselects the replacement so extras applied before Pokémon stay on that slot and extras rolled after Pokémon clear when `battlePokemonId` changes. `replaceRolledAbility` / `replaceRolledMove` / `replaceRolledItem` remap `*Options`, applied extras on stored rolls, and the draft. Explicit None is not re-rollable. If the remaining pool is empty, throw `InsufficientPoolError` with `rerollEmptyMessage` and leave the current option.

## Set draft vs finalized set

`PokemonSetDraft` allows unset fields. EV spreads may be partial until every stat has a number. IVs default to 31 when the builder opens. Happiness defaults to 255 and must stay from 0 to 255. Nickname is optional, at most 18 characters, and spaces count toward that limit. `PokemonSet` is only produced by `validateSet`.

Draft teams are `TeamBox.draftRosters` in the same `pokemon-randomizer.teams.v1` save. Older saves stored one roster on `draftRoster`, and that still loads. Each roster holds up to six slots, each a `DraftedPokemon` (the draft plus the lock record from the moment it was added) or a finished `PokemonSet`. It is not part of `SavedTeam.sets`. A full roster stays in the list so another roster can be drafted beside it. When all six slots of one roster are finished sets, that roster becomes a normal team and is removed from the list. `RandomizerSession.buildingDraft` points at the slot open in the Builder, and `draftLocks` is the lock record for that slot. Invalid roster or lock data is dropped; finished teams in the same save are kept. Required builder fields: ability, one to four unique moves, item or explicit none, EVs, IVs, Nature, level, shiny, happiness. Tera type may be blank (it becomes the primary type) and gender may be blank when mixed (it is rolled 50/50 at finalize). Optional `customTypes` (one or two different battle types) and `customBaseStats` (six whole numbers) belong to the set, not the species. Leaving them off uses the species typing and base stats. The Builder shows those pickers only after the user turns that change on for the Pokémon being built, or when the set already has the override. The builder move pool is `moveOptions` when Move randomization is on, and the standard catalog when it is off. The item pool always includes explicit None.

## Battle formats

`BattleFormat` in `lib/formats/schema.ts` is schema version 1. Built-in presets live in `lib/formats/presets.ts` and are transcribed from the Showdown snapshot named in that file. User formats are stored in `localStorage` under `pokemon-randomizer.formats.v1`, with one previous save kept for restore. A preset is never overwritten. Custom types and base stats are not part of the format; the format only says whether a set may use them. Shiny policy is separate from the Randomizer's `shinyChance`. The singles battle rolls a critical hit at 1 in 24. That rate is not a format field, and the catalog does not store per-move critical-hit ratios.
