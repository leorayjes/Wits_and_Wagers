# Wits and Wagers — TODO

This file tracks what's done and what's next. Each task cites the [SPEC.md](SPEC.md) requirement IDs it delivers and, where relevant, the [ARCHITECTURE.md](ARCHITECTURE.md) decision it depends on. Tick a task in the same commit that completes it. Add new tasks only if they map to a spec ID; if they don't, update the spec first.

## Phase 0 — Planning

- [x] Product spec with requirement IDs — [SPEC.md](SPEC.md)
- [x] Architecture, pillars and decisions (now AD-1–AD-14) — [ARCHITECTURE.md](ARCHITECTURE.md)
- [x] `.gitignore`
- [x] Resolve the open questions that blocked Phase 1: buzzers go live on Show question (G-4), player limit default 5 (R-7, R-8), sub-categories deferred (C-8)
- [x] Hosting decision: self-hosted, local first, Cloudflare Tunnel for game nights (N-9, N-10, AD-12)

## Phase 1 — Core game

Merged to `main` on 2026-12-03. The items still open below can be finished later without blocking Phase 2.

### Scaffolding and tooling
- [x] npm workspaces: `packages/shared`, `packages/server`, `packages/client`; shared code consumed as TypeScript source (R-1, N-4, AD-3)
- [x] TypeScript, ESLint, Prettier and Vitest configured across workspaces (N-4, AD-3, AD-11)
- [x] Vite + React client; nothing to install on phones (R-1, N-2, AD-4)
- [x] `npm run dev` runs server and client together; Vite proxies sockets so the browser sees one origin (N-9, AD-12)
- [x] Production mode: one process serves the built client and Socket.IO on one port; `PORT`/`HOST` env, binds `0.0.0.0`, logs LAN URLs on start (N-9, N-10, AD-12)
- [x] Client connects to its own origin, with no hard-coded server URL (N-9, AD-12)
- [x] Join URL resolution: `PUBLIC_URL` env → display origin (if not localhost) → that origin's port on the first LAN address; sent in host views (R-9, AD-13)
- [x] Spec trace check (`npm run check:spec`) and git hooks: pre-commit runs every check, commit-msg requires a `Spec:` trailer (T-1–T-4, AD-14)
- [x] CI on GitHub Actions: checks on Ubuntu and Windows, plus the `Spec:` line on every new commit (T-5, AD-15)
- [ ] Protect `main` on GitHub so the CI checks must pass before merging (T-5). This is a repository setting for the owner.
- [x] README: run locally, join from phones on the same Wi-Fi, expose via `cloudflared tunnel --url`, set `PUBLIC_URL`; tell players which address to use (N-7, N-9, AD-12, AD-13)

### Shared rules and protocol (`packages/shared`)
- [x] Protocol message types: client intents, acks and per-role views (R-6, N-4, AD-3, AD-5)
- [x] Question-set Zod schema + types, with readable errors (C-1, C-2, AD-9)
- [x] Rules: score a judged answer — right +value, wrong 0 (G-7, G-8)
- [x] Rules: next player in buzz order for a steal (G-9)
- [x] Unit tests for all rules (G-7–G-9, R-8, AD-11)

### Server (`packages/server`)
- [x] Lobby creation: unique 4-digit lobby code + 8-character host code + player limit, default 5 (G-1, R-2, R-4, R-8, AD-8)
- [x] Host connections take no player seat, score or buzzer (R-7)
- [x] Refuse a join when the lobby is full; a disconnected player keeps their seat and can reclaim it by name (R-8, N-5)
- [x] Join flow: player by lobby code + name; controller by host code; session tokens (R-2, R-3, AD-8)
- [x] Reconnect with a session token restores identity and score (N-5)
- [x] A controller joining switches single-device hosts to display-only, so the shared screen stops receiving answers (R-3, R-5, R-6)
- [x] Game state machine: LOBBY → BOARD → QUESTION_SELECTED → BUZZING → ANSWERING → BOARD → GAME_OVER (G-1–G-13, AD-1)
- [x] Show question opens buzzing; early buzzes dropped with no penalty; server receipt order, dedupe, ack with position (G-4, G-5, AD-6)
- [x] Judge Right/Wrong, automatic pass to the next in buzz order, reopen buzzing when the order runs out, close question (G-6–G-9)
- [x] Manual score correction (G-12)
- [x] End game + final standings; game ends when the board is cleared (G-13)
- [x] View projector per role; answer only in host views with controls (R-6, N-4, AD-5)
- [x] Privacy tests: player and display views never contain answers or the host code (R-4, R-6, N-4, AD-5, AD-11)
- [x] Clean up idle games after 2 hours (G-1, AD-7)
- [x] Load the built-in starter question set at start-up, validated (C-3, AD-9)
- [x] End-to-end socket tests: create, join, buzz, judge, limit, reconnect, controller hand-off (G-4–G-9, R-3, R-8, N-5)

