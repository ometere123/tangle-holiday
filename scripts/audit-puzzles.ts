import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import {
  generatePuzzle, verifyPuzzle, type Clue, type Puzzle,
} from "../game/puzzle.ts";
import type { Parcel } from "../shared/catalog.ts";

/** A second enumerator checks receipts without relying on the engine's solver. */
function independentSolutions(clues: readonly Clue[]): Parcel[] {
  const solutions: Parcel[] = [];
  for (const shape of ["square", "tall", "round", "wide"] as const)
    for (const paper of ["cranberry", "mint", "gold", "ice"] as const)
      for (const ribbon of ["cranberry", "mint", "gold", "ice"] as const)
        for (const tag of ["star", "heart", "tree", "bell"] as const) {
          const parcel = { shape, paper, ribbon, tag };
          const accepted = clues.every((clue) => {
            switch (clue.kind) {
              case "is": return parcel[clue.attribute] === clue.value;
              case "isNot": return parcel[clue.attribute] !== clue.value;
              case "oneOf": return clue.values.some((value) => value === parcel[clue.attribute]);
              case "sameColour": return paper === ribbon;
              case "differentColour": return paper !== ribbon;
              default: return false;
            }
          });
          if (accepted) solutions.push(parcel);
        }
  return solutions;
}

function independentlyCheck(puzzle: Puzzle): { valid: boolean; solutionCount: number; omissionCounts: number[]; errors: string[] } {
  const certificate = verifyPuzzle(puzzle);
  if (!puzzle?.hands?.every((hand) => Array.isArray(hand?.clues))
    || certificate.errors.includes("Invalid clue predicate.")) {
    return { valid: false, solutionCount: 0, omissionCounts: [], errors: certificate.errors };
  }
  const errors = [...certificate.errors];
  const solutions = independentSolutions(puzzle.hands.flatMap((hand) => hand.clues));
  const omissionCounts = puzzle.hands.map((_, omitted) => independentSolutions(
    puzzle.hands.filter((__, index) => index !== omitted).flatMap((hand) => hand.clues),
  ).length);
  if (solutions.length !== 1) errors.push("Independent enumeration did not find exactly one solution.");
  if (solutions.length === 1 && !(["shape", "paper", "ribbon", "tag"] as const)
    .every((attribute) => solutions[0][attribute] === puzzle.solution?.[attribute])) errors.push("Independent answer differs from declared answer.");
  if (!omissionCounts.every((count) => count > 1)) errors.push("An omitted hand leaves no ambiguity.");
  if (JSON.stringify(omissionCounts) !== JSON.stringify(certificate.withoutHand)) errors.push("Independent omission counts differ.");
  return { valid: errors.length === 0, solutionCount: solutions.length, omissionCounts, errors };
}

const started = performance.now();
const arguments_ = process.argv.slice(2);
const receiptIndex = arguments_.indexOf("--receipt");

if (receiptIndex >= 0) {
  const path = arguments_[receiptIndex + 1];
  if (!path) throw new Error("Use --receipt /path/to/completed-proof.json");
  const receipt = JSON.parse(readFileSync(path, "utf8"));
  const puzzles: Puzzle[] = Array.isArray(receipt) ? receipt
    : Array.isArray(receipt.puzzles) ? receipt.puzzles
      : Array.isArray(receipt.rounds) ? receipt.rounds.map((round: { puzzle: Puzzle }) => round.puzzle)
        : receipt.puzzle ? [receipt.puzzle] : [receipt];
  const checks = puzzles.map((puzzle, index) => ({ index, ...independentlyCheck(puzzle) }));
  const valid = checks.length > 0 && checks.every((check) => check.valid);
  process.stdout.write(`${JSON.stringify({
    schema: "tangle-puzzle-audit-v1", mode: "receipt", valid,
    testedPuzzles: puzzles.length, configurationsPerPuzzle: 256, checks,
    durationMs: Math.round(performance.now() - started),
    scope: "Checks puzzle logic and control allocation; does not establish playtest enjoyment or server authenticity.",
  }, null, 2)}\n`);
  if (!valid) process.exitCode = 1;
} else {
  const seedIndex = arguments_.indexOf("--seeds");
  const seedCount = seedIndex >= 0 ? Number(arguments_[seedIndex + 1]) : 256;
  if (!Number.isInteger(seedCount) || seedCount < 1 || seedCount > 10_000) {
    throw new Error("--seeds must be an integer between 1 and 10000.");
  }
  const failures: Array<{ seed: string; round: number; playerCount: number; errors: string[] }> = [];
  const countsByRoundAndPlayers: Record<string, number> = {};
  const clueKindCounts: Record<string, number> = {};
  let testedPuzzles = 0;
  let minClues = Infinity;
  let maxClues = 0;
  let minimumOmissionCount = Infinity;
  for (let index = 0; index < seedCount; index += 1) {
    const seed = `audit-${index}`;
    for (const round of [1, 2, 3] as const) {
      for (const playerCount of [2, 3, 4] as const) {
        try {
          const puzzle = generatePuzzle({ seed, round, playerCount });
          const check = independentlyCheck(puzzle);
          const clues = puzzle.hands.flatMap((hand) => hand.clues);
          minClues = Math.min(minClues, clues.length);
          maxClues = Math.max(maxClues, clues.length);
          minimumOmissionCount = Math.min(minimumOmissionCount, ...check.omissionCounts);
          for (const clue of clues) clueKindCounts[clue.kind] = (clueKindCounts[clue.kind] ?? 0) + 1;
          if (!check.valid) failures.push({ seed, round, playerCount, errors: check.errors });
        } catch (error) {
          failures.push({ seed, round, playerCount, errors: [error instanceof Error ? error.message : String(error)] });
        }
        testedPuzzles += 1;
        const key = `round-${round}/players-${playerCount}`;
        countsByRoundAndPlayers[key] = (countsByRoundAndPlayers[key] ?? 0) + 1;
      }
    }
  }
  process.stdout.write(`${JSON.stringify({
    schema: "tangle-puzzle-audit-v1", mode: "generated-seed-corpus",
    valid: failures.length === 0, testedSeedStrings: seedCount,
    seedPattern: "audit-{0..testedSeedStrings-1}",
    rounds: [1, 2, 3], playerCounts: [2, 3, 4], testedPuzzles,
    configurationsPerPuzzle: 256, countsByRoundAndPlayers,
    clueCountRange: [minClues, maxClues], clueKindCounts, minimumOmissionCount,
    failureCount: failures.length, failures,
    durationMs: Math.round(performance.now() - started),
    scope: "Finite seeded correctness corpus; not a statistical guarantee over all seeds, a multiplayer test, or a measurement of fun.",
  }, null, 2)}\n`);
  if (failures.length) process.exitCode = 1;
}
