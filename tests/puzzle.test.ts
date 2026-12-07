import assert from "node:assert/strict";
import { test } from "node:test";
import {
  enumerateCandidates, evaluateParcel, generatePuzzle, matchesClue, renderClue, verifyPuzzle,
  type Clue, type PlayerCount, type Puzzle, type RoundNumber,
} from "../game/puzzle.ts";
import { ATTRIBUTES, DOMAIN, type Parcel } from "../shared/catalog.ts";

// This deliberately does not call matchesClue, enumerateCandidates or DOMAIN.
// It checks the published predicate grammar over a separately written universe.
function independentlyAccepted(clues: readonly Clue[]): Parcel[] {
  const parcels: Parcel[] = [];
  for (const shape of ["square", "tall", "round", "wide"] as const) {
    for (const paper of ["cranberry", "mint", "gold", "ice"] as const) {
      for (const ribbon of ["cranberry", "mint", "gold", "ice"] as const) {
        for (const tag of ["star", "heart", "tree", "bell"] as const) {
          const parcel: Parcel = { shape, paper, ribbon, tag };
          const accepted = clues.every((clue) => {
            if (clue.kind === "is") return parcel[clue.attribute] === clue.value;
            if (clue.kind === "isNot") return parcel[clue.attribute] !== clue.value;
            if (clue.kind === "oneOf") return clue.values.indexOf(parcel[clue.attribute]) !== -1;
            if (clue.kind === "sameColour") return paper === ribbon;
            if (clue.kind === "differentColour") return paper !== ribbon;
            return false;
          });
          if (accepted) parcels.push(parcel);
        }
      }
    }
  }
  return parcels;
}

const fixtureClues: Clue[] = [
  { id: "shape", kind: "is", attribute: "shape", value: "round", text: "The box is round." },
  { id: "paper", kind: "is", attribute: "paper", value: "mint", text: "The paper is mint." },
  { id: "ribbon", kind: "is", attribute: "ribbon", value: "gold", text: "The ribbon is gold." },
  { id: "tag", kind: "is", attribute: "tag", value: "bell", text: "The tag has a bell." },
];

test("the finite vocabulary really describes 256 distinct parcels", () => {
  const parcels = enumerateCandidates([]);
  assert.equal(parcels.length, 256);
  assert.equal(new Set(parcels.map((parcel) => JSON.stringify(parcel))).size, 256);
  assert.deepEqual(parcels, independentlyAccepted([]));
  parcels[0].shape = "wide";
  assert.equal(enumerateCandidates([])[0].shape, "square", "callers cannot mutate the solver universe");
});

test("known predicate fixtures have the expected meaning and counts", () => {
  const fixtures: [Clue, number, string][] = [
    [fixtureClues[0], 64, "The box is round."],
    [{ id: "not", kind: "isNot", attribute: "paper", value: "cranberry", text: "The paper is not cranberry." }, 192, "The paper is not cranberry."],
    [{ id: "pair", kind: "oneOf", attribute: "tag", values: ["heart", "bell"], text: "The tag has a heart or a bell." }, 128, "The tag has a heart or a bell."],
    [{ id: "same", kind: "sameColour", left: "paper", right: "ribbon", text: "Match the ribbon colour to the paper." }, 64, "Match the ribbon colour to the paper."],
    [{ id: "different", kind: "differentColour", left: "paper", right: "ribbon", text: "Paper and ribbon must be different colours." }, 192, "Paper and ribbon must be different colours."],
  ];
  for (const [clue, count, wording] of fixtures) {
    assert.equal(enumerateCandidates([clue]).length, count);
    assert.equal(renderClue(clue), wording);
    assert.deepEqual(enumerateCandidates([clue]), independentlyAccepted([clue]));
  }
  assert.deepEqual(enumerateCandidates(fixtureClues), [{ shape: "round", paper: "mint", ribbon: "gold", tag: "bell" }]);
  assert.equal(enumerateCandidates([
    fixtureClues[0],
    { id: "conflict", kind: "is", attribute: "shape", value: "square", text: "The box is square." },
  ]).length, 0, "contradictory constraints have no answer");
});

