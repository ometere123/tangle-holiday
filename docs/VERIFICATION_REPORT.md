# Tangle - verification report

**Report date:** 8 December 2026 (Africa/Lagos)  
**Scope:** The implementation in this source package, with local technical evidence separated from production and human testing.  
**Deployment status:** Pending. The Netlify plugin authenticated successfully to the intended team, but the exposed operations do not include source upload, start deploy or Agent Runner start-run. The separate browser upload session is not signed in. No public Netlify URL or qualifying production deployment has been verified.  
**Browser visual testing:** Pending. This environment could not open the local development URL; no alternative browser path was used to bypass the restriction.  
**Human playtesting:** Not performed or claimed.

The historical blueprint records the design before implementation. `README.md`, the source code and this report describe the delivered contract. A successful local build, an emulator session or a static preview must not be described as a working public Netlify deployment.

## 1. Implemented product

Tangle contains a two-to-four-player cooperative wrapping game with three parcels, rotating exclusive controls, private clue hands, an untimed Cozy mode, a server-timed Rush mode, optional hints and shared team results. The separately labelled solo demo gives one human every control and reveals fictional helper hands on request; it is not a multiplayer test.

The React interface includes a room lobby, invitation code/link, wrapping controls, original SVG/CSS gift visuals, short party chat, completed-parcel shelf, proof explanation and downloadable receipt. The host can close and delete a room. Replay creates a new workshop. The release does not include readiness voting, lobby removal controls or seat transfer for a missing player.

The Node backend is authoritative for phases, ownership, validity, scoring and deadlines. HTTP actions carry an expected revision and request ID. WebSocket subscriptions authenticate before receiving a per-player projection. Production uses `NetlifyDatabaseRepository`; the standalone local server uses an explicitly labelled local-file adapter. Production does not silently fall back to that adapter.

## 2. Evidence register

| Check | Current status | Evidence and scope |
| --- | --- | --- |
| Unit/integration test suite | **20 passed, 0 failed**, no skipped/cancelled tests | `docs/test-results.txt`; completed post-fix run, including the 900-puzzle test |
| Type checking and frontend build | **Passed** | `npm run build` completed strict TypeScript checking and Vite build; recorded in `docs/test-results.txt` |
| Independent generated-puzzle audit | **2,304 puzzles checked; 0 failures** | `docs/puzzle-audit.json`: 256 seeds x 3 rounds x 3 group sizes; 256 configurations per puzzle; smallest whole-hand omission count 2; 4-8 clues per puzzle |
| Metadata leak regression | **Passed** | `tests/puzzle.test.ts`, fixture `audit-metadata-1`, included in the 20-test suite |
| Real HTTP/two WebSocket clients | **Passed locally** | `tests/server.test.ts`; actual local sockets and the local-file repository, not a cloud browser/deployment test |
| Production PostgreSQL adapter | **Selected operations passed in local emulation** | Official `@netlify/database-dev` 1.0.2/PGlite plus the actual `@netlify/database` pool; see limitations below |
| Netlify Server/function packaging | **Passed locally** | `docs/netlify-packaging.json`: actual CLI `zipServer` and `zipFunctions`, Node 24, Server route `/api/*`, Frankfurt/small instance, scale 0-1, hourly cleanup schedule |
| Public Netlify deployment | Pending | Requires public site, actual Server routing, database migration and a complete multiplayer flow |
| Desktop/mobile visual interaction | Pending | Requires browser inspection and real UI actions; API tests are not browser testing |
| Human enjoyment/inclusion | Not tested | No claim of fun, broad appeal, equal participation or improved relationships |

Recorded execution durations are local test timings, not application latency measurements. Packaging evidence includes source SHA-256 values and explicitly records `deployed: false` and `cloudBuildPassed: false`. The attempted offline full Netlify build could not provision a managed database without an authenticated linked project; successful packaging is not a successful cloud build. Tests should be rerun after relevant source changes.

## 3. Exactly what the puzzle proof establishes

Four attributes each have four values, so the parcel space contains **256 configurations**. The independent audit evaluates every configuration against the original clue predicates. It checks that:

1. All original hands together admit exactly one parcel.
2. Removing any one player's entire hand leaves more than one parcel.
3. The declared answer matches the independently computed answer.
4. Text corresponds to the supported predicate grammar.
5. Controls cover all attributes without duplicate ownership and rotate with the round.
6. Published clue identifiers contain only already-visible seat/card positions.

The omission property describes the **original clue set, before hints, shared messages, demo disclosures or completed-round certificates**. Optional hints deliberately reveal additional information and can replace the need for a hand. The UI now says “The original clues required every hand” and states the hint/message caveat.

This is not a proof that guessing is impossible, that every person speaks, that no dominant player coordinates the answer, or that people enjoy the game. It also does not verify the origin of a downloaded JSON receipt. A recipient can edit a receipt; the checker validates its puzzle logic rather than cryptographically attesting to a particular deployed server.

The audit uses a second predicate enumerator in `scripts/audit-puzzles.ts`, alongside structural validation by the engine. It is therefore stronger than merely trusting cached certificate numbers, but the whole project is still developed together rather than certified by an external laboratory.

