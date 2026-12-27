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
- [ ] Protect `main` on GitHub so the CI checks (including **Browser tests**, **Docker image** and **Dependencies**) must pass before merging (T-5). This is a repository setting for the owner.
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
- [x] Manual score correction (G-12; withdrawn on 2026-12-04)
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
- [x] ControllerView: board picker, question + answer preview, Show question, Right/Wrong, close, score correction (withdrawn on 2026-12-04), end game (R-3, G-3, G-4, G-6–G-9, G-12, G-13)
- [x] Single-device host mode: display + side-panel controls; the question text stays hidden until shown, the answer shows only while held, and the host code sits behind a tap (R-4, R-5, G-3)
- [x] Right/Wrong sounds (Web Audio) and screen flash on the display; audio unlocked on first tap (G-10, AD-10)
- [x] Jeopardy-style theme: blue grid, gold values (N-8)
- [x] Browser smoke test at phone and TV sizes: join by link, lobby, board, select, show, buzz, steal, controller hand-off; no console errors (N-1, N-8, G-3–G-9, R-3, R-9). Run by hand with Playwright + Edge on 2026-12-03.
- [x] Automate the browser smoke tests as a committed Playwright suite (`e2e/`, `npm run test:e2e`): 9 tests covering QR join, one steal, controller hand-off, reloads, the 15 s Close, import/export/delete, sub-category columns, bonuses, betting rounds, the #2 queue and passing; fails on any console error (N-1, N-5, R-3, R-9, G-3–G-16, C-4–C-11, W-1–W-13, AD-11)
- [x] Browser tests job in CI (Ubuntu, Chromium), with the report uploaded on failure (T-5, AD-15)

### Content
- [x] Starter question set: 6 categories × 5 values (C-3)

### Verification
- [ ] Manual playtest: one display, one controller, three phones on the same Wi-Fi, all joining by QR (N-3, R-9)
    - Partial, 2026-12-03: one controller and one phone on Wi-Fi worked. A fuller test is still to do.
- [ ] Manual playtest: display screen-shared to a Discord call, remote players joining through a Cloudflare quick tunnel (N-3, N-7, N-9)

## Phase 2 — Content tools

Merged to `main` on 2026-12-03.

### Decisions
- [x] Resolve open questions: bonus multiplier and count (host sets them; default 2× on 1), JSON format, imports saved on the server, sub-category columns, mixing sets (C-4, C-5, C-6, C-8; SPEC §7)

### Shared and server
- [x] Question-set schema v2 with sub-categories; v1 files migrated on load; safe ids (C-1, C-2, C-8, AD-9)
- [x] Column keys for whole categories and sub-categories; a category and its own sub-category can't both be picked (C-5, C-8, C-9)
- [x] Board builder: one random question per value per column, random bonus picks (C-6, C-10, AD-17)
- [x] Question library: built-in `content/` + imported `data/question-sets/`, catalog without answers (C-3, C-4, C-5, R-6, AD-16)
- [x] Import with validation errors, 1 MB and 200-set limits; export as v2; delete imported sets only (C-4, C-11, AD-16)
- [x] Lobby setup (`configure`) validated against the library; setups pruned when a set is deleted (C-5, C-6, C-11)
- [x] Game builds its board at Start; bonus questions score face × multiplier, steals too (C-6, G-9, AD-17)
- [x] View projector: no bonus flags on the board; bonus revealed only once picked; catalog and setup to host views only (C-7, R-6, AD-5)
- [x] Built-in "Nature & Space" set showing sub-categories (C-3, C-8)
- [x] Tests: schema and migration, board builder, setup rules, library on disk, bonus scoring and privacy, socket import/export/delete permissions (C-4–C-11, AD-11)

### Client
- [x] Lobby setup on host controls: categories from every set with nested sub-categories, n / 8 counter, bonus count and multiplier (C-5, C-6, C-8, C-9)
- [x] Import a JSON file with validation errors shown; export any set; delete imported sets (C-4, C-11)
- [x] Board column headers show the parent category above a sub-category (C-8)
- [x] Bonus reveal on selection: banner, value shown as face × multiplier, sound (C-6, C-7, G-10)
- [x] Display lobby lists the chosen categories (C-5)
- [x] Browser smoke test of setup, import, export, a sub-category column and a bonus question: no console errors (C-4–C-8, N-8). Run by hand with Playwright + Edge on 2026-12-03.
- [x] An empty setup is allowed while choosing; Start needs at least one category. This was found in the smoke test (C-5)

## Phase 3 — Wagering

Merged to `main` on 2026-12-03.

### Decisions
- [x] Resolve open questions: wagering all game when turned on; one betting round on the first answer; steals become a setup option with a payout cap; display reveals results; bonus value sets the cap; 20 s default timer (W-1, W-3, W-9–W-12, G-14; SPEC §7)

