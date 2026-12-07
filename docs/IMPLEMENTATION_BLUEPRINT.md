# TANGLE — Product and implementation blueprint

**Decision date:** 7 December 2026  
**Competition:** Netlify Unwrapped, Track 1, holiday games  
**Status at authoring:** Research and implementation specification. The app has not yet been built or deployed. Subsequent implementation, test and deployment evidence must be reported separately; requirements below are not claims of completed work.

API names and phases below are proposed contracts. The implementation README and final evidence report are the source of truth for what actually ships; any departure from this specification must be explained there.

## 1. The product decision

**TANGLE is a cooperative holiday wrapping workshop. Everyone holds part of the instructions. Everyone controls part of the present. Only talking gets the gift wrapped correctly.**

Two to four people join a room from their browsers. The workshop contains a beautifully illustrated present whose shape, paper, ribbon and tag can change. Each player sees a different private instruction hand and operates assigned controls. Across three short parcel rounds, the group combines its clues and wraps the correct present together. Cozy mode is untimed. Rush mode adds an optional shared deadline. A clearly labelled guided solo demo lets one visitor understand the experience without pretending other humans are present.

The promise is a small, complete holiday occasion: quick to enter, satisfying to manipulate, and built around conversation. The gift is the shared activity. There is no purchasing, shipping, recommendation feed, gift-card custody or inference about real people's preferences.

The proposed defining advantage is **necessary cooperation that can be checked**. Every accepted puzzle has exactly one configuration satisfying all private hands. Removing any player's entire hand leaves multiple possibilities. The server also enforces control ownership. These properties do not establish that everybody will speak equally, or that the game is fun. They establish a sound foundation on which a playtest can assess those outcomes.

## 2. User jobs, evidence and assumptions

| User | Job to accomplish | Product response | Evidence status |
| --- | --- | --- | --- |
| Gathering host | Start an activity without becoming a technician | One room, short join code, clear readiness and three rounds | Design hypothesis; measure time to first interaction |
| Casual guest | Join without an account or installation | Nickname and browser link | Existing party-game convention, not novel [1] |
| Quiet participant | Have something useful to contribute | Necessary private hand plus exclusive controls | Mechanically testable; social benefit remains unproven |
| Mixed-confidence group | Enjoy a shared success without public embarrassment | Cooperative result, untimed default, hints and no individual leaderboard | Design hypothesis requiring observation |
| Judge visiting alone | Understand the game immediately | Honest guided demo followed by an invitation to test multiplayer | Review usability requirement |

Gift research suggests a useful boundary: recipients' actual preferences matter, and givers can overestimate the value of unsolicited surprises [2]. TANGLE avoids claiming to know the right material gift. Research on experiential gifts found relationship benefits during consumption of the experience [3]; it does not prove that digital wrapping, this game, or its animation creates those benefits. Our narrower goal is to make the shared session worth having.

The multiplayer design takes inspiration from an established family of cooperative information games. Keep Talking and Nobody Explodes separates information between players [4]. TANGLE uses original rules, visuals and content, a gentler wrapping premise, and browser-native controls. It must not copy a competitor's manuals, art, puzzles or terminology.

Spaceteam is an especially close precedent: teammates receive instructions for controls on other devices [15]. Overcooked establishes the appeal of shared production tasks in a cooperative setting [16]. TANGLE does not invent crossed controls or a cooperative workshop. Its narrower proposal combines generated wrapping puzzles with necessary information in each hand, phone browsers without a mandatory TV, cozy three-round sessions and independently reproducible puzzle checks. Whether that combination feels meaningfully better remains a playtest question.

## 3. Competition and why this direction survives scrutiny