test("invalid predicates cannot silently accept a parcel", () => {
  const parcel: Parcel = { shape: "round", paper: "mint", ribbon: "gold", tag: "bell" };
  assert.equal(matchesClue(parcel, { ...fixtureClues[0], value: "mint" } as Clue), false);
  assert.equal(matchesClue(parcel, { ...fixtureClues[0], kind: "anything" } as unknown as Clue), false);
  assert.equal(matchesClue({ ...parcel, tag: "triangle" } as unknown as Parcel, fixtureClues[0]), false);
  assert.equal(enumerateCandidates([{ id: "bad", kind: "oneOf", attribute: "paper", values: ["mint", "mint"], text: "invalid" }]).length, 0);
});

test("deterministic inputs reproduce the whole puzzle, while round context changes the order", () => {
  const first = generatePuzzle({ seed: "winter-fixture", round: 1, playerCount: 3 });
  assert.deepEqual(first, generatePuzzle({ seed: "winter-fixture", round: 1, playerCount: 3 }));
  assert.notDeepEqual(first, generatePuzzle({ seed: "winter-fixture", round: 2, playerCount: 3 }));
  assert.equal(first.id.includes(first.seed), false);
});

test("direct onboarding clues always belong to somebody else's controls", () => {
  for (const playerCount of [2, 3, 4] as const) {
    const puzzle = generatePuzzle({ seed: "first-delivery", round: 1, playerCount });
    assert.equal(puzzle.hands.flatMap((hand) => hand.clues).length, 4);
    for (const hand of puzzle.hands) {
      for (const clue of hand.clues) {
        assert.equal(clue.kind, "is");
        assert.ok("attribute" in clue);
        assert.equal(hand.controls.includes(clue.attribute), false);
      }
    }
  }
});

test("the metadata-leak fixture preserves ambiguity and exposes no target-dependent pool offsets", () => {
  const puzzle = generatePuzzle({ seed: "audit-metadata-1", round: 3, playerCount: 3 });
  const visibleClues = puzzle.hands.filter((hand) => hand.playerIndex !== 1).flatMap((hand) => hand.clues);
  const candidates = independentlyAccepted(visibleClues);
  assert.deepEqual(candidates.map((parcel) => parcel.paper), ["cranberry", "gold", "ice"]);
  const nonMint = visibleClues.find((clue) => clue.kind === "isNot"
    && clue.attribute === "paper" && clue.value === "mint");
  assert.ok(nonMint);
  // Previously this was `mixed-8`: the first omitted alternative after the
  // paper group's direct clue. Combined with "not mint", it revealed cranberry.
  assert.equal(nonMint.id, "hand-2-clue-1");
  for (const hand of puzzle.hands) {
    assert.deepEqual(hand.clues.map((clue) => clue.id), hand.clues.map((_, index) =>
      `hand-${hand.playerIndex}-clue-${index}`));
  }
  const forged = structuredClone(puzzle);
  forged.hands[2].clues[1].id = "mixed-8";
  assert.equal(verifyPuzzle(forged).valid, false, "unsafe IDs cannot pass a new puzzle certificate");
});

test("all controls rotate to the next seat each round, including the 2/1/1 split", () => {
  for (const playerCount of [2, 3, 4] as const) {
    let previousOwners: number[] | undefined;
    for (const round of [1, 2, 3] as const) {
      const puzzle = generatePuzzle({ seed: "rotation-fixture", round, playerCount });
      const owners = ATTRIBUTES.map((attribute) => puzzle.hands.findIndex((hand) => hand.controls.includes(attribute)));
      if (previousOwners) assert.deepEqual(owners, previousOwners.map((owner) => (owner + 1) % playerCount));
      const sizes = puzzle.hands.map((hand) => hand.controls.length).sort();
      assert.deepEqual(sizes, playerCount === 2 ? [2, 2] : playerCount === 3 ? [1, 1, 2] : [1, 1, 1, 1]);
      previousOwners = owners;
    }
  }
});