### Shared and server
- [x] Rules: stake cap ⌊value/2⌋ (bonus included) and ≤ points; 0 points = auto pass (W-3, W-4, W-5)
- [x] Rules: settlement for Right/Wrong calls, never below zero (W-4, W-8)
- [x] Rules: steal payout capped so bets plus a steal never exceed the value (W-10)
- [x] Unit tests reproducing the SPEC §4 worked example (W-8)
- [x] Setup options: wagering on/off, steals on/off, betting timer 10–60 s (W-9, W-12, G-14)
- [x] WAGERING phase between the settled buzz order and #1's answer: eligible bettors (everyone but #1, #2 included) fixed at open; closes when all are in, when the host closes it, or on the timer (W-1, W-2, W-7, W-12, W-13, AD-18)
- [x] Bets are final once placed (money on the table); no bet in time counts as 0; disconnects don't hold up the round (W-7, W-13)
- [x] One server timer per lobby for the second-buzz wait and the betting timer (G-16, W-12, AD-18)
- [x] Only #1 and #2 count with steals on, only #1 with steals off; betting waits for #2 or 5 s (G-9, G-14, G-16)
- [x] One steal only: #2 wrong, or no #2, ends the question (G-9)
- [x] Questions someone buzzed on must be judged; Close only after 15 s with no buzz, enforced on the server, and players can still buzz until it's used (G-15)
- [x] Settle on the first judgement only; results public afterwards (W-1, W-8, W-11)
- [x] Steals off: the first wrong answer closes the question (G-14)
- [x] Privacy tests: no view except the bettor's contains a bet while betting is open, including the host's (W-6, AD-5)
- [x] Socket test: a private betting round end to end (W-1–W-11)

