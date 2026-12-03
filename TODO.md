# Wits and Wagers — TODO

This file tracks what's done and what's next. Each task cites the [SPEC.md](SPEC.md) requirement IDs it delivers and, where relevant, the [ARCHITECTURE.md](ARCHITECTURE.md) decision it depends on. Tick a task in the same commit that completes it. Add new tasks only if they map to a spec ID; if they don't, update the spec first.

## Phase 0 — Planning

- [x] Product spec with requirement IDs — [SPEC.md](SPEC.md)
- [x] Architecture, pillars and decisions AD-1–AD-13 — [ARCHITECTURE.md](ARCHITECTURE.md)
- [x] `.gitignore`
- [x] Resolve the open questions that blocked Phase 1: buzzers go live on Show question (G-4), player limit default 5 (R-7, R-8), sub-categories deferred (C-8)
- [x] Hosting decision: self-hosted, local first, Cloudflare Tunnel for game nights (N-9, N-10, AD-12)

## Phase 1 — Core game

### Scaffolding
- [ ] npm workspaces: `packages/shared`, `packages/server`, `packages/client` (AD-3)
- [ ] TypeScript, ESLint, Prettier and Vitest configured across workspaces (AD-3, AD-11)
- [ ] Vite + React client builds; the server serves the built client (AD-4)
- [ ] `npm run dev` runs server and client together
- [ ] Production mode: one process serves the built client and Socket.IO on one port; `PORT`/`HOST` env, binds `0.0.0.0`, logs LAN URLs on start (N-9, AD-12)
- [ ] Client connects to its own origin, with no hard-coded server URL (AD-12)
- [ ] Join URL resolution: `PUBLIC_URL` env → display origin (if not localhost) → first LAN address; sent in the display view (R-9, AD-13)
- [ ] README: run locally, join from phones on the same Wi-Fi, expose via `cloudflared tunnel --url`, set `PUBLIC_URL` to the tunnel hostname; note to tell players which address to use (N-7, N-9, AD-12, AD-13)

### Shared rules and protocol (`packages/shared`)
- [ ] Protocol message types: client intents and per-role server views (AD-3, AD-5)
- [ ] Question-set Zod schema + types (C-1, C-2, AD-9)
- [ ] Rules: score a judged answer — right +value, wrong 0 (G-7, G-8)
- [ ] Rules: advance to the next player in buzz order for a steal (G-9)
- [ ] Unit tests for all rules (AD-11)

### Server (`packages/server`)
- [ ] Lobby creation: unique 4-digit lobby code + 8-character host code + player limit, default 5 (G-1, R-2, R-4, R-8, AD-8)
- [ ] Host connections take no player seat, score or buzzer (R-7)
- [ ] Refuse a join when the lobby is full; a disconnected player keeps their seat (R-8)
- [ ] Join flow: player by lobby code + name; controller by host code; session tokens (R-2, R-3, AD-8)
- [ ] Reconnect with a session token restores identity and score (N-5)
- [ ] Game state machine: LOBBY → BOARD → QUESTION_SELECTED → BUZZING → ANSWERING → BOARD → GAME_OVER (AD-1)
- [ ] `showQuestion` opens buzzing before the views go out; early buzzes dropped with no penalty; server receipt order, dedupe, ack with position (G-4, G-5, AD-6)
- [ ] Judge Right/Wrong, pass to next (steal), close question (G-6–G-9)
- [ ] Manual score correction (G-12)
- [ ] End game + final standings (G-13)
- [ ] View projector per role; answer only in controller views (R-6, N-4, AD-5)
- [ ] Privacy tests: player and display views never contain answers (AD-5, AD-11)
- [ ] Clean up idle games (AD-7)
- [ ] Load the built-in starter question set (C-3)

### Client (`packages/client`)
- [ ] Landing page: create game / join with code; `?code=1234` pre-fills the lobby code (R-1, R-2, R-9)
- [ ] Role router → PlayerView / DisplayView / ControllerView (R-1, AD-4)
- [ ] PlayerView: big buzzer, armed/locked states, instant local confirmation + vibration, own score (N-1, N-6)
- [ ] Join QR on the display: large on the lobby screen with the URL and code beside it; small in a corner of the board while seats are free (R-9, R-10, AD-13)
- [ ] DisplayView: lobby (code + players), Jeopardy board, question screen, buzz order, scoreboard (G-1, G-2, G-3, G-5, G-11, N-8)
- [ ] Host lobby setup: player limit (default 5) (R-8)
- [ ] ControllerView: board picker, question + answer preview, Show question, Right/Wrong, pass to next, close, score correction (R-3, G-3, G-4, G-6–G-9, G-12)
- [ ] Single-device host mode: display + controls with an answer reveal toggle (R-5)
- [ ] Right/Wrong sounds and effects on the display; audio unlocked on first tap (G-10, AD-10)
- [ ] Jeopardy-style theme: blue grid, gold values (N-8)

### Content
- [ ] Starter question set: at least 6 categories × 5 values (C-3)

### Verification
- [ ] Manual playtest: one display, one controller, three phones on the same Wi-Fi, all joining by QR (N-3, R-9)
- [ ] Manual playtest: display screen-shared to a Discord call, remote players joining through a Cloudflare quick tunnel (N-3, N-7, N-9)

## Phase 2 — Content tools

- [ ] Export the current question set as JSON (C-4, AD-9)
- [ ] Import a question set from a JSON file, with validation errors shown to the host (C-4, AD-9)
- [ ] Pre-game setup screen: include/exclude categories (C-5)
- [ ] Random bonus questions, picked at game start and hidden until selected (C-6, C-7)
- [ ] Sub-categories (e.g. Anime → Villains): schema version bump + migration, and decide how they appear on the board (C-8, AD-9)
- [ ] Resolve open questions: bonus multiplier and count, file format (SPEC §7)

## Phase 3 — Wagering

- [ ] Resolve open questions: wagers on steals, revealing bets afterwards, bonus value vs cap, bet timer (SPEC §7)
- [ ] Rules: stake limits 0..min(⌊value/2⌋, points); 0 points = auto pass (W-3, W-4, W-5)
- [ ] Rules: settlement for Right/Wrong calls (W-8)
- [ ] Unit tests reproducing the SPEC §4 worked example (W-8)
- [ ] WAGERING state between buzz and answer; host can close early; missing bets pass (W-1, W-7)
- [ ] Per-game wagering toggle in host setup (W-9)
- [ ] Private wager form on phones, excluding the player answering (W-2, W-6)
- [ ] Privacy tests: no view except the bettor's contains a bet while wagering is open (W-6, AD-5)
- [ ] Display shows "waiting for bets: n of m" without revealing any bet (W-6, W-7)

## Done log

| Date | What | Spec IDs |
| --- | --- | --- |
| 2026-12-03 | Decisions: join QR on the display (AD-13); buzz latency between LAN and tunnel players handled by the host, not the app | R-9, R-10, N-7 |
| 2026-12-03 | Decisions: buzzers live on Show question, player limit default 5, host is facilitator, sub-categories deferred, self-hosting (AD-12) | G-4, R-7, R-8, C-8, N-9, N-10 |
| 2026-12-03 | Planning docs: SPEC.md, ARCHITECTURE.md, TODO.md, .gitignore | — |
