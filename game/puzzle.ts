import {
  ATTRIBUTES, DOMAIN, isAttribute, isAttributeValue, isParcel,
  type Attribute, type AttributeValue, type Parcel,
} from "../shared/catalog.ts";

export type { Attribute, AttributeValue, Parcel } from "../shared/catalog.ts";
export { ATTRIBUTES, DOMAIN, DOMAINS } from "../shared/catalog.ts";

export type PlayerCount = 2 | 3 | 4;
export type RoundNumber = 1 | 2 | 3;

type ClueBase = { id: string; text: string };
export type Clue = ClueBase & (
  | { kind: "is" | "isNot"; attribute: Attribute; value: AttributeValue }
  | { kind: "oneOf"; attribute: Attribute; values: AttributeValue[] }
  | { kind: "sameColour" | "differentColour"; left: "paper"; right: "ribbon" }
);
export type Hand = { playerIndex: number; clues: Clue[]; controls: Attribute[] };
export type Puzzle = {
  id: string;
  seed: string;
  round: RoundNumber;
  playerCount: PlayerCount;
  solution: Parcel;
  hands: Hand[];
  candidateCount: 1;
  withoutHand: number[];
};

export type PuzzleVerification = {
  version: "tangle-puzzle-v1";
  valid: boolean;
  solutionCount: number;
  withoutHand: number[];
  handEssential: boolean[];
  controlsValid: boolean;
  targetMatches: boolean;
  cluesMatchText: boolean;
  errors: string[];
};

type CluePredicate =
  | { kind: "is" | "isNot"; attribute: Attribute; value: AttributeValue }
  | { kind: "oneOf"; attribute: Attribute; values: AttributeValue[] }
  | { kind: "sameColour" | "differentColour"; left: "paper"; right: "ribbon" };

const MAX_CLUES = 8;
const MAX_ATTEMPTS = 16;

const PARCEL_SPACE: ReadonlyArray<Readonly<Parcel>> = Object.freeze(
  DOMAIN.shape.flatMap((shape) =>
    DOMAIN.paper.flatMap((paper) =>
      DOMAIN.ribbon.flatMap((ribbon) =>
        DOMAIN.tag.map((tag) => Object.freeze({ shape, paper, ribbon, tag })),
      ),
    ),
  ),
);

/** Public finite grammar; prose is rendered from the executable predicate. */
export function renderClue(predicate: CluePredicate): string {
  if ("left" in predicate) {
    return predicate.kind === "sameColour"
      ? "Match the ribbon colour to the paper."
      : "Paper and ribbon must be different colours.";
  }
  const subject = predicate.attribute === "shape" ? "box" : predicate.attribute;
  if (predicate.kind === "oneOf") {
    const [first, second] = predicate.values;
    if (predicate.attribute === "tag") return `The tag has a ${first} or a ${second}.`;
    return `The ${subject} is ${first} or ${second}.`;
  }
  if (predicate.attribute === "tag") {
    return `The tag has ${predicate.kind === "isNot" ? "no" : "a"} ${predicate.value}.`;
  }
  return `The ${subject} is ${predicate.kind === "isNot" ? "not " : ""}${predicate.value}.`;
}

function validPredicate(value: unknown): value is CluePredicate {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  if (candidate.kind === "sameColour" || candidate.kind === "differentColour") {
    return candidate.left === "paper" && candidate.right === "ribbon";
  }
  if (!isAttribute(candidate.attribute)) return false;
  if (candidate.kind === "is" || candidate.kind === "isNot") {
    return isAttributeValue(candidate.attribute, candidate.value);
  }
  if (candidate.kind === "oneOf") {
    return Array.isArray(candidate.values)
      && candidate.values.length === 2
      && candidate.values[0] !== candidate.values[1]
      && candidate.values.every((entry) => isAttributeValue(candidate.attribute as Attribute, entry));
  }
  return false;
}

function validClue(value: unknown): value is Clue {
  if (!validPredicate(value)) return false;
  const candidate = value as Clue;
  return typeof candidate.id === "string" && candidate.id.length > 0
    && typeof candidate.text === "string";
}

