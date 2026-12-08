# Tangle

**Some gifts take all of us.**

Tangle now includes an optional personal Gift World: collaboratively build a snowy memory house, friendship tree and promise lantern with your real puzzle controls. Add private memories, photos, optional memory questions and dated invitations before sealing. The recipient receives a separate private link and can open without completing the game. The completed world can be exported as an offline keepsake. No AI or payments required. [Gift World documentation](docs/GIFT_WORLD.md).

Tangle is a cooperative holiday wrapping game for two to four people. Everyone has a private part of the order and controls a different part of the present. Read your clues, talk to your friends, and deliver three parcels together.

The defining mechanic is checkable: every original order has exactly one valid parcel, and removing any player's whole clue hand leaves multiple possibilities. This is a property of the original clues, before optional hints or shared messages. It does not make guessing impossible or establish that players will find the game enjoyable.

Built for **Netlify Unwrapped 2026, Track 1: Holiday games**, using **Netlify Server** for the authoritative multiplayer game and **Netlify Database** for production persistence. No AI model, shopping API, email service, payment service, or content API is required.

**Delivery status:** The original game was deployed and passed the hosted production smoke suite. The Gift World release adds a dedicated CI and hosted verification workflow; consult [GitHub Actions](https://github.com/ometere123/tangle-holiday/actions) for its observed status. Browser validation is separate.

## Start locally

Use **Node.js 24 or newer** and npm. Install the exact locked dependencies from the project root:

```bash
npm ci
npm run dev
```

Open **http://localhost:5173**. Vite serves the frontend and proxies `/api` requests and WebSockets to the backend at **http://localhost:8787**. `npm run dev` runs both processes; stop them with Ctrl+C.

For a production frontend build served by the local backend:

```bash
npm run build
npm start
```

Open **http://localhost:8787**. `build` type-checks the project and creates `dist/`; `start` serves that directory together with the API. It is still the **local-file development adapter**, not a Netlify deployment.

Local rooms persist in `.tangle-local/rooms.json`. `TANGLE_LOCAL_DATA` can select another local path; `TANGLE_PORT` changes the standalone local server's port. The default Vite proxy expects port 8787. No `.env` file or production credentials are needed for the ordinary local workflow. Keep local room data and secrets out of source archives.

To test real multiplayer on one computer, use independent browser profiles or a normal and private browsing session. The room code admits new players only while the lobby is open. An existing seat reconnects using its original tab's private session token.

## What is implemented

| Feature | Behaviour |
| --- | --- |
| Workshop lobby | Six-character invitation code, nickname entry, two to four real players, host-controlled start |
| Private clues | Each player receives only their own active hand; other players' controls and names are public |
| Wrapping controls | Box shape, paper colour, ribbon colour, and tag; server-enforced ownership rotates each round |
| Cozy | Untimed play; the default mode |
| Rush | A server-owned two-minute deadline per parcel; expiry closes the current parcel and permits progression |
| Solo demo | Explicitly labelled practice; one human controls all tools and can reveal three fictional helper hands |
| Checking | The server evaluates the complete parcel; a wrong check gives non-spoiling feedback |
| Hints | Up to two shared hints per parcel; they intentionally disclose extra information and affect team stars |
| Team result | Up to three stars per solved parcel; mistakes and hints reduce stars, with a minimum of one for a solved parcel |
| Party chat | Up to 200 characters per message; the most recent 40 messages are retained with the room |
| Finished parcels | Three-parcel delivery shelf, round recaps, an explanation of clue necessity, and downloadable proof |
| Reconnect | Session resume, authenticated WebSocket updates, revision-aware actions and state refresh |
| Presentation | Responsive original SVG/CSS gift art, labelled colours, keyboard controls, reduced-motion support, optional sound initially off |
| Closing | The host can close and delete the workshop, including its chat; replay creates a fresh workshop |

There is no individual competitive leaderboard, account registration, voice recording, or gift purchase. The implementation does not include lobby kick controls, readiness voting, or transferring a missing player's seat. Those were possible extensions in the initial blueprint, not shipped API actions.

## Netlify deployment

Deploy the **full source project**. Publishing only `dist/` produces the frontend without its multiplayer service or database migration.

Netlify's [Server quickstart](https://docs.netlify.com/build/server/get-started/) requires Node.js 24+ and Netlify CLI **27.17.0 or newer** for the documented Server workflow. The lockfile pins a compatible CLI. Server is an Early Access product; confirm availability on the intended Netlify team.

### CLI or repository deployment

Authenticate to the Netlify account/team that should own the project:

```bash
npm ci
npx netlify login
```

For an existing Netlify project, link this directory:

```bash
npx netlify link
```

Then build and publish the complete app:

```bash
npm run deploy
```

This runs `netlify deploy --build --prod`. If a project has not been linked, use the CLI's project-selection/creation flow. A connected Git repository can instead use the included build configuration. An authorized signed-in account is required; credentials must never be committed or placed in `VITE_` variables.

`netlify.toml` sets `npm run build`, the `dist` publish directory, Node 24, and `/api/*` routing to the Server entry at `netlify/server/index.ts`. The entry exports the actual Node HTTP server and registers graceful shutdown with `@netlify/server`. Hash-based room links avoid a catch-all SPA rewrite that would intercept API traffic. See [Server configuration](https://docs.netlify.com/build/server/configuration/).

### Signed-in source ZIP upload

[Netlify Drop](https://app.netlify.com/drop) also accepts a source folder or ZIP that needs a build **when the uploader is signed in**. Netlify documents framework detection and building source uploads in its [Drop quickstart](https://docs.netlify.com/start/quickstarts/netlify-drop-quickstart/).

Upload the complete source package containing `package.json`, `package-lock.json`, `netlify.toml`, `src/`, `game/`, `shared/`, `netlify/server/`, and the database migration. Verify that the resulting deployment includes Server and Database; a static page alone is insufficient. Check the project's visibility because a team's private-by-default setting may keep a successful upload private.

### Production storage and migration

Production uses `NetlifyDatabaseRepository`, with transactional Postgres row locks for room changes. It never silently falls back to local files or process memory.

Netlify Database must be available to the project, and the included migration must create `tangle_rooms`:

```text
netlify/database/migrations/0001_create_rooms.sql
```

Netlify documents automatic database provisioning and deploy-time migration handling in the [Database overview](https://docs.netlify.com/build/data-and-storage/netlify-database/) and [migration guide](https://docs.netlify.com/build/data-and-storage/netlify-database/migrations/). Confirm that the migration was applied to the actual production database before declaring the app ready. Database compute and bandwidth consume plan credits.

`GET /api/health` identifies the runtime and selected storage adapter. It is a diagnostic endpoint, not a database write/read readiness test. Complete a real create/join/play/reconnect flow on the public Netlify URL to verify production operation. The configured single-instance ceiling keeps this release's in-memory rate limits bounded; increasing scale requires renewed deployment and concurrency checks.

## Architecture and API

| Source | Responsibility |
| --- | --- |
| `src/` | React interface, original gift rendering, HTTP client, authenticated WebSocket and tab session |
| `shared/catalog.ts` | Public vocabulary and parcel attributes |
| `shared/types.ts` | API actions, views, phases, events and audit types |
| `game/puzzle.ts` | Private puzzle generation, predicate evaluation and exhaustive verification |
| `netlify/server/game.ts` | Authoritative room rules, authorization, timing, scoring and private projections |
| `netlify/server/app.ts` | HTTP routes, WebSockets, origin checks, limits and lifecycle |
| `netlify/server/repository.ts` | Explicit local-file adapter and production Postgres adapter |
| `tests/` | Puzzle and server regression checks |

Room phases are `lobby`, `playing`, `round-complete`, and `complete`. `RoomView` carries public players/controls, parcel state, server time, revision, feedback, chat, team score and completed recaps. Its `me` field adds only the requesting player's active clues. A completed round can expose its own certificate; the full three-round audit stays locked until the game completes. Future-round seeds remain private.

| Endpoint | Purpose |
| --- | --- |
| `POST /api/rooms` | Create with `{ name, mode: "cozy" \| "rush", demo?: boolean }`; returns room and private session |
| `POST /api/rooms/:code/join` | Join an open real-player lobby with `{ name }` |
| `GET /api/rooms/:code` | Fetch the authorized player's current view |
| `POST /api/rooms/:code/actions` | Apply `{ action, expectedRevision, requestId }` |
| `GET /api/rooms/:code/audit` | Download the completed game's JSON proof |
| `DELETE /api/rooms/:code` | Host-authorized room deletion |
| `GET /api/health` | Runtime/adapter diagnostics |
| WebSocket `/api/live` | Send `{ type: "auth", code, token }` first; receive `state`, `error` and `pong` events |

Protected HTTP requests use `Authorization: Bearer <private-seat-token>`. Bearer credentials never belong in invitation links. Every action request has an expected revision and a unique request ID so conflicting or duplicate commands do not silently overwrite state.

The exact action union is:

| Action | Payload and authority |
| --- | --- |
| `start` | Host only, lobby with enough participants |
| `set` | `attribute`, `value`; only the attribute's current owner, except the explicit solo demo |
| `check` | Evaluate the active parcel; repeated checks are throttled |
| `advance` | Host only, after the current round ends |
| `hint` | Publish the next available hint during play |
| `demo-clue` | `playerIndex: 1 \| 2 \| 3`; reveal a fictional helper only in demo mode |
| `chat` | `text`; a short room message |

## Reproduce the puzzle evidence

The four attributes each have four values, producing exactly 256 possible parcels. Every generated puzzle is verified before use. The verifier checks the unique solution, every whole-hand omission, the declared answer, text/predicate consistency, exclusive controls and round rotation.

```bash
npm test
npm run audit:puzzles
node scripts/audit-puzzles.ts --seeds 256
```

After finishing a game, choose **Download game proof**, then independently check the downloaded receipt:

```bash
node scripts/audit-puzzles.ts --receipt /path/to/tangle-ABC234-proof.json
```

The receipt audit accepts the backend's `tangle-audit-v1` format, enumerates every parcel using a second predicate implementation, prints JSON, and exits unsuccessfully if verification fails. It does not establish that a file came from a particular deployed server.

**Metadata matters:** internal candidate-pool positions depend on the chosen answer. Exposing those positions in clue IDs could leak information beyond the written clue. After final dealing, the engine replaces them with `hand-{seat}-clue-{ordinal}` identifiers and the verifier rejects unsafe IDs. A regression fixture covers the discovered leak.

The certificate applies to the **original private clue set**. Hints, chat, revealed demo hands, and completed-round disclosures add information intentionally. Correct logical omission counts do not prove that everyone speaks, that guessing is impossible, or that a session is enjoyable.

For current observed results and deployment status, consult [the verification report](docs/VERIFICATION_REPORT.md), [test output](docs/test-results.txt), and [the generated-puzzle audit](docs/puzzle-audit.json). Re-run the commands after changing game logic rather than relying on historical counts.

## Privacy, persistence and limits

The app stores nicknames, game state, chat, timing and hashed seat credentials. The browser keeps the actual token in `sessionStorage`; it is a capability for that seat, not an account or password. Closing the original tab can lose access to that seat. Anyone with a room code can join while its lobby is open.

Rooms become inaccessible **24 hours after creation**. Expired records are removed when accessed, during active-room reconciliation, and when new rooms are created. Cleanup is activity-driven; physical removal is not promised at the exact expiry second while the service is idle. The host can deliberately delete a room earlier. Downloaded proofs are separate files under the downloader's control.

No advertising or analytics SDK is included. Camera, microphone, location, contacts and email access are unnecessary. Hosting providers may retain operational logs under their own policies. Use nicknames and keep sensitive information out of chat.

The application includes origin validation, input/body limits, rate limits, per-seat authorization, transactional production mutations and private projections. Those controls are scoped to this small-room release; they are not a claim of a completed independent security audit or large-scale load certification.

## Delivery status and hackathon use

The [implementation blueprint](docs/IMPLEMENTATION_BLUEPRINT.md) records the researched design and its assumptions. This README describes the implemented contract. The verification report distinguishes local tests, production checks and outstanding work.

A local build, a source ZIP, and a static preview do not by themselves establish a live qualifying Netlify deployment. Treat public Netlify verification and human enjoyment testing as pending unless the verification report records their completion. There is no guarantee of a prize or claim that no competing submission uses similar mechanics.

For a submission, use the public Netlify URL, select **Holiday games / Netlify Server**, and demonstrate two independent players receiving different clues and controlling one shared parcel. Follow the [official hackathon rules](https://www.netlify.com/unwrapped/rules/) for eligibility, availability and the post-deadline production freeze. Uploading this repository does not itself submit an entry or accept contest terms.
