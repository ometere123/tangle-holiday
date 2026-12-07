# Tangle - submission draft

**Status:** Draft only. Nothing has been submitted. Replace the pending deployment fields only after a public Netlify deployment has been verified. Do not claim the local adapter, emulator or source archive is a production deployment.

## Submission fields

| Field | Draft value |
| --- | --- |
| App name | Tangle |
| One-line description | A cooperative holiday wrapping game where everyone holds a different clue, controls a different part of the present, and wraps three parcels together. |
| Track | Track 1 |
| Theme | Holiday games |
| Featured primitive | Netlify Server |
| Live URL | Pending verified public Netlify deployment |
| Netlify team slug | Supply the actual deployment owner's team slug |
| Entrant and teammate details | Supply the eligible entrants' real details |
| Repository link | Supply the final reviewable repository URL if available; optional under the rules |
| Demo/screenshot | Record from the final deployed version after the multiplayer smoke test |
| Test credentials | No account login is required; judges can create a room and join it from a second browser, or choose the clearly labelled solo demo |

## App description

Tangle turns a holiday gathering into a small cooperative wrapping workshop. Two to four people join in their browsers, receive different private instructions and control different parts of one present: shape, paper, ribbon and tag. Talking is how the group brings the order together. Three parcels, rotating duties and a cheerful delivery shelf give the session a complete beginning and ending.

Cozy mode has no timer. Rush mode uses an authoritative two-minute deadline per parcel. Optional hints and a separately labelled solo demo help people learn the game. No shopping, installation or AI service is required.

## How the featured primitive powers the app

**Use after deployment verification:** Netlify Server runs Tangle's authoritative multiplayer game. It authenticates each seat, deals only that player's private clues, enforces exclusive controls, validates every move, checks completed parcels and synchronizes the workshop over WebSockets. It controls round transitions and Rush deadlines. Netlify Database persists the room so the authoritative state is separate from socket connections and process memory.

Server is essential to the game mechanic: the app needs private per-player information and one agreed shared parcel. Database is supporting storage; **Server is the qualifying Track 1 primitive**. The project has no dependency on an AI model or content API.

## What is distinctive, stated precisely

Every original puzzle is exhaustively checked across its 256 possible parcels. All clue hands together identify exactly one answer; removing any entire hand leaves multiple possibilities. Completed games produce a downloadable receipt that judges can recompute with an independent predicate enumerator.

That claim applies to original clues before hints or shared messages. It proves puzzle logic, not enjoyment, equal social participation or impossibility of guessing. The game acknowledges crossed-control and cooperative-game precedents rather than claiming to invent them.

## Suggested 90-second demonstration

| Time | Show | Explain |
| --- | --- | --- |
| 0-10 seconds | Festive workshop home and one sentence of instructions | “Everyone has part of the instructions and part of the present.” |
| 10-25 seconds | Create a room; join from a second independent browser | Browser access and real multiplayer; no account required |
| 25-45 seconds | Show distinct private hands and owned controls | One person knows what another person must change |
| 45-60 seconds | Change a parcel attribute and check the completed order | Server-enforced ownership, synchronized state and a shared success |
| 60-75 seconds | Briefly show another round, rotated duties and the finished shelf | A short complete cooperative session |
| 75-90 seconds | Show the proof receipt and a verification command | Original-clue uniqueness and whole-hand omission counts are independently recomputable |

Use a complete prerecorded session if fitting all three rounds into 90 seconds requires editing. Do not stage fake remote players, hide failures, or label the solo demo as live multiplayer. A technical appendix can show network projections, unauthorized-control rejection and reconnect separately.

## Independent verification for judges

With Node.js 24+ and the source repository:

```bash
npm ci
npm test
npm run build
node scripts/audit-puzzles.ts --seeds 256
```

After a completed game, download its JSON proof:

```bash
node scripts/audit-puzzles.ts --receipt /path/to/tangle-ABC234-proof.json
```

Inspect the live clients' network responses: each active player should receive only their own clues, with no master seed, future answer or other player's unrevealed hand. A valid seat requesting another role's attribute change should receive a rejection. The local test suite covers these boundaries; a deployed demonstration must use the actual public site.

## Before sending the entry

- Verify the public Netlify URL, actual Server execution, applied Database migration and full multiplayer loop.
- Review `docs/VERIFICATION_REPORT.md` for the final evidence and remaining limitations.
- Confirm entrant eligibility, teammate consent and the correct Netlify team.
- Record a screenshot or Loom from the final version and describe actual behavior only.
- Keep the app public and free through December 31, 2026.
- Submit before Track 1 closes: December 7 at 11:59 p.m. Pacific Time, or December 8 at 8:59 a.m. Nigeria time.
- After the deadline, freeze production deployments until the winners are announced, subject to the official rules.

Official rules: https://www.netlify.com/unwrapped/rules/  
Submission form: https://www.netlify.com/unwrapped/submit/

This document is preparation, not a submitted entry or an acceptance of contest terms.