export function matchesClue(parcel: Parcel, clue: Clue): boolean {
  if (!isParcel(parcel) || !validPredicate(clue)) return false;
  switch (clue.kind) {
    case "is": return parcel[clue.attribute] === clue.value;
    case "isNot": return parcel[clue.attribute] !== clue.value;
    case "oneOf": return clue.values.includes(parcel[clue.attribute]);
    case "sameColour": return parcel.paper === parcel.ribbon;
    case "differentColour": return parcel.paper !== parcel.ribbon;
  }
}

/** Always returns new objects, so callers cannot mutate the enumeration universe. */
export function enumerateCandidates(clues: readonly Clue[]): Parcel[] {
  if (!Array.isArray(clues) || !clues.every(validClue)) return [];
  return PARCEL_SPACE.filter((parcel) => clues.every((clue) => matchesClue(parcel, clue)))
    .map((parcel) => ({ ...parcel }));
}

function countCandidates(clues: readonly Clue[]): number {
  return enumerateCandidates(clues).length;
}

/** Deterministic, non-security PRNG. Live seeds must be chosen secretly by the server. */
function randomSource(seed: string): () => number {
  let state = 2166136261;
  for (let index = 0; index < seed.length; index += 1) {
    state = Math.imul(state ^ seed.charCodeAt(index), 16777619);
  }
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = state;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(values: readonly T[], random: () => number): T[] {
  const result = [...values];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

function makeClue(predicate: CluePredicate, id: string): Clue {
  return { ...predicate, id, text: renderClue(predicate) } as Clue;
}

function directClues(solution: Parcel): Clue[] {
  return ATTRIBUTES.map((attribute, index) => makeClue(
    { kind: "is", attribute, value: solution[attribute] }, `direct-${index}`,
  ));
}

function cluePool(solution: Parcel): Clue[] {
  const predicates: CluePredicate[] = [];
  for (const attribute of ATTRIBUTES) {
    const value = solution[attribute];
    predicates.push({ kind: "is", attribute, value });
    for (const alternative of DOMAIN[attribute]) {
      if (alternative === value) continue;
      predicates.push({ kind: "isNot", attribute, value: alternative });
      const values = (DOMAIN[attribute] as readonly AttributeValue[])
        .filter((entry) => entry === value || entry === alternative);
      predicates.push({ kind: "oneOf", attribute, values });
    }
  }
  predicates.push({
    kind: solution.paper === solution.ribbon ? "sameColour" : "differentColour",
    left: "paper", right: "ribbon",
  });
  return predicates.map((predicate, index) => makeClue(predicate, `mixed-${index}`));
}

function irredundantClues(solution: Parcel, random: () => number): Clue[] {
  const pool = cluePool(solution);
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    let remaining = PARCEL_SPACE.map((parcel) => ({ ...parcel }));
    let selected: Clue[] = [];
    for (const clue of shuffled(pool, random)) {
      const narrowed = remaining.filter((parcel) => matchesClue(parcel, clue));
      if (narrowed.length === remaining.length) continue;
      selected.push(clue);
      remaining = narrowed;
      if (remaining.length === 1 || selected.length === MAX_CLUES) break;
    }
    if (remaining.length !== 1) continue;
    // If a clue is necessary now, removing other clues cannot make it redundant.
    for (const clue of shuffled(selected, random)) {
      const without = selected.filter((entry) => entry.id !== clue.id);
      if (countCandidates(without) === 1) selected = without;
    }
    if (selected.length >= 4 && selected.length <= MAX_CLUES) return selected;
  }
  // This fallback has one essential clue per attribute and works for every group size.
  return directClues(solution);
}

function distributeHands(clues: Clue[], round: RoundNumber, playerCount: PlayerCount): Hand[] {
  const hands: Hand[] = Array.from({ length: playerCount }, (_, playerIndex) => ({
    playerIndex, clues: [], controls: [],
  }));
  const owners = {} as Record<Attribute, number>;
  ATTRIBUTES.forEach((attribute, index) => {
    const owner = (index + round - 1) % playerCount;
    owners[attribute] = owner;
    hands[owner].controls.push(attribute);
  });

  for (const clue of clues) {
    // Direct information goes to a different person from its control owner.
    const informationOwner = "attribute" in clue
      ? (owners[clue.attribute] + 1) % playerCount
      : hands.reduce((smallest, hand) => hand.clues.length < smallest.clues.length ? hand : smallest).playerIndex;
    hands[informationOwner].clues.push(clue);
  }
  // A relation can replace one colour's direct clue. Fill any empty hand explicitly.
  for (const empty of hands.filter((hand) => hand.clues.length === 0)) {
    const donor = [...hands].sort((left, right) => right.clues.length - left.clues.length)[0];
    if (donor.clues.length < 2) throw new Error("Cannot give every player an essential clue.");
    const preferredIndex = donor.clues.findIndex((clue) =>
      !("attribute" in clue) || !empty.controls.includes(clue.attribute));
    const [moved] = donor.clues.splice(preferredIndex < 0 ? 0 : preferredIndex, 1);
    empty.clues.push(moved);
  }
  // Keep reading loads balanced without losing the information/control separation.
  while (true) {
    const ordered = [...hands].sort((left, right) => left.clues.length - right.clues.length);
    const smallest = ordered[0];
    const largest = ordered[ordered.length - 1];
    if (largest.clues.length - smallest.clues.length < 2) break;
    const movable = largest.clues.findIndex((clue) =>
      !("attribute" in clue) || !smallest.controls.includes(clue.attribute));
    const [moved] = largest.clues.splice(movable < 0 ? 0 : movable, 1);
    smallest.clues.push(moved);
  }
  return hands;
}

export function generatePuzzle(config: {
  seed: string;
  round: RoundNumber;
  playerCount: PlayerCount;
}): Puzzle {
  if (!config || typeof config.seed !== "string" || config.seed.length < 1 || config.seed.length > 512) {
    throw new Error("A nonempty seed of at most 512 characters is required.");
  }
  if (![1, 2, 3].includes(config.round)) throw new Error("Round must be 1, 2 or 3.");
  if (![2, 3, 4].includes(config.playerCount)) throw new Error("Player count must be 2, 3 or 4.");
  const { seed, round, playerCount } = config;
  const random = randomSource(`tangle-puzzle-v1:${seed}:${round}:${playerCount}`);
  const solution = { ...PARCEL_SPACE[Math.floor(random() * PARCEL_SPACE.length)] };
  const clues = round === 1 ? directClues(solution) : irredundantClues(solution, random);
  const hands = distributeHands(clues, round, playerCount);
  // Pool offsets depend on which target values were skipped while constructing
  // truthful clues. They are internal bookkeeping, never safe client identifiers.
  // Replace them only after pruning/dealing, using already-visible seat/card
  // positions. These IDs add no information about a clue's predicate or answer.
  for (const hand of hands) {
    hand.clues = hand.clues.map((clue, index) => ({
      ...clue, id: `hand-${hand.playerIndex}-clue-${index}`,
    }));
  }
  const withoutHand = hands.map((_, index) => countCandidates(
    hands.filter((hand) => hand.playerIndex !== index).flatMap((hand) => hand.clues),
  ));
  const puzzle: Puzzle = {
    // A round is identified by its room and revision. No public ID encodes the PRNG seed.
    id: `tangle-puzzle-v1-round-${round}-players-${playerCount}`,
    seed, round, playerCount, solution, hands, candidateCount: 1, withoutHand,
  };
  const verification = verifyPuzzle(puzzle);
  if (!verification.valid) throw new Error(`Puzzle generation failed: ${verification.errors.join("; ")}`);
  return puzzle;
}

/** True only for a complete valid parcel that satisfies the private order. */
export function evaluateParcel(puzzle: Puzzle, parcel: Parcel): boolean {
  return isParcel(parcel) && puzzle.hands.flatMap((hand) => hand.clues)
    .every((clue) => matchesClue(parcel, clue));
}

/** Recomputes the proof; it does not trust the puzzle's cached counts or answer. */
export function verifyPuzzle(puzzle: Puzzle): PuzzleVerification {
  const errors: string[] = [];
  if (!puzzle || typeof puzzle !== "object" || !Array.isArray(puzzle.hands)) {
    return {
      version: "tangle-puzzle-v1", valid: false, solutionCount: 0,
      withoutHand: [], handEssential: [], controlsValid: false,
      targetMatches: false, cluesMatchText: false, errors: ["Malformed puzzle."],
    };
  }
  const handsValid = puzzle.hands.every((hand) =>
    hand && Array.isArray(hand.clues) && Array.isArray(hand.controls));
  if (!handsValid) {
    return {
      version: "tangle-puzzle-v1", valid: false, solutionCount: 0,
      withoutHand: [], handEssential: [], controlsValid: false,
      targetMatches: false, cluesMatchText: false, errors: ["Malformed hands."],
    };
  }
  const clues = puzzle.hands.flatMap((hand) => hand.clues);
  const cluesValid = clues.every(validClue);
  const cluesMatchText = cluesValid && clues.every((clue) => clue.text === renderClue(clue));
  const candidates = cluesValid ? enumerateCandidates(clues) : [];
  const withoutHand = puzzle.hands.map((_, index) => countCandidates(
    puzzle.hands.filter((__, otherIndex) => otherIndex !== index).flatMap((hand) => hand.clues),
  ));
  const handEssential = withoutHand.map((count, index) => count > 1 && puzzle.hands[index].clues.length > 0);
  const controls = puzzle.hands.flatMap((hand) => hand.controls);
  const expectedSizes = puzzle.playerCount === 2 ? [2, 2] : puzzle.playerCount === 3 ? [1, 1, 2] : [1, 1, 1, 1];
  const actualSizes = puzzle.hands.map((hand) => hand.controls.length).sort((a, b) => a - b);
  const controlsValid = controls.length === ATTRIBUTES.length
    && ATTRIBUTES.every((attribute) => controls.filter((entry) => entry === attribute).length === 1)
    && JSON.stringify(actualSizes) === JSON.stringify(expectedSizes)
    && ATTRIBUTES.every((attribute, index) =>
      puzzle.hands[(index + puzzle.round - 1) % puzzle.playerCount]?.controls.includes(attribute));
  const targetMatches = isParcel(puzzle.solution) && candidates.length === 1
    && ATTRIBUTES.every((attribute) => candidates[0][attribute] === puzzle.solution[attribute]);

  if (![2, 3, 4].includes(puzzle.playerCount) || puzzle.hands.length !== puzzle.playerCount) errors.push("Invalid player count.");
  if (![1, 2, 3].includes(puzzle.round)) errors.push("Invalid round.");
  if (!puzzle.hands.every((hand, index) => hand.playerIndex === index)) errors.push("Invalid player indices.");
  if (!cluesValid) errors.push("Invalid clue predicate.");
  if (!cluesMatchText) errors.push("Clue wording does not match its predicate.");
  if (new Set(clues.map((clue) => clue?.id)).size !== clues.length) errors.push("Duplicate clue IDs.");
  if (!puzzle.hands.every((hand) => hand.clues.every((clue, index) =>
    clue?.id === `hand-${hand.playerIndex}-clue-${index}`))) errors.push("Clue IDs must reveal only seat and card positions.");
  if (clues.length < 4 || clues.length > MAX_CLUES) errors.push("Clue count must be between four and eight.");
  if (candidates.length !== 1) errors.push("The clues must have exactly one solution.");
  if (!handEssential.every(Boolean)) errors.push("Every hand must be necessary to deduce the answer.");
  if (!controlsValid) errors.push("Controls must be exclusive and fairly divided.");
  if (!targetMatches) errors.push("Declared answer does not match the unique solution.");
  if (puzzle.candidateCount !== candidates.length) errors.push("Cached solution count is incorrect.");
  if (!Array.isArray(puzzle.withoutHand) || JSON.stringify(puzzle.withoutHand) !== JSON.stringify(withoutHand)) errors.push("Cached omission counts are incorrect.");

  return {
    version: "tangle-puzzle-v1", valid: errors.length === 0,
    solutionCount: candidates.length, withoutHand, handEssential, controlsValid,
    targetMatches, cluesMatchText, errors,
  };
}