### Client (`packages/client`)
- [x] Landing page: join with code + name; `?code=1234` pre-fills the code; host create and controller join (R-1, R-2, R-3, R-9)
- [x] Role router → PlayerView / DisplayView / ControllerView (R-1, AD-4)
- [x] PlayerView: big buzzer, live/queued/answering/out states, instant local confirmation + vibration, own score (N-1, N-6)
- [x] Join QR on the display: large on the lobby screen with the URL and code beside it; small in a corner of the board while seats are free (R-9, R-10, AD-13)
- [x] DisplayView: lobby, Jeopardy board, "up next" highlight, question screen, buzz order, scoreboard, final standings (G-1, G-2, G-3, G-5, G-11, G-13, N-8)
- [x] Host lobby setup: player limit at creation and adjustable in the lobby (R-8)
- [x] ControllerView: board picker, question + answer preview, Show question, Right/Wrong, close, score correction, end game (R-3, G-3, G-4, G-6–G-9, G-12, G-13)
- [x] Single-device host mode: display + side-panel controls; the question text stays hidden until shown, the answer shows only while held, and the host code sits behind a tap (R-4, R-5, G-3)
- [x] Right/Wrong sounds (Web Audio) and screen flash on the display; audio unlocked on first tap (G-10, AD-10)
- [x] Jeopardy-style theme: blue grid, gold values (N-8)
- [x] Browser smoke test at phone and TV sizes: join by link, lobby, board, select, show, buzz, steal, controller hand-off; no console errors (N-1, N-8, G-3–G-9, R-3, R-9). Run by hand with Playwright + Edge on 2026-12-03.
- [ ] Automate the browser smoke test as a committed Playwright suite (N-1, G-4, AD-11)

### Content
- [x] Starter question set: 6 categories × 5 values (C-3)

### Verification
- [ ] Manual playtest: one display, one controller, three phones on the same Wi-Fi, all joining by QR (N-3, R-9)
    - Partial, 2026-12-03: one controller and one phone on Wi-Fi worked. A fuller test is still to do.
- [ ] Manual playtest: display screen-shared to a Discord call, remote players joining through a Cloudflare quick tunnel (N-3, N-7, N-9)

## Phase 2 — Content tools

- [ ] Export the current question set as JSON (C-4, AD-9)
- [ ] Import a question set from a JSON file, with validation errors shown to the host (C-4, AD-9)
- [ ] Pre-game setup screen: include/exclude categories (C-5)
- [ ] Random bonus questions, picked at game start and hidden until selected (C-6, C-7)
- [ ] Sub-categories (e.g. Anime → Villains): schema version bump + migration, and decide how they appear on the board (C-8, AD-9)
- [ ] Resolve open questions: bonus multiplier and count, file format (C-4, C-6; SPEC §7)

## Phase 3 — Wagering

- [ ] Resolve open questions: wagers on steals, revealing bets afterwards, bonus value vs cap, bet timer (W-1, W-3, W-6, W-7; SPEC §7)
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
| 2026-12-03 | Phase 1 merged to `main`; GitHub Actions CI added; architecture decisions marked Accepted | T-5 |
| 2026-12-03 | Phase 1 core game on `phase-1/core-game`: server, client, starter set, tests; spec trace check + git hooks | R-1–R-10, G-1–G-13, C-1–C-3, N-1–N-10, T-1–T-4 |
| 2026-12-03 | Decisions: join QR on the display (AD-13); buzz latency between LAN and tunnel players handled by the host, not the app | R-9, R-10, N-7 |
| 2026-12-03 | Decisions: buzzers live on Show question, player limit default 5, host is facilitator, sub-categories deferred, self-hosting (AD-12) | G-4, R-7, R-8, C-8, N-9, N-10 |
| 2026-12-03 | Planning docs: SPEC.md, ARCHITECTURE.md, TODO.md, .gitignore | — |