## 4. Security review and corrected finding

An independent agent reviewed the room service, HTTP/WebSocket implementation, persistence adapters, client contract and tests. That review found a concrete metadata side channel: internal clue IDs such as `mixed-8` reflected positions in a candidate pool ordered using the hidden answer.

For `generatePuzzle({ seed: 'audit-metadata-1', round: 3, playerCount: 3 })`, omitting hand 1 left three possibilities under the visible clue logic. The exposed pool position nevertheless revealed the paper answer, leaving only one possibility when combined with the remaining clues. This undermined the intended omission guarantee even though the raw target and seed were not sent.

**Correction present in the implementation:** after dealing, the generator replaces internal IDs with `hand-{seat}-clue-{ordinal}`. The verifier rejects IDs outside that form. The regression preserves the three-way ambiguity of the discovered fixture and rejects a forged `mixed-8` ID. Internal pool IDs may still exist during generation; they must never survive into published puzzle hands.

A final frontend review also corrected malformed-invite decoding, the missing mobile return-to-workshop action, chat drafts lost on rejected sends, and delayed responses overwriting a newly selected seat. Session-token and generation guards now reject responses belonging to a previous seat. Chat clears only after a successful send, and preserves edits typed while a request is pending. Wrapping controls use ordinary pressed-button groups with native keyboard activation. These corrections passed source review and the production build; they are not claimed as browser interaction tests.

Other reviewed boundaries include random per-seat capabilities, hashed persisted tokens, server-enforced control ownership, host-only transitions/deletion, origin and payload checks, bounded chat, revision conflicts and late join refusal. Live views exclude the master seed, future seeds, unrevealed answers and other players' active hands. Completed-round seeds are derived separately with HMAC so one round's disclosure does not expose the master seed.

This was a focused implementation review, not a penetration test, complete security audit or load certification. The discovered issue demonstrates why source review and adversarial fixtures matter beyond happy-path gameplay.

## 5. Persistence, identity and deployment limits

The browser retains its private seat token in `sessionStorage`. A refresh in the same tab can reconnect; closing that tab can lose the capability. Nicknames and room codes are not authentication credentials. A room code permits joining an open lobby, while the original token resumes an existing seat after play starts.

Local persistence tests use a file repository and verify restart recovery for that repository. The backend review also exercised the actual production repository through the official local database emulator: migration, create/join/start, JSONB round-trip, parameterized update, stale-revision rejection, rollback preservation and host-authorized deletion passed. These probes are distinct from the committed 20-test suite.

The PGlite emulator shares a session and did not provide an independent multi-session PostgreSQL concurrency test. A parallel probe was investigated and excluded from passing evidence for that reason. Local emulation does not establish actual Netlify Database provisioning, deployed migrations, managed-service availability, independent concurrent PostgreSQL transactions, regional latency or cloud recovery. Production concurrency remains unverified; the code uses row-locking transactions, and the local-file concurrency regression passed.

The production entry imports the actual `@netlify/server` lifecycle and uses the database adapter. The included migration creates `tangle_rooms`. `/api/health` describes the chosen adapter and runtime; it does not perform a successful database transaction and is not sufficient as a production readiness check.

Rooms expire 24 hours after creation. Expired rooms become inaccessible and are removed through activity-driven paths; an hourly cleanup function is included, but its actual platform execution has not been verified. Hosting-provider retention and logs are outside the application's deletion guarantee. Downloaded audit files remain under the downloader's control.

The configured single-instance ceiling suits this small-room release. Local socket broadcasts and database refresh logic are not evidence of large-scale, multi-region or high-load performance. No production latency or availability measurements are claimed.

## 6. Research and competition limits

The product borrows from established cooperative information and production games. Spaceteam is a close crossed-control precedent; Overcooked and Keep Talking and Nobody Explodes are relevant design precedents. The proposed combination is a generated holiday wrapping puzzle, browser phones without a mandatory main display, short cozy sessions and reproducible logic checks. It is not presented as an entirely new game category.

The inspected Netlify showcase contained explicitly labelled placeholder builders. It was not a reliable list of actual submissions. No claim has been made that Tangle beats verified entrants, has no competitor, or will win a prize. Sources and the detailed research rationale are retained in `docs/IMPLEMENTATION_BLUEPRINT.md`.

## 7. Reproduce the technical checks

From the project root with Node.js 24 or newer:

```bash
npm ci
npm test
npm run build
node scripts/audit-puzzles.ts --seeds 256
```

After finishing all three parcels, download the game's JSON proof and run:

```bash
node scripts/audit-puzzles.ts --receipt /path/to/tangle-ABC234-proof.json
```

To assess real multiplayer, open independent browser profiles, create/join the same room, inspect each player's different clues, attempt an unauthorized control through the API, change an owned control and observe synchronization. Reconnect an existing seat, finish the game, and validate its downloaded receipt. These browser steps remain pending unless a later update records their actual outcome.

Before submission, verify the public Netlify URL in a signed-out browser, complete a two-device game backed by the production database, verify reconnect after an actual server lifecycle change, and check the applied database migration. Then record the deployed commit, URL and observed results here. No contest entry has been sent by creating this source package or its submission draft.