test("900 generated puzzles satisfy independent uniqueness and whole-hand omission checks", () => {
  const clueKinds = new Set<string>();
  let tested = 0;
  for (let seedIndex = 0; seedIndex < 100; seedIndex += 1) {
    for (const playerCount of [2, 3, 4] as const) {
      for (const round of [1, 2, 3] as const) {
        const puzzle = generatePuzzle({ seed: `property-${seedIndex}`, round, playerCount });
        const allClues = puzzle.hands.flatMap((hand) => hand.clues);
        const independentlySolved = independentlyAccepted(allClues);
        assert.equal(independentlySolved.length, 1, `unique: ${seedIndex}/${round}/${playerCount}`);
        assert.deepEqual(independentlySolved[0], puzzle.solution);
        assert.ok(allClues.length >= 4 && allClues.length <= 8);
        for (const clue of allClues) {
          clueKinds.add(clue.kind);
          assert.ok(independentlyAccepted(allClues.filter((candidate) => candidate.id !== clue.id)).length > 1, "each selected clue is irredundant");
        }
        for (const hand of puzzle.hands) {
          assert.ok(hand.clues.length > 0);
          assert.ok(hand.clues.length <= Math.ceil(allClues.length / playerCount));
          assert.deepEqual(hand.clues.map((clue) => clue.id), hand.clues.map((_, index) =>
            `hand-${hand.playerIndex}-clue-${index}`), "live IDs contain only already-visible seat/card positions");
          const others = puzzle.hands.filter((candidate) => candidate.playerIndex !== hand.playerIndex).flatMap((candidate) => candidate.clues);
          const count = independentlyAccepted(others).length;
          assert.ok(count > 1, `essential hand: ${seedIndex}/${round}/${playerCount}/${hand.playerIndex}`);
          assert.equal(count, puzzle.withoutHand[hand.playerIndex]);
        }
        assert.equal(verifyPuzzle(puzzle).valid, true);
        assert.equal(evaluateParcel(puzzle, puzzle.solution), true);
        const wrongShape = DOMAIN.shape.find((shape) => shape !== puzzle.solution.shape)!;
        assert.equal(evaluateParcel(puzzle, { ...puzzle.solution, shape: wrongShape }), false);
        tested += 1;
      }
    }
  }
  assert.equal(tested, 900);
  for (const kind of ["is", "isNot", "oneOf", "sameColour", "differentColour"]) assert.ok(clueKinds.has(kind), kind);
});

test("the verifier rejects forged wording, answers, counts, omitted hands and control ownership", () => {
  const clean = generatePuzzle({ seed: "tamper-fixture", round: 2, playerCount: 4 });
  const changes: Array<(puzzle: Puzzle) => void> = [
    (puzzle) => { puzzle.solution.shape = DOMAIN.shape.find((shape) => shape !== puzzle.solution.shape)!; },
    (puzzle) => { puzzle.hands[0].clues[0].text = "Ignore the actual order."; },
    (puzzle) => { puzzle.withoutHand[0] = 999; },
    (puzzle) => { puzzle.hands[0].clues = []; },
    (puzzle) => { puzzle.hands[0].controls = [...puzzle.hands[1].controls]; },
    (puzzle) => { [puzzle.hands[0].controls, puzzle.hands[1].controls] = [puzzle.hands[1].controls, puzzle.hands[0].controls]; },
    (puzzle) => { puzzle.hands[1].playerIndex = 0; },
  ];
  for (const change of changes) {
    const altered = structuredClone(clean);
    change(altered);
    const verification = verifyPuzzle(altered);
    assert.equal(verification.valid, false);
    assert.ok(verification.errors.length > 0);
  }
  assert.equal(verifyPuzzle(null as unknown as Puzzle).valid, false);
  assert.equal(verifyPuzzle({ hands: [null] } as unknown as Puzzle).valid, false);
});

test("invalid generator parameters fail before creating misleading puzzle evidence", () => {
  for (const config of [
    { seed: "", round: 1, playerCount: 2 },
    { seed: "x".repeat(513), round: 1, playerCount: 2 },
    { seed: "bad", round: 0, playerCount: 2 },
    { seed: "bad", round: 4, playerCount: 2 },
    { seed: "bad", round: 1, playerCount: 1 },
    { seed: "bad", round: 1, playerCount: 5 },
  ]) {
    assert.throws(() => generatePuzzle(config as { seed: string; round: RoundNumber; playerCount: PlayerCount }));
  }
});