| Alternative | What already exists | TANGLE's bounded distinction |
| --- | --- | --- |
| Secret Santa organizer | Elfster provides drawing, exclusions, wishlists and private claims [5] | Immediate play rather than exchange administration |
| Preference guessing | GiftList's November 2026 launch includes Mystery Q&A and anonymous “Who said it?” play [6] | Solving a shared physical-looking object with different information and controls |
| Play-to-reveal gift | Unfold offers interactive reveals and customization [7] | A repeatable group game with no real gift to prepare |
| Digital gift stealing | White Elephant Online manages wrapping, stealing and exchange rules [8] | Cooperation without purchases, shipping or forced trades |
| Phone party games | Jackbox already uses browser phones and private inputs [1] | Necessary clue contribution and an all-phone workshop; not a claim to invent phone play |

A gift-recommendation app would depend on recommendation quality and product availability. A clever reveal would face numerous close substitutes. A preference-optimizing swap could have practical value, but adds gift entry and ranking work before the fun. TANGLE offers the shortest route to a distinctive playable demonstration while making a live backend central.

The official showcase inspected during research listed entries credited to “Placeholder Builder A” through “Placeholder Builder L” [9]. These are not reliable evidence of actual competitors. We cannot establish that no similar submission exists, forecast first place, or assign fabricated competitive scores. The claim is that this is a deliberately chosen, defensible entry—not a verified uncontested category.

## 4. What Netlify gains

The rules give equal weight to creativity, meaningful primitive use and polish, after an eligibility check [10]. TANGLE must satisfy all three rather than treating technical complexity as a substitute for delight.

Netlify's November product messaging emphasizes running frontend and backend together and supporting long-running application workloads [11]. Our inference is that a visibly synchronized party game provides an understandable demonstration of that story. Users need not know infrastructure terminology. The judge-facing explanation should show how Server preserves private instructions, validates exclusive controls and synchronizes one room across devices. Database provides durability; **Netlify Server is the qualifying Track 1 primitive**.

## 5. Exact game and puzzle contract

Every parcel configuration has four independent attributes:

| Attribute | Allowed values |
| --- | --- |
| Box shape | square, tall, round, wide |
| Paper colour | cranberry, mint, gold, ice |
| Ribbon colour | cranberry, mint, gold, ice |
| Tag | star, heart, tree, bell |

There are 256 possible configurations. A server-side solver enumerates that finite space. Clues use an explicit, small predicate grammar: attribute equality or exclusion, allowed subsets, and selected relations between attributes. The visible wording is generated from the same structured predicate that the solver evaluates, preventing prose and logic from drifting apart.

For each round, the generator selects a target and candidate true clues, distributes them into two to four hands, and verifies:

1. The conjunction of every hand accepts exactly one configuration.
2. Removing any whole hand leaves at least two accepted configurations.
3. Every clue is true of the target and is rendered by a supported template.
4. All four controls have one owner; every participant owns at least one.
5. No single private response contains the target or another player's hand.

Two players receive two controls each; four receive one each; three split ownership 2/1/1. Rotate ownership between rounds where possible. Clues should often inform a control held by another participant, creating a reason to speak rather than simply filling in one's own answer. Do not claim the omission test proves that a player can never guess correctly alone.

Use bounded generation attempts and tested fallback puzzles for each group size. A fallback must satisfy the same solver checks. Keep the seed and solution server-side until the run ends. An optional post-game proof receipt may then expose the puzzle predicates and counts for independent verification without spoiling active play.

## 6. Core loop and screens

**Welcome:** Large animated gift, one sentence explaining cooperation, prominent “Start a workshop,” “Join a workshop,” and “Try the solo demo.” Avoid a long marketing landing page before play.

**Create:** Nickname, cozy/rush selection and a short privacy explanation. Cozy is preselected. Return a room link and human-readable join code. The host is also a normal player.

**Lobby:** Show connected participants, readiness, capacity and the join link. Start only with two to four ready humans. Lock joining after the game begins; reconnecting existing seats remains allowed. Allow the host to remove a mistaken lobby participant. Names are labels, never identity credentials.