### Client
- [x] Lobby setup: steals, wagering and betting-time controls (G-14, W-9, W-12)
- [x] Phone: private bet form (Right/Wrong, stake slider, 25% / 50% / Max) that locks once sent; pass with the Pass button or by betting 0; countdown; "BUZZ / queue open for #2" and "Queue closed" wording; own result after settlement (W-2–W-5, W-11, W-13, G-16)
- [x] Display and controller: "Queue open for #2" countdown; "bets in n / m" with countdown, never the bets; Close betting now; Close question only after 15 s unbuzzed (W-6, W-7, W-12, G-15, G-16)
- [x] Browser check with four phones: Close hidden at 2 s and shown at 15.1 s, hidden again after a buzz; "BUZZ / queue open for #2" then "Queue closed"; one player passed by betting 0, another with Pass; no console errors (G-15, G-16, W-3). Run by hand with Playwright + Edge on 2026-12-03.
- [x] Display: everyone's bet results after the first answer is judged (W-11)
- [x] Browser smoke test of the revised rules with three phones. Second-buzz wait (no Close button; betting opened on #2, or at 5.4 s with no #2); bet locked once placed; no bet by the 10 s timer counted as 0; one steal capped at the value; #1 wrong with no stealer ended the question; no console errors (G-9, G-15, G-16, W-1–W-13, N-1). Run by hand with Playwright + Edge on 2026-12-03.

## Phase 4 — Game-night polish

Screen wake merged to `main` on 2026-12-03.

- [x] Keep phone screens awake from the lobby to final standings: Wake Lock API where offered, else a silent looping video, so plain-HTTP Wi-Fi works too (N-11, AD-19)
- [x] Keep the display and controller awake too (N-12)
- [x] Fall back to a one-line "turn off auto-lock" hint where nothing works (N-13)
- [x] Re-acquire after the page is hidden and shown again; retry on taps; release on leaving (N-11, AD-19)
- [x] Unit tests for every path, and browser tests for the lock, the video fallback, the hint and the display (N-11–N-13, AD-11)
- [ ] Check on real phones (iPhone and Android) over the Wi-Fi address and over a tunnel that screens stay on through a whole game (N-11)

### Timing settings

Merged to `main` on 2026-12-03.

- [x] Queue window and close delay as lobby settings, validated on the server (G-15, G-16, G-17)
- [x] Setup controls for both (the queue control is greyed out unless steals and wagering are both on), plus the host's Close hint using the chosen delay (G-17)
- [x] Tests: setup bounds, game timing with custom values, browser tests choosing short settings through the setup UI (26/26 on repeat) (G-17, AD-11)

### One host per game, locked-down library

Merged to `main` on 2026-12-03 from `feature/single-host` (AD-20).

- [x] Track which session holds the host controls; refuse host-code joins while that device is connected; free the spot when it leaves; let it reclaim with its own session (R-11)
- [x] Hand-over: showing the host code on the controlling screen opens a two-minute claim window; the old holder becomes display-only or is signed out (R-11, R-3). The window is replaced by approval in Phase 6 (R-13)
- [x] The display can't switch its controls back on while a controller holds them; it shows "Controls are on another device" instead (R-11)
- [x] Host actions, import, export and delete only from the device holding the controls, enforced on the server; display-only screens show no controls (C-12)
- [x] End games idle for 30 minutes with no host device connected (R-12)
- [x] Tests: unit, socket and browser tests for the claim rules, hand-over, sign-out and library permissions; 28/28 browser runs on repeat (R-11, R-12, C-12)

### Restart and replay

Merged to `main` on 2026-12-03 from `feature/replay` (AD-21).

- [x] Play again on final standings; Restart mid-game with a confirm; same players and settings, scores reset, back to the lobby (G-18)
- [x] The lobby remembers questions played (and any question that was on screen); the board builder prefers unplayed ones and reuses only when a value runs out; setup names the columns that will repeat (G-19)
- [x] Tests: board builder and game unit tests; browser tests that Play again picks a different question and that Restart warns about a used-up category; 30/30 on repeat (G-18, G-19)

### Game-night hosting

Merged to `main` on 2026-12-03 from `feature/docker` (AD-23).

- [x] Multi-stage Dockerfile: build with dev tools, run with production dependencies only, as a non-root user, with a health check (N-14)
- [x] Imported sets on a `/data` volume; docker-compose file with an optional named Cloudflare tunnel service (N-14, N-15)
- [x] Hosting guide (`docs/HOSTING.md`): Docker anywhere, home server, EC2, named tunnel, settings and troubleshooting; README links to it; the server warns when it runs in a container without `PUBLIC_URL` (N-15, N-14)
- [x] CI job: build the image, run it, smoke-test over HTTP and sockets (`scripts/smoke-docker.mjs`), check that an imported set survives a restart and a replaced container, non-root user, healthy status (N-16)
- [x] Verified locally with Docker Desktop on 2026-12-03 (N-14, N-16):
    - the image builds (86 MB) and runs as uid 1000 (`node`), and Docker reports it healthy;
    - the smoke test passes; an imported set survives a restart and a replaced container;
    - Compose works, with and without the tunnel profile;
    - all 20 browser tests pass against the running container.
- [x] First successful run of the Docker image CI job, on the merge to `main` (N-16)

### Reliability

One branch per item, each merged and green on CI before the next starts.

- [x] `chore/ws-override`: upstream `engine.io-client` 6.6.8 still pins `ws ~8.21.0` (vulnerable up to 8.22.2), so the override can't go yet. Add a check that it still applies, and that fails once upstream allows a patched `ws`, so it gets removed then. Done: `scripts/check-overrides.mjs` runs offline in `npm run check`; the CI Dependencies job also checks npm's latest version and runs `npm audit` (N-17, AD-2)
- [x] `chore/remove-ws-override`: the CI Dependencies job failed once `engine.io-client` 6.6.9 asked for `ws ^8.23.0` (patched) itself. Done: override removed from `package.json`, `engine.io-client` updated to 6.6.9 in the lockfile, `ws` still resolves to 8.23.1, `npm audit` clean; the check script keeps an empty list for future overrides (N-17, AD-2)
- [x] `chore/npm-lockfile`: stop adding a package from dropping other platforms' native packages from the lockfile, and add a check that fails if it happens. Done: reproduced with npm 11.5.2 (56 entries lost) and confirmed fixed in npm 11.21.3; `npm run check:lockfile` runs in pre-commit and CI; `packageManager` records npm 11.21.3 (N-18, AD-24)
- [x] Upgrade npm on the development machine: now 11.21.3, which keeps every platform's packages (N-18)
- [x] `chore/flaky-socket-test`: find and fix the cause of the one-off socket-test failure under the pre-commit hook (T-6, T-4).
    - Cause: the betting test checked privacy by searching every view for Bob's stake (`173`) as text, and the random lobby code sometimes contains those digits (about 1 run in 500). The failure took 250 ms, so it was never a timeout.
    - Proof: forcing the code to `5173` failed it every time.
    - Fix: structural checks (no `stake` field outside the bettor's view; no non-null answer for players), with the lobby code pinned to `5173` as a regression guard. 0/40 failures on repeat.

## Phase 5 — Authoring

### In-app question editor

Merged to `main` on 2026-12-03 from `feature/question-editor` (AD-22).

- [x] Editor screen for the device holding the controls: sets, categories, sub-categories, questions, answers, values; a warning on shared single-device screens (C-13, C-12)
- [x] Create new sets, edit imported sets, copy a built-in set into a new editable one (C-13)
- [x] Save through the server with the same validation as imports; outline the fields the errors point to (C-13, C-4, C-11)
- [x] Tests: library and socket tests for save rules and permissions; browser tests for writing and playing a set, a field error, copying a built-in, and adding questions to an existing set (C-13)

## Phase 6 — Host experience

### Approve hand-overs

Merged to `main` on 2026-12-03 from `feature/approve-handover` (AD-25).

- [x] Server: a host-code join, or a display asking for its controls back, opens a request while the holder is connected; one per game; the asker's ack is held until the holder approves or declines, the asker cancels or disconnects (R-13, R-11)
- [x] Grant the open request when the holder disconnects, leaves or hides its controls; a host-code join with no connected holder still claims at once (R-13, R-11)
- [x] Remove the two-minute window: **Host code** / **Hand over** only shows the code (R-13)
- [x] Holder's screen: who is asking, what approving does to this device, Approve / Decline (R-13)
- [x] Asking screens: the landing page and the display-only screen say they're waiting and offer Cancel; a decline says so (R-13, R-3)
- [x] Tests: manager unit tests for the request rules; socket tests for approve, decline, cancel, one-at-a-time and grant-on-drop; browser tests for a controller joining with approval, a decline then a hand-over between controllers, and the display asking back and cancelling; 21/21 browser tests, the hand-over ones 30/30 on repeat (R-13, R-11)
- [x] README: hand-over needs the host's approval (R-13)

### Protect editor saves

Merged to `main` on 2026-12-03 from `feature/edit-lock` (AD-26).

- [x] `EditLocks`: one set per socket, server-wide; released on save, close, disconnect or losing the controls (C-14)
- [x] `host:editSet` opens an imported set with its lock and revision; `host:closeEditor`; delete and save over a set locked by another socket are refused (C-14, C-12)
- [x] Revision check in `QuestionLibrary.saveSet`, with the set updated in memory before the file write (C-14, C-13)
- [x] Catalog entries carry `editing`; setup shows "being edited" in place of Edit and Delete; hosts in every lobby see lock changes (C-14)
- [x] Editor: Cancel releases the lock; a refused save keeps the draft and says why (C-14)
- [x] Tests: lock and revision unit tests; socket tests across two games (save, close, disconnect, losing the controls, a stale revision); a browser test with two hosts and one imported set, 20/20 on repeat; 22/22 browser tests (C-14)

### Full-screen editor

Merged to `main` on 2026-12-04 from `feature/full-screen-editor` (AD-27).

- [x] Editor renders in a portal as a full-screen layer, below the reconnect banner and the hand-over request; the page behind doesn't scroll (C-15, R-13)
- [x] A top bar that stays in view: title, set name, counts, Cancel, Save, the shared-screen warning and any save error (C-15, C-13)
- [x] Categories as cards in a responsive grid; question rows wrap on narrow screens (C-15)
- [x] Outline on wide screens: categories and sub-categories with counts, error marks, jump to each (C-15)
- [x] Tests: browser tests find the editor over the whole screen, Save in view after scrolling a long set, an error mark in the outline, and a hand-over request answered over the editor; 24/24 browser tests, the new ones 30/30 on repeat (C-15, R-13)
- [x] README: the editor opens over the whole screen (C-15)

### Fairer question reuse

Merged to `main` on 2026-12-04 from `feature/play-history` (AD-28).

- [x] `PlayHistory`: question id → when last shown; loads and saves `played.json` in `DATA_DIR`, one write at a time via a temporary file; a missing or unreadable file starts empty (G-20)
- [x] Games record a question when it is shown; the per-lobby `playedBefore` set goes (G-20, G-19)
- [x] `buildBoard` reuses the question shown longest ago when a value runs out; `repeatColumns` reads the server's history (G-20, G-19)
- [x] Deleting a set forgets its questions' history (G-20, C-11)
- [x] Tests: board unit tests for oldest-first reuse; history tests for save, reload and a bad file; game and socket tests for recording on show, a new lobby knowing what an earlier one showed, and forgetting on delete; a browser test across two lobbies; 209 unit and 25/25 browser tests (G-20, G-19)
- [x] README and hosting guide: `DATA_DIR` also holds the play history (G-20)

### Countdowns in step with the server

Merged to `main` on 2026-12-04 from `feature/countdown-sync` (AD-29).

- [x] Views carry each timer as `{ endsAt, seconds }` (`wagering.timer`, `buzzWindow`), the server's deadline and its length, in place of the time left (N-19, W-12, G-16)
- [x] `time:sync`: the server answers with its clock (N-19)
- [x] Client clock estimate: a few pings on connect, again every minute and when the page becomes visible; the sample with the shortest round trip sets the offset (N-19)
- [x] `Countdown` counts down to the deadline in server time, capped at the timer's length; no remount per view (N-19, W-12, G-16)
- [x] Tests: unit tests for the offset estimate and the projected deadlines; a socket test for `time:sync`; a browser test with two phones whose clocks are 30 s fast and 45 s slow showing the same seconds as the display (fails with the sync turned off; 20/20 on repeat); 214 unit and 26/26 browser tests (N-19)

### Sound after a reload

Merged to `main` on 2026-12-04 from `feature/sound-after-reload` (AD-30).

- [x] The display starts its audio on load; it plays at once where the browser allows autoplay (G-21, G-10)
- [x] While audio isn't running, the first tap or key press anywhere on the display starts it (G-21)
- [x] Sound on/off follows the audio context's real state; while off, the header shows **Sound off: tap to turn on** (G-21)
- [x] README: sound on the display, and allowing autoplay for the game's address or with a kiosk flag (G-21, N-3)
- [x] Tests: browser tests for a reloaded display that turns sound back on at a tap or key anywhere (the browser's rule enforced by an init script, since headless browsers and Playwright's gestures let audio start), and one that has sound with no tap where autoplay is allowed; each fails with its half of the fix removed; 28/28 browser tests, the sound ones 30/30 on repeat (G-21)

### Join address picker

Merged to `main` on 2026-12-04 from `feature/join-address-picker` (AD-31).

- [x] The server lists the join addresses: `PUBLIC_URL`, the screen's own address, and each adapter's IPv4 address, labeled, physical adapters first (R-14, R-9)
- [x] Host views carry the list; `host:setJoinUrl` from the device holding the controls picks one of them for the lobby (R-14, R-11)
- [x] The lobby controls show a **Join address** list when there is more than one; every screen's QR and address follow the pick (R-14, R-9)
- [x] README and hosting guide: pick the join address in the lobby, or set `PUBLIC_URL` (R-14, N-9)
- [x] Tests: unit tests for the list and its order; socket tests for a pick, a refused address and a pick from a device without the controls; a browser test that picks an adapter's address, sees the QR follow it after a reload, and joins a phone at it (the browser tests now set `PUBLIC_URL`, so there are always two addresses); the socket tests fail with the pick ignored or with any address accepted; 223 unit and 29/29 browser tests (R-14)

### Share with one command

Merged to `main` on 2026-12-26 from `feature/share` (AD-35). Mirrors `npm run share` in Mahjong Rogue.

- [x] `scripts/share.mjs` and `npm run share`: build, open a quick tunnel, start the server with that address in the join QR, print the link; clear messages for a port in use, a missing `cloudflared` and a tunnel that fails; Ctrl-C stops both (N-23, N-9)
- [x] The server listens on this machine only while sharing, and then offers no network adapters as join addresses (N-23, N-7, R-14)
- [x] Wait for the new address to exist in DNS before showing it (N-23)
- [x] Tests: unit tests for reading the link and checking the port; checked by hand through a real tunnel (N-23)
- [x] README and hosting guide (N-23, N-15)

## Phase 7 — End-of-game awards

### Stats cards and awards

Merged to `main` on 2026-12-04 from `feature/awards` (AD-32).

- [x] A per-game stats log on the server: buzzes and how fast they came, answers by category, steals, bets, standings after each score change and late joins; cleared by Play again and Restart (G-22, G-18)
- [x] Stats cards built when the game ends, with steal and betting stats only when those settings are on (G-22)
- [x] Awards handed out in the table's order, ties shared, steal awards only with steals on, with the per-player cap and a fallback so everyone gets one (G-24, G-25, G-26)
- [x] An awards-per-player setting in setup: default 3, from 1 to 5 (G-25)
- [x] Final results: each phone shows its own card; the display and the host controls show every card in standing order, with awards (G-23)
- [x] Tests: unit tests for each stat and award, ties, the cap and the fallback; a socket test that a phone gets only its own card; a browser test of the final results on a phone and on the display, with the cap set to 1 in setup; 238 unit and 30/30 browser tests (G-22, G-23, G-24, G-25, G-26)

- [x] Remove score correction by hand: the **Adjust scores** controls, the `adjustScore` action and the Teacher's Pet award; tests earn their points by answering instead (G-12, G-24)
- [x] Cards centered on wide screens; the last bet results don't cover the cards once the game is over (checked in the first wagering browser test) (G-23)
- [x] Awards per player can be set to **No limit**; 239 unit and 30/30 browser tests (G-25)

### Starting bank

Merged to `main` on 2026-12-04 from `feature/starting-bank`.

- [x] `startingBank` in setup: default 500, from 0 to 10,000, offered as a list of amounts in the Rules section (G-27)
- [x] Every player holds the bank in the lobby (and follows a change to it), after Play again and Restart, and on joining after the start; a rejoining player keeps their score (G-27, G-18, N-5)
- [x] Tests: unit tests for the lobby, a change, Play again, a late join and a rejoin; a browser test that changes the bank in the lobby and joins late; the other browser tests now start from the default 500 (the wagering ones no longer need points handed out); each bank rule fails a test when removed; 241 unit and 31/31 browser tests (G-27)

## Phase 8 — Housekeeping

### Security headers and a lighter client

Merged to `main` on 2026-12-04 from `chore/housekeeping` (AD-33).

- [x] Security headers on every response: a Content Security Policy, no framing, no type sniffing, no referrer (N-20)
- [x] The stats cards import their helper from `@wits/shared/rules`, taking zod out of the phone bundle (433 KB → 344 KB, 109 KB gzipped); a lint rule refuses runtime imports of `@wits/shared` in the client (N-21)
- [x] Hashed build files cached for a year (N-21)
- [x] Each broadcast builds the catalog once, and a game builds its results once (N-10)
- [x] Plain messages when saving, importing or deleting a set fails on the server, with the details in the server log; a plain message when the connection drops mid-request; a socket test with an import folder that can't be written (fails with the raw text put back); 245 unit and 31/31 browser tests (N-22)
- [x] Tests: a server test for the headers, the policy's host and the caching; a test that replays build fresh cards; the browser suite runs with the policy on and fails on a violation (checked by blocking the QR image); 244 unit and 31/31 browser tests (N-20, N-21, N-10)

### TypeScript 7

Merged to `main` on 2026-12-04 from `chore/typescript-7` (AD-34).

- [x] TypeScript 7 installed as `typescript7` and used by the `typecheck` step; TypeScript 6 kept as `typescript` for typescript-eslint (T-4)
- [x] Checks: all four projects type-check clean under 7 (about a third faster here), which still fails a deliberate type error; the lockfile lists all 20 platform binaries for 7; lint, 245 unit and 31/31 browser tests pass (T-4, N-18)

## Question content

New built-in sets. Merged to `main` on 2026-12-09 from `content/pop-culture`. Values follow the board's rows: 200 is something most players know, 1000 is something only a fan would know. A column can hold several questions at a value, so replays get new ones (C-10, G-19).

- [x] "Pop Culture" set with a Star Wars sub-category: 13 questions, two or three at every value (C-3, C-8, C-10)
- [x] Harry Potter sub-category: 15 questions, three at every value (C-8, C-10)
- [x] Lord of the Rings sub-category: 15 questions, three at every value (C-8, C-10)
- [x] "Music" set with a 90s Country sub-category: 33 questions, five to eight at every value: "who sang", lyrics and other kinds (C-3, C-8, C-10)
- [x] 90s Rap & Hip Hop sub-category: 33 questions, five to seven at every value, the same mix of kinds (C-8, C-10)
- [x] 90s Rock & Alternative sub-category: 33 questions, four to eight at every value, the same mix of kinds (C-8, C-10)
- [x] 90s Pop sub-category: 34 questions, six to eight at every value, the same mix of kinds (C-8, C-10)
- [x] Test: every built-in column has a question at every value, so no board has a gap (G-2, C-10)
- [x] "Literature" set, on `content/literature`: one sub-category per book (Red Rising, Project Hail Mary, The God of the Woods, Babel, Burn Down Master's House, The Butcher and the Wren, Best Offer Wins, Remarkably Bright Creatures), 15 questions each, three at every value; merged to `main` on 2026-12-26 (C-3, C-8, C-10)
- [x] 80s, 90s, 2000s and 2010s Top 40 sub-categories in the Music set, on `content/music-top-40`: 34 to 35 questions each, six or seven at every value, the same mix of kinds with short lyric prompts; 90s Top 40 leaves out artists the other 90s columns cover; merged to `main` on 2026-12-26 (C-8, C-10)
- [x] "Video Games" set, on `content/video-games`: nine categories (Fromsoft Games, Riot Games, Square Enix, Capcom, Blizzard Games, Activision, and Popular Games for the 90s, 2000s and 2010s), with League of Legends as a sub-category of Riot Games and Final Fantasy of Square Enix; 23 or 24 questions each, four or five at every value; merged to `main` on 2026-12-26 (C-3, C-8, C-9, C-10)

## Board titles

- [x] Column titles shrink to fit their tile, in height as well as width, so long names such as "The Butcher and the Wren" are no longer cut off; browser test at several screen sizes, on `fix/board-title-fit`; merged to `main` on 2026-12-26 (G-2, C-8, N-8)

## Category setup

- [x] **Deselect all** beside the category count clears every picked category and sub-category; browser test, on `feature/clear-categories`; merged to `main` on 2026-12-26 (C-5, C-8)

## Backlog — ideas not yet in the spec

These are candidates, not commitments. Before any of them becomes a task, it needs a requirement in SPEC.md (and an AD if it changes the architecture). They're plain bullets so the spec check doesn't treat them as tasks.

Nothing right now. CSV import and keeping games across a server restart were dropped on 2026-12-04 (see SPEC.md, out of scope).

## Done log

| Date | What | Spec IDs |
| --- | --- | --- |
| 2026-12-26 | **Deselect all** button merged to `main` | C-5, C-8 |
| 2026-12-26 | **Deselect all** button for categories in setup, on `feature/clear-categories` | C-5, C-8 |
| 2026-12-26 | Video Games set merged to `main` | C-3, C-8, C-9, C-10 |
| 2026-12-26 | "Video Games" question set: nine categories and two sub-categories, on `content/video-games` | C-3, C-8, C-9, C-10 |
| 2026-12-26 | `npm run share` merged to `main`; AD-35 Accepted | N-23, N-7 |
| 2026-12-26 | `npm run share`: one command, one public link for everyone, on `feature/share` | N-23, N-7 |
| 2026-12-26 | Fitted column titles merged to `main` | G-2, C-8, N-8 |
| 2026-12-26 | Long column titles fit their board tiles, on `fix/board-title-fit` | G-2, C-8, N-8 |
| 2026-12-26 | Top 40 Music sub-categories merged to `main` | C-8, C-10 |
| 2026-12-26 | 80s, 90s, 2000s and 2010s Top 40 sub-categories added to the Music set, on `content/music-top-40` | C-8, C-10 |
| 2026-12-26 | `ws` override removed: `engine.io-client` 6.6.9 ships a patched `ws` range, on `chore/remove-ws-override` | N-17 |
| 2026-12-26 | Literature set merged to `main` | C-3, C-8, C-10 |
| 2026-12-26 | Built-in "Literature" set with eight book sub-categories, on `content/literature` | C-3, C-8, C-10 |
| 2026-12-09 | Pop Culture and Music sets merged to `main` after an accuracy check | C-3, C-8, C-10 |
| 2026-12-09 | 90s Pop sub-category added to the Music set, on `content/pop-culture` | C-8, C-10 |
| 2026-12-09 | 90s Rock & Alternative sub-category added to the Music set, on `content/pop-culture` | C-8, C-10 |
| 2026-12-09 | 90s Rap & Hip Hop sub-category added to the Music set, on `content/pop-culture` | C-8, C-10 |
| 2026-12-09 | Built-in "Music" set, starting with 90s Country, on `content/pop-culture` | C-3, C-8, C-10 |
| 2026-12-09 | Lord of the Rings sub-category added to the Pop Culture set, on `content/pop-culture` | C-8, C-10 |
| 2026-12-09 | Harry Potter sub-category added to the Pop Culture set, on `content/pop-culture` | C-8, C-10 |
| 2026-12-09 | Built-in "Pop Culture" set, starting with Star Wars, on `content/pop-culture` | C-3, C-8, C-10 |
| 2026-12-04 | TypeScript 7 type-checking merged to `main`; AD-34 Accepted | T-4 |
| 2026-12-04 | The typecheck step runs TypeScript 7; TypeScript 6 stays for typescript-eslint, on `chore/typescript-7` | T-4 |
| 2026-12-04 | TypeScript 7 for type-checking planned (AD-34) | T-4 |
| 2026-12-04 | Housekeeping merged to `main`; AD-33 Accepted | N-20, N-21, N-22 |
| 2026-12-04 | Hosts see plain messages when the server can't store a set, with the details logged, on `chore/housekeeping` | N-22 |
| 2026-12-04 | Plain error messages planned; unlimited games and sockets from any site accepted for now | N-22 |
| 2026-12-04 | Security headers on every response, zod out of the phone bundle, hashed files cached, broadcasts and results built once, on `chore/housekeeping` | N-20, N-21, N-10 |
| 2026-12-04 | Housekeeping scan; security headers and a lighter, cached client planned (AD-33) | N-20, N-21 |
| 2026-12-04 | Stats cards, awards and the starting bank merged to `main`; AD-32 Accepted | G-22, G-23, G-24, G-25, G-26, G-27 |
| 2026-12-04 | Starting bank in the lobby settings, 500 by default, on `feature/starting-bank` | G-27 |
| 2026-12-04 | Starting bank planned | G-27 |
| 2026-12-04 | Score correction by hand removed (tests earn their points by answering); cards centered; no bet results over them; Awards per player has No limit, on `feature/awards` | G-12, G-23, G-24, G-25 |
| 2026-12-04 | Score correction by hand withdrawn; centered cards, no bet results over them and uncapped awards planned | G-12, G-23, G-24, G-25 |
| 2026-12-04 | Each game tallies what players do; at the end, phones show their own stats card and the display every card with awards, on `feature/awards` | G-22, G-23, G-24, G-25, G-26 |
| 2026-12-04 | Stats tally and awards planned (AD-32) | G-22, G-25 |
| 2026-12-04 | End-of-game stats cards and awards specified; CSV import and restart safety dropped | G-22, G-23, G-24, G-25, G-26 |
| 2026-12-04 | Join address picker merged to `main`; AD-31 Accepted | R-14 |
| 2026-12-04 | The lobby lists the server's addresses, labeled by adapter; the host's pick goes in every screen's QR, on `feature/join-address-picker` | R-14, R-9 |
| 2026-12-04 | Join address picker planned | R-14 |
| 2026-12-04 | Sound after a reload merged to `main`; AD-30 Accepted | G-21 |
| 2026-12-04 | The display starts audio on load and at any tap or key; README covers allowing autoplay, on `feature/sound-after-reload` | G-21, G-10 |
| 2026-12-04 | Sound after a reload planned | G-21 |
| 2026-12-04 | Countdowns in server time merged to `main`; AD-29 Accepted | N-19 |
| 2026-12-04 | Views carry server timers; screens estimate the server's clock, so countdowns agree and reach zero with the server, on `feature/countdown-sync` | N-19, W-12, G-16 |
| 2026-12-04 | Countdowns in step with the server planned | N-19 |
| 2026-12-04 | Play history merged to `main`; AD-28 Accepted | G-20 |
| 2026-12-04 | Play history kept server-wide in `played.json`; replays reuse the question shown longest ago, on `feature/play-history` | G-20, G-19 |
| 2026-12-04 | Fairer question reuse planned | G-20 |
| 2026-12-04 | Full-screen editor merged to `main`; AD-27 Accepted | C-15 |
| 2026-12-03 | The question editor opens over the whole screen, with a fixed bar, a category grid and an outline, on `feature/full-screen-editor` | C-15 |
| 2026-12-03 | Full-screen editor planned | C-15 |
| 2026-12-03 | Editor locks merged to `main`; AD-26 Accepted | C-14 |
| 2026-12-03 | Sets open in the editor are locked to one device; saves check the set hasn't changed, on `feature/edit-lock` | C-14 |
| 2026-12-03 | Approved hand-overs merged to `main`; AD-25 Accepted | R-13 |
| 2026-12-03 | Hand-overs need the holder's approval; the two-minute window is gone, on `feature/approve-handover` | R-13, R-11 |
| 2026-12-03 | Flaky socket test traced to a text-search privacy check colliding with random lobby codes; fixed structurally | T-6 |
| 2026-12-03 | Lockfile check for platform packages; npm 11.21.3 recorded | N-18 |
| 2026-12-03 | `ws` override kept (upstream unfixed) and now checked automatically; CI Dependencies job | N-17 |
| 2026-12-03 | Reliability items added to the spec and TODO; Docker image CI job passed on `main` | N-16–N-18, T-6 |
| 2026-12-03 | Container image and hosting guide merged to `main`; AD-23 Accepted | N-14–N-16 |
| 2026-12-03 | Dockerfile, Compose with an optional named tunnel, hosting guide, image smoke test in CI, on `feature/docker` | N-14–N-16 |
| 2026-12-03 | Container image and hosting guide added to the spec | N-14–N-16 |
| 2026-12-03 | Deleted the nine merged branches on GitHub; `main` is the only branch | — |
| 2026-12-03 | One host per game, the question editor, and restart/replay merged to `main`; AD-20–AD-22 Accepted | R-11, R-12, C-12, C-13, G-18, G-19 |
| 2026-12-03 | In-app question editor, on `feature/question-editor` (built on `feature/single-host`) | C-13, C-12 |
| 2026-12-03 | One host per game with hand-over; library locked to the controls holder; abandoned games end after 30 min, on `feature/single-host` | R-11, R-12, C-12 |
| 2026-12-03 | Restart / Play again with new questions, on `feature/replay` | G-18, G-19 |
| 2026-12-03 | Timing settings merged to `main` | G-15–G-17 |
| 2026-12-03 | Spec: one host per game, library locked to the host, restart/replay with new questions, in-app editor | R-11, R-12, C-12, C-13, G-18, G-19 |
| 2026-12-03 | Queue window and close delay become lobby settings, on `feature/timing-settings` | G-15–G-17 |
| 2026-12-03 | Screens stay awake during a game, on `feature/screen-wake` | N-11–N-13 |
| 2026-12-03 | Browser tests merged to `main`; keeping screens awake added to the spec as Phase 4 | T-5, N-11–N-13 |
| 2026-12-03 | Automated browser tests (Playwright) locally and in CI | T-5 |
| 2026-12-03 | Phase 3 merged to `main`; AD-18 Accepted | W-1–W-13, G-14–G-16 |
| 2026-12-03 | Queue wording instead of "steal"; a 0 bet is a pass; Close only after 15 s with no buzz | G-15, G-16, W-3 |
| 2026-12-03 | Phase 3 revised: one steal, betting waits for #2, bets final, judged questions can't be closed | G-9, G-15, G-16, W-1, W-2, W-7, W-13 |
| 2026-12-03 | Phase 3 on `phase-3/wagering`: private betting rounds, steals option, steal payout cap | W-1–W-13, G-14 |
| 2026-12-03 | Phase 2 merged to `main`; AD-16 and AD-17 Accepted | C-4–C-11 |
| 2026-12-03 | Phase 2 on `phase-2/content-tools`: question library, import/export, category setup, sub-categories, bonus questions | C-4–C-11 |
| 2026-12-03 | Phase 1 merged to `main`; GitHub Actions CI added; architecture decisions marked Accepted | T-5 |
| 2026-12-03 | Phase 1 core game on `phase-1/core-game`: server, client, starter set, tests; spec trace check + git hooks | R-1–R-10, G-1–G-13, C-1–C-3, N-1–N-10, T-1–T-4 |
| 2026-12-03 | Decisions: join QR on the display (AD-13); buzz latency between LAN and tunnel players handled by the host, not the app | R-9, R-10, N-7 |
| 2026-12-03 | Decisions: buzzers live on Show question, player limit default 5, host is facilitator, sub-categories deferred, self-hosting (AD-12) | G-4, R-7, R-8, C-8, N-9, N-10 |
| 2026-12-03 | Planning docs: SPEC.md, ARCHITECTURE.md, TODO.md, .gitignore | — |