**Workshop:** The present dominates the screen. Display the player's private hand, their owned controls, teammates' roles and a small parcel counter. A changed attribute animates gently and appears consistently on other screens. Show pending commands until acknowledged. Never allow animation to imply a rejected change succeeded.

**Checking:** A deliberate “Check the parcel” action asks the server to evaluate the configuration. A wrong attempt gives encouraging, non-spoiling feedback and lets the team continue. The result must not reveal which unseen clue failed. A correct attempt produces a brief wrapping celebration and a cooperative success message.

**Next parcel:** Acknowledge progress, rotate roles, then deal the next private hands. After three parcels, display a finished workshop scene, replay, invite-copy and optional proof information. Avoid scoring individuals against each other.

**Rush:** Use a server-owned deadline and remaining time derived from server timestamps. Define expiry clearly: the current parcel ends, the result records completion progress, and replay is offered. Do not silently extend a timer after reconnect. Cozy remains available without penalties or shaming language.

**Guided demo:** Explicitly say “Solo demo—you can explore every role.” Script the guidance, not fictional live player activity. Keep this state separate from multiplayer admission rules and proofs about human cooperation.

## 7. Festive art direction and accessibility

Use deep pine backgrounds, cranberry accents, mint highlights, warm gold and icy pale panels. The palette should feel festive without requiring snow, religious knowledge or Western trivia. Gift geometry, paper textures, ribbons and tags create the holiday identity. Use generous rounded typography and tactile controls; reserve decorative lettering for a short wordmark.

Render the present as original layered SVG/CSS or original prepared assets so its four states remain crisp and responsive. A ribbon settling, tag swinging and confetti on success should provide immediate delight. Motion must respect reduced-motion preferences. Sound is optional, off initially, and independently controllable.

Every colour choice needs a written name and a distinct visual treatment; colour alone must never communicate a clue or selection. Controls need keyboard access, visible focus, readable labels, comfortable touch targets and announced result messages. Private clues should remain readable at phone size without opening tiny tooltips. Test narrow screens, landscape, text zoom and on-screen keyboards. No microphone, camera, contacts or location permission is needed.

## 8. Architecture and production dependencies

**Frontend:** Vite and React, deployed as static assets on Netlify. Separate view components, connection state and domain types. Keep puzzle generation, target answers and role authorization out of the browser bundle. Only a clearly separated guided demo may contain its own disclosed demonstration content.

**Backend:** Node.js 24+ running on Netlify Server, with HTTP endpoints and an authenticated WebSocket channel. Netlify documents this runtime requirement and supports a single server entry file under `netlify/server/` [12][13]. Use the supported entry contract and configured port; do not substitute ordinary Functions and call that Server.

**Persistence:** Netlify Database in production. Store authoritative room snapshots, player capability hashes, revisions and processed command identifiers. Use a database transaction or compare-and-swap revision update for mutations; Netlify's database API exposes a connection pool for transactions [14]. In-memory sockets and caches are disposable, never the only room record.

**Development adapter:** A local file store permits development without production credentials. Label it explicitly in documentation and diagnostics. It is not production durability, not a cloud database, and not proof of a Netlify deployment. Production must fail clearly if durable storage is required but unavailable; never silently fall back to local files.

**No external content API is required.** There is no LLM dependency, payment API, product catalogue or email delivery requirement. Needed access is a Netlify account/team with Server availability, a connected project, Database provisioning and deployment authority. Exact credentials remain outside source control and client assets. Pin dependencies and record actual runtime versions in the later evidence report.

Server is documented as Early Access [12][13]. Verify deployment and reconnect behavior against the actual account before claiming readiness. Do not rely on assumed permanent process memory or a single instance. For this small-room release, a bounded revision-refresh mechanism may supplement local socket broadcasts so clients on different instances converge from database state. Measure its latency and state the implemented transport honestly.

## 9. API and data contract

Route names below define the intended responsibilities; the implementation may consolidate commands while preserving validation and privacy.

| Route/action | Request essentials | Response and checks |
| --- | --- | --- |
| `POST /api/rooms` | nickname, mode | room code and player session; capacity/rate validation |
| `POST /api/rooms/:code/join` | nickname | new seat/session only in an open lobby |
| `GET /api/rooms/:code` | authenticated session | public room plus only that player's private projection |
| `POST /api/rooms/:code/commands` | command ID, expected revision, action, payload | validated committed revision or actionable rejection |
| WebSocket subscribe | authenticated room membership | initial projection, revisioned updates, heartbeat |
| `GET /api/rooms/:code/proof` | membership, completed phase | redacted audit or completed-puzzle proof; no active secrets |
| `DELETE /api/rooms/:code` | host capability | close room, delete retained gameplay data |

Commands include readiness, start, change owned attribute, check parcel, advance round, replay and close. A public projection contains phase, mode, round, present attributes, player names/roles, connectivity, revision and timing. A private projection adds only the caller's clue hand and authorized controls. Exclude secrets even when serializing error details or reconnect snapshots.

Use structured error codes for stale revision, wrong phase, invalid value, unauthorized control, full room, expired session and missing room. Never trust client player IDs, proposed targets, completion assertions or timestamps. Duplicate command IDs must return the earlier result without repeating a transition. A stale command should trigger a resync rather than silently overwrite newer work.

## 10. Identity, privacy and failure handling

Generate high-entropy per-player capability tokens. Store only hashes server-side and transmit tokens over TLS. Prefer secure HttpOnly same-site cookies; if a WebSocket authentication message is used, authenticate before subscribing and never put bearer secrets in shared invite URLs. A join code admits a new lobby member; it is not the host's credential. The host cannot request teammates' private hands.

Retain only nicknames, game state, connection metadata and operational diagnostics. Propose a 24-hour room lifetime, disclose it, and implement expiry deletion. Provide host deletion and leave behavior. Do not log tokens, full private clue payloads or unnecessary IP histories. Limit nickname length, render it as text, restrict payload sizes, validate origins and rate-limit room creation and commands.

On connection loss, retain the seat and show a reconnecting state. Reauthenticate, fetch the current durable revision and replace stale local state. If a player is missing, explain the problem and allow a deliberate new game; do not silently disclose their hand or transfer controls mid-puzzle. Persist a transition before broadcasting success. Database failures should preserve the last confirmed board and show a retry message, not invent successful actions.

## 11. Verification: what can actually be proven

| Claim | Required independent check |
| --- | --- |
| Exactly one solution | Enumerate all 256 configurations for every generated and fallback fixture |
| Every hand contributes necessary information | Remove each hand in turn and assert more than one solution |
| Controls are exclusive | Send another role's change directly to the API and verify rejection |
| Private information stays private | Inspect separate player responses, socket frames, errors and built client assets |
| Durable reconnect | Restart the backend, reconnect both clients and compare committed revision/state |
| Safe concurrency | Race different controls, duplicate commands and round-advance requests; assert one coherent outcome |
| Guided demo is honest | Confirm labels and absence of fabricated humans or multiplayer success claims |
| Deployed app works | Verify public Netlify URL, actual Server execution and production storage |

Use deterministic seeds, a public test command and a saved machine-readable test summary. Include boundary cases for two, three and four players, late joining, malformed commands, host restrictions, expired rooms and rushing through phase transitions. Browser checks should cover the complete three-parcel flow at desktop and mobile widths. Record observed numbers only after running the checks; do not pre-fill pass counts or latency results.

## 12. Human playtest and release gate

Run at least two small sessions if participants are available: one pair and one group of three or four, including someone unfamiliar with logic games. Explain only the homepage instructions. With consent, note time to join, time to understand a clue, who speaks, mistaken control attempts, requests for help, completion and whether people voluntarily want another round.

Ask each participant: “What did you think you were trying to do?”, “When did you need another person?”, “What felt confusing?”, and “Would you choose this at a gathering?” These questions are more useful than asking whether the idea sounds good. Proposed targets are joining within a minute and understanding the first round within two minutes; they are hypotheses, not current performance claims.

Ship only if the full loop works, private data boundaries pass, the storage mode is accurately identified, and the multiplayer invitation works between independent browser sessions. If no human test occurs, report that explicitly. Technical tests cannot replace observed enjoyment.

## 13. Judge demo and submission package

**Suggested 90-second demonstration:** Open the holiday workshop and state the one-sentence premise. Join a second independent browser. Show that each person has different instructions and controls. Make a change on one screen and show the other update. Agree on a parcel, celebrate the reveal, then briefly display the proof test and reconnect behavior. Finish with the three completed parcels and a replay invitation. Keep infrastructure explanations outside ordinary gameplay.

Prepare the live Netlify URL, app name, one-line description, Games theme, Netlify Server selection, team slug, teammate information if applicable, screenshot or Loom and repository link. The rules require a new app from December 1 onward, meaningful primitive use and public free access through December 31. Track 1 closes December 7 at 11:59 p.m. PT—December 8 at 8:59 a.m. in Nigeria. Freeze production deployments after the deadline until winners are announced [10].

The final evidence report should distinguish **implemented**, **tested locally**, **verified on Netlify**, **human-tested**, and **not yet verified**. Include the exact deployment URL and commit only when available. A local build or preview is not a submitted or qualifying live app. User approval for building does not authorize inventing their personal submission details or accepting contest terms on their behalf.

## Sources

[1] Jackbox, phone party games and browser joining: https://www.jackboxgames.com/page/phone-party-games

[2] Gino and Flynn, *Give them what they want: The benefits of explicitness in gift exchange*, Stanford research record: https://www.gsb.stanford.edu/faculty-research/publications/give-them-what-they-want-benefits-explicitness-gift-exchange

[3] Chan and Mogilner, *Experiential Gifts Foster Stronger Social Relationships than Material Gifts*, original research: https://www.anderson.ucla.edu/sites/default/files/documents/areas/fac/marketing/mogilner/Chan%20Mogilner%20JCR%202016%20Experiential%20Gifts.pdf

[4] Keep Talking and Nobody Explodes, official remote-play explanation: https://keeptalkinggame.com/how-to-play-remotely/

[5] Elfster, official product explanation: https://www.elfster.com/how-elfster-works/

[6] GiftList, November 7, 2026 announcement: https://giftlist.com/newsroom/secret-santa-launch-2026

[7] Unfold, official product page: https://playtoreveal.app/en

[8] White Elephant Online, official mechanics: https://support.whiteelephantonline.com/hc/en-us/articles/4412425401751-How-it-all-Works

[9] Netlify Unwrapped showcase, inspected December 7, 2026; placeholder labels limit interpretation: https://www.netlify.com/unwrapped/showcase/

[10] Netlify Unwrapped official rules: https://www.netlify.com/unwrapped/rules/

[11] Netlify, *Inside the new Netlify*, November 18, 2026: https://www.netlify.com/blog/inside-the-new-netlify/

[12] Netlify Server configuration and runtime: https://docs.netlify.com/build/server/configuration/

[13] Netlify Server API and entry contract: https://docs.netlify.com/build/server/api/

[14] Netlify Database API and transactions: https://docs.netlify.com/build/data-and-storage/netlify-database/api/

[15] Sleeping Beast Games, Spaceteam developer-published store description: https://play.google.com/store/apps/details?id=com.sleepingbeastgames.spaceteam

[16] Team17, Overcooked official product page: https://www.team17.com/games/overcooked

All product and platform facts above were checked against their primary pages during research. User outcomes, naming, visual choices, mechanics and performance targets are proposed design decisions unless explicitly identified as observed evidence in a later report.
