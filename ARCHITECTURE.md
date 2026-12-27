# Wits and Wagers — Architecture

This file explains how the app works, the pillars everything rests on, and why each architectural decision was made. Every decision cites the [SPEC.md](SPEC.md) requirements it serves. Decisions are numbered `AD-n` and are never renumbered. If a decision is replaced, mark it **Superseded by AD-m** and add the new one at the end.

**Status:** Phases 1–5 are merged to `main`: the core game, content tools, wagering, game-night polish (screen wake, timing settings, one host per game, restart/replay) and the question editor. Phase 6 (host experience) has approved hand-overs, editor locks, the full-screen editor, the server-wide play history, countdowns in server time, sound after a reload and the join-address picker on `main`. Phase 7 (end-of-game awards) has stats cards, awards and a starting bank on `main`, and Phase 8 (housekeeping) has security headers, a lighter cached client, plain error messages and type-checking with TypeScript 7. A decision is **Proposed** until the first code that depends on it is merged to `main`; it then becomes **Accepted**. AD-1–AD-34 are Accepted. AD-35 (sharing with one command) is Proposed, on `feature/share`.

---

## 1. How the app works

There is one Node.js server and one web client. Every device (the host display, the host controller and each player's phone) loads the same client and holds a WebSocket connection to the server. The server owns all game state. Clients send *intents* ("buzz", "mark right", "wager 200 on Wrong"). The server validates each intent, updates the game, and sends every connected device a *view* filtered for that device's role.

```mermaid
flowchart LR
    subgraph Devices["Browsers (one client app)"]
        D[Host display<br/>TV or screen share]
        C[Host controller<br/>host's phone]
        P1[Player phone]
        P2[Player phone]
    end
    subgraph Server["Node.js game server"]
        GW[Socket gateway<br/>auth by code and token]
        GM[Game manager<br/>one state machine per lobby]
        R[Rules<br/>scoring, wagers, buzz order]
        V[View projector<br/>per-role filtering]
        Q[Question sets<br/>JSON]
    end
    D & C & P1 & P2 <-->|WebSocket| GW
    GW --> GM
    GM --> R
    GM --> Q
    GM --> V
    V --> GW
```

### One question, end to end

1. The controller sends `selectQuestion`. The game moves to `QUESTION_SELECTED`. The controller previews the prompt **and** the answer; the display only highlights the chosen tile.
2. The controller sends `showQuestion`. In one step, the server moves the game to `BUZZING` and then sends out the new views: the display shows the prompt and phones show a live buzzer. Each `buzz` is stamped with the server's monotonic clock as it arrives and added to the buzz order. A buzz that arrives in any other state is dropped silently.
3. Only the first buzz counts with steals off, and the first two with steals on (#1 answers, #2 may steal). If wagering is on, the game moves to `WAGERING` once the buzz order is settled (AD-18): at the first buzz with steals off; with steals on, at the second buzz or when the queue window runs out (default 5 s, a lobby setting, G-17). Buzzing then closes. Each eligible bettor's phone shows a private form, and the server sends each bettor only their own bet back. Everyone else sees only how many bets are in. Betting closes when everyone is in, when the host closes it, or when the timer runs out.
4. The game moves to `ANSWERING`. The controller sends `judge(right | wrong)`. The rules module computes score changes (and settles wagers), and every device gets its updated view along with a sound/effect cue.
5. If #1 was wrong, steals are on and someone buzzed second, #2 answers next: the one and only steal (G-9). Otherwise the question ends. A question someone buzzed on can't be closed unjudged. If nobody buzzes within the close delay (default 15 s, a lobby setting, G-17), the host gets a Close button; players can still buzz until it's used (G-15).

### Game state machine

```mermaid
stateDiagram-v2
    [*] --> LOBBY
    LOBBY --> LOBBY: configure (categories, bonus rules)
    LOBBY --> BOARD: host starts game (board built)
    BOARD --> QUESTION_SELECTED: selectQuestion
    QUESTION_SELECTED --> BOARD: host changes pick
    QUESTION_SELECTED --> BUZZING: showQuestion (buzzers live)
    BUZZING --> WAGERING: buzz order settled (wagering on): 1st buzz, or 2nd buzz / 5 s with steals
    BUZZING --> ANSWERING: first buzz (wagering off)
    BUZZING --> BOARD: closeQuestion (nobody buzzed within the close delay)
    WAGERING --> ANSWERING: all bets in / host closes / timer
    ANSWERING --> BOARD: judged right
    ANSWERING --> ANSWERING: #1 wrong, steals on, #2 exists: the one steal
    ANSWERING --> BOARD: wrong, no steal left
    BOARD --> GAME_OVER: board cleared / host ends
    GAME_OVER --> [*]
```

---

## 2. Pillars

These are the load-bearing parts of the app. A change that weakens one of them needs a new AD entry.

| # | Pillar | What it guarantees | Spec |
| --- | --- | --- | --- |
| P1 | **Authoritative server** | One source of truth for game state, buzz order and scores. Clients only display state and send intents. | G-5, G-11, W-8 |
| P2 | **Role-filtered views** | A device never receives data its role may not see: answers go only to the controller, and each bet goes only to the player who placed it. Privacy is enforced on the server, not hidden by the UI. | R-6, W-6, N-4 |
| P3 | **Fair buzzing** | Buzz order is the order in which the server receives the buzzes. Clients cannot affect it with timestamps. | G-4, G-5, N-7 |
| P4 | **Pure rules core** | Scoring, steals, wager limits and settlement are side-effect-free functions in a shared package, unit tested in isolation. | G-7–G-9, W-3–W-8 |
| P5 | **One mobile-first client** | A single web app renders one of three role UIs. The player UI is mainly the buzzer. | R-1, N-1, N-2 |
| P6 | **Portable question content** | Question sets are plain versioned JSON files, validated against a schema, that can be imported and exported. | C-1–C-7 |

---

## 3. Layout

```
packages/
  shared/   # protocol types, rules (pure functions), question-set schema — consumed as TS source
    src/protocol.ts   # client intents, acks, per-role GameView
    src/rules.ts      # scoring, steal order, limits (pillar P4)
    src/questions.ts  # Zod schema for question sets, v1→v2 migration, column keys (AD-9)
    src/board.ts      # board building, bonus picks, setup validation (AD-17)
    src/wagers.ts     # stake cap, settlement, steal cap (AD-18)
  server/   # Node.js: socket gateway, game manager, view projector, static hosting
    src/game.ts       # one lobby's state machine (no I/O)
    src/manager.ts    # games, codes, sessions, idle sweep
    src/library.ts    # built-in + imported question sets (AD-16)
    src/project.ts    # per-role views — the privacy boundary (AD-5)
    src/app.ts        # HTTP + Socket.IO wiring
    src/joinUrl.ts    # join-QR addresses and the best guess (AD-13, AD-31)
    src/stats.ts      # per-game stats tally (AD-32)
    src/awards.ts     # end-of-game cards and awards (AD-32)
    build.mjs         # esbuild bundle -> dist/index.js
  client/   # React app: role router -> PlayerView | DisplayView | ControllerView
    src/wake.ts       # keeps screens awake during a game (AD-19)
content/    # built-in question sets (JSON, read-only)
data/       # imported question sets, git-ignored (AD-16)
scripts/    # spec trace + commit-message checks (AD-14, AD-15); container smoke test (AD-23); npm run share (AD-35)
docs/HOSTING.md  # run steps: Docker, home server, EC2, named tunnel (AD-23)
Dockerfile, docker-compose.yml, .env.example  # the container image (AD-23)
.githooks/  # pre-commit and commit-msg hooks (AD-14)
.github/workflows/ci.yml  # CI (AD-15)
```

---

## 4. Decisions

### AD-1 — Dedicated game server is the authority (not the host's browser)

- **Status:** Accepted · **Serves:** G-5, R-3, R-5, N-4, N-5
- **Context:** The brief says "the server (host app) will determine the order". There are two ways to do that: run the game logic in the host's browser, or on a separate server process.
- **Decision:** A Node.js server holds all game state. The host display and controller are privileged clients of that server, not the authority themselves.
- **Pros:** Two host devices (display + controller) share one source of truth for free. Players behind home routers or mobile networks connect without peer-to-peer setup. A host refreshing their tab does not end the game. Privacy can be enforced in one trusted place.
- **Cons:** Requires a hosted server, unlike a pure static site. Adds one network hop for every action.
- **Alternatives:** *Host browser as authority over WebRTC.* No server costs, but it still needs a signaling server, NAT traversal is unreliable on mobile networks, the game dies if the host tab closes, and two host devices would have to sync with each other.

### AD-2 — WebSockets via Socket.IO

- **Status:** Accepted · **Serves:** G-5, G-10, N-5, N-6
- **Decision:** Use Socket.IO for all real-time messaging, with one Socket.IO room per lobby.
- **Pros:** Built-in rooms, automatic reconnection, acknowledgement callbacks (used to confirm a buzz on the phone right away), and an HTTP long-polling fallback for restrictive networks.
- **Cons:** A larger client bundle than raw WebSockets. It uses its own protocol, so clients must also use Socket.IO.
  - Until 2026-12-26, `socket.io-client` 4.8.x pulled in `engine.io-client` 6.6.8, which pinned `ws` to `~8.21.0`. That range has a high-severity advisory (GHSA-37g9-w4hg-h9qr, `ws` 8.0.0 to 8.22.2), so the root `package.json` overrode it to `ws ^8.23.1`. Browsers never loaded that `ws` copy (they use their built-in WebSocket); only Node clients, such as the server tests, did. `engine.io-client` 6.6.9 asks for `ws ^8.23.0` itself, so the override was removed then.
  - Overrides are checked rather than remembered (N-17). `scripts/check-overrides.mjs` lists each one with its first patched version. It fails if an override stops applying (the installed version is still vulnerable), once the parent's own range starts at a patched version (time to remove it), and if `package.json` has an override the script doesn't list. It runs offline in `npm run check`. The CI **Dependencies** job also runs it against the npm registry's latest versions, alongside `npm audit --audit-level=high`. The list is empty for now; the script stays for the next override.
- **Alternatives:** *Raw `ws`:* lighter, but rooms, reconnection and acks would have to be hand-built. *Server-sent events + POST:* one-way only, so buzz latency is worse. *Hosted pub/sub (Ably, Pusher):* adds a paid third party, and the trusted server is still needed for privacy (P2).

### AD-3 — TypeScript monorepo with a shared package

- **Status:** Accepted · **Serves:** R-1, N-4 (pillar P4)
- **Decision:** npm workspaces with `shared`, `server` and `client` packages. Protocol message types and the rules live in `shared`.
- **Pros:** Server and client cannot disagree about message shapes. The client can run rules locally for instant UI feedback (for example the wager limit) while the server re-checks everything.
- **Cons:** More build tooling than a single package. The workspace setup takes some care.
- **Alternatives:** *Separate repos:* drift between client and server. *Plain JavaScript:* faster start, but protocol mistakes surface only at runtime.

### AD-4 — React + Vite single-page client with a role router

- **Status:** Accepted · **Serves:** R-1, N-1, N-2, N-8
- **Decision:** One React app built with Vite. After joining, the server returns a role, and the app renders `PlayerView`, `DisplayView` or `ControllerView`.
- **Pros:** Fulfils "same app, different experience" (R-1). It uses a large ecosystem and fast dev builds, and is easy to make a PWA later.
- **Cons:** React's runtime is heavier than needed for a buzzer screen. That is acceptable on modern phones.
- **Alternatives:** *Svelte or Solid:* smaller bundles, smaller ecosystems. *Vanilla JS:* lightest, but three UIs with live state get messy without a framework.

### AD-5 — Server-side view projection per role

- **Status:** Accepted · **Serves:** R-6, W-6, N-4 (pillar P2)
- **Decision:** The server never broadcasts raw game state. For each connected device it builds a view from `(gameState, role, playerId)` and sends only that. Answers appear only in controller views (and in single-device host mode, behind a reveal toggle). Each player's view includes only their own bet while wagering is open.
- **Pros:** Privacy holds even if someone opens dev tools. The rule lives in one function that unit tests can cover.
- **Cons:** More work on every update (one view per device), which is negligible at party scale. Every new field needs a privacy decision.
- **Alternatives:** *Broadcast full state and hide fields in the UI:* trivially cheatable, which breaks W-6.

### AD-6 — Buzz order by server receipt time

- **Status:** Accepted · **Serves:** G-4, G-5, N-7 (pillar P3)
- **Decision:** Buzzers go live when the host presses **Show question**. The server enters `BUZZING` *before* it sends the views that put the question on screen, so the window is already open when the question appears. When a `buzz` arrives in `BUZZING` state, the server stamps it with `process.hrtime.bigint()` and appends it to the order. A duplicate buzz, or one that arrives in any other state (an early buzz), is dropped with no penalty. The server acknowledges each accepted buzz with its position.
- **Pros:** Simple, impossible to cheat by faking timestamps, and matches the brief. Tying "live" to "shown" means there is no separate arm step for the host to forget.
- **Cons:** Players with higher network latency (remote play) are at a disadvantage. This is documented as N-7; the host handles it by telling players which address to use, not the app.
- **Alternatives:** *Client timestamps:* fairer in theory but cheatable, and phone clocks drift. *Latency compensation (measured RTT/2 subtracted):* could be added later behind a flag, but it is complex and can be gamed by delaying pings.

### AD-7 — In-memory game state, no database

- **Status:** Accepted · **Serves:** G-1, N-5
- **Decision:** Games live in a server-side `Map<lobbyCode, Game>`. They are deleted after a period of inactivity (e.g. 2 h). Question sets are files.
- **Pros:** Zero infrastructure and instant reads and writes. It matches the out-of-scope decision not to save game history.
- **Cons:** A server restart ends every running game. It works on one server instance only, so scaling out would need sticky sessions or a shared store.
- **Alternatives:** *Redis or SQLite:* survives restarts and scales out. Add it when restarts or scale become a real problem.

### AD-8 — Join codes and session tokens

- **Status:** Accepted · **Serves:** R-2, R-3, R-4, R-7, R-8, N-5
- **Decision:**
  - The **lobby code** is 4 random digits, unique among active games.
  - The **player limit** is set when the lobby is created (default 5). Only player seats count; host display and controller connections do not. A player who drops keeps their seat, and their token reclaims it.
  - The **host code** is 8 random characters from an unambiguous alphabet (no 0/O, 1/I/L). It is shown only on host devices, and on the display only after a tap, because the display may be screen-shared.
  - Every successful join returns a random **session token**, stored in `sessionStorage` and presented on reconnect so the device gets the same identity and score back. `sessionStorage` is per tab, so one computer can test several roles in several tabs.
  - If a player's token is lost (for example the phone's browser discarded the tab), joining again with the **same name** reclaims their seat, but only while that seat is disconnected. The old token is then retired.
- **Pros:** 4 digits are easy to read aloud or type on a phone. The host code is not practical to guess. Reloads are painless.
- **Cons:** 10,000 lobby codes means guessing is possible. That is acceptable, since a lobby holds no secrets for players. Tokens are per tab, so closing the tab loses the token (reclaim by name covers this). Anyone who knows a disconnected player's name could take their seat; that's acceptable at a party.
- **Alternatives:** *Accounts:* out of scope. *Host code derived from the lobby code:* guessable, which breaks R-4.

### AD-9 — Question sets as versioned JSON, validated with a schema

- **Status:** Accepted · **Serves:** C-1–C-8 (pillar P6)
- **Decision:**
  - A set is a JSON file containing `schemaVersion`, set metadata, and categories. Each question has an `id`, `prompt`, `answer` and `value`.
  - **v2** (current): a category holds `questions`, `subcategories`, or both. Each sub-category holds its own `questions`, like a small question set (Anime → Villains, C-8).
  - **v1** files (categories with `questions` only) are migrated to v2 on load. Exports are always v2.
  - Ids may only contain letters, digits, `-` and `_`, because they become parts of column keys and file names.
  - Sets are validated with Zod in `shared`, on import and on load. Bonus questions are chosen when a game starts, not stored in the file (AD-17).
- **Pros:** Easy to hand-edit, diff in git and share. One schema covers the starter set, import and export. `schemaVersion` allows migrations later.
- **Cons:** Editing JSON is unfriendly for non-technical hosts. A CSV import or an in-app editor may come later.
- **Alternatives:** *CSV:* friendlier in spreadsheets, but awkward for nesting. *Database-backed editor:* heavier than Phase 2 needs.

### AD-10 — Sound and effects play on host devices

- **Status:** Accepted · **Serves:** G-10, N-3
- **Decision:** Right/Wrong cues play on the display, which reaches the room's speakers or the call's screen-share audio, and optionally on the controller. Players' phones only vibrate (N-6). Audio is unlocked by the host's first tap, because browsers block autoplay. After a reload, see AD-30.
- **Pros:** One audio source avoids a dozen phones playing out of sync.
- **Cons:** Online players depend on the host sharing audio along with the screen.

### AD-11 — Testing strategy

- **Status:** Accepted · **Serves:** R-6, N-4, G-7–G-9, T-4, T-5, T-6 (pillars P2, P4)
- **Decision:**
  - **Unit and socket tests (Vitest, `npm test`):**
    - covers `shared` rules, the game state machine, the view projector, the question library and the socket layer;
    - includes privacy tests asserting that no view leaks an answer, a bonus or another player's bet;
    - runs in about a second, as part of `npm run check` and the pre-commit hook.
  - **Browser tests (Playwright, `npm run test:e2e`, in `e2e/`):**
    - builds the app and starts the real production server on its own port, with a throwaway `DATA_DIR`;
    - drives a display (single-device host) and up to four phones, in separate browser contexts, through whole games: joining by QR link, the controller hand-off, reloads, setup and import/export, bonuses, betting rounds, the #2 queue, and the Close delay;
    - a shared fixture fails any test whose pages log a console error.
  - The browser tests use real timers, set short in the tests' lobby setup where the spec allows (G-17), so the suite takes about 20 s. That's too slow for every commit, so it runs in CI (AD-15) rather than in the pre-commit hook.
  - Locally, `PW_CHANNEL=msedge` (or `chrome`) uses an installed browser instead of downloading Chromium.
- **Pros:**
  - The riskiest logic (scoring, wagers, privacy) is pure and fast to test.
  - The browser suite checks what players actually see, including text other devices must never show.
- **Cons:**
  - Browser tests are slower and more timing-sensitive. They wait on state with Playwright's auto-retrying assertions, never fixed sleeps, and get one retry in CI.
  - Exact scores require turning off the default random bonus (`noBonus()`).
  - Privacy assertions check structure, not text (T-6). For example, "no view but the bettor's has a `stake` field" instead of "no view contains `173`".
    - A text search once failed about 1 run in 500, whenever the random lobby code contained the stake's digits.
    - That test now pins such a lobby code to guard against the mistake.

### AD-12 — Self-hosted single process, one port, same origin

- **Status:** Accepted · **Serves:** N-9, N-10, N-3
- **Context:** Testing and game nights run on the owner's own machine. They are exposed through Cloudflare Tunnel when players are remote or the venue changes. For regular use it moves to an EC2 instance or a machine at home.
- **Decision:**
  - One Node process serves the built client (static files) **and** Socket.IO on a single HTTP port.
  - The client always connects to its own page's origin (`window.location`) and never to a hard-coded URL, so the same build works on `localhost`, a LAN IP, a tunnel hostname or a real domain.
  - Configured by environment: `PORT` (default 3000) and `HOST` (default `0.0.0.0`, so phones on the same Wi-Fi can reach it). On start-up the server logs its LAN URL(s).
  - **Game night through a tunnel:** run the server, then `cloudflared tunnel --url http://localhost:3000`, which gives a quick HTTPS URL with WebSocket support. Use a named tunnel for a stable hostname.
  - **Later:** the same process runs on EC2 or a home machine, behind Cloudflare Tunnel or a reverse proxy (Caddy or nginx) that terminates TLS. A Dockerfile may be added then.
- **Pros:**
  - One origin means no CORS, one tunnel and one hostname.
  - No cloud account is needed for testing.
  - The tunnel gives HTTPS without opening router ports.
  - Small footprint: in-memory state, no database (AD-7).
- **Cons:**
  - Uptime depends on the host machine.
  - A quick tunnel's URL changes every run.
  - Mixing LAN and tunnel players adds latency differences that affect buzz fairness (N-7). The host handles this by telling everyone which address to use; the QR code (AD-13) points everyone at one address by default.
- **Alternatives:**
  - *Separate static host + API server:* two origins, CORS, and two things to tunnel.
  - *Serverless/edge functions:* no long-lived WebSockets and no in-memory state, which conflicts with AD-1 and AD-7.
  - *Managed PaaS (Fly.io, Render):* fine later, but not needed now.

### AD-13 — Join QR code generated on the display, from one resolved join URL

- **Status:** Accepted · **Serves:** R-9, R-10, N-9, N-7
- **Context:** At a home game night, scanning a code beats reading out an address. The address must be one that *phones* can reach, and the browser showing the display often can't know it: a display opened at `localhost` would put `localhost` in the QR, which no phone can use.
- **Decision:**
  - The server works out a single **join URL** and sends it in the display's view. Its priority order:
    1. the `PUBLIC_URL` env var (for example the Cloudflare Tunnel hostname);
    2. the origin the display was loaded from, if it isn't `localhost`/`127.0.0.1`;
    3. the server's first LAN address.
  - The QR encodes `<join URL>/?code=1234`. Opening it pre-fills the lobby code, so the player only enters a name.
  - The display renders the QR in the browser with a small library (e.g. `qrcode`), next to the same URL in plain text.
- **Pros:**
  - Works offline on a home LAN and sends no data to third-party QR services.
  - Everyone who scans lands on the same address, which nudges a mixed-location game toward one route (N-7).
  - The plain-text URL stays available for anyone who can't scan.
- **Cons:**
  - The server has to guess the LAN address. A machine with several network interfaces (VPN, Docker, Wi-Fi + Ethernet) may pick the wrong one; the host can pick another in the lobby (AD-31), or set `PUBLIC_URL`.
  - A quick tunnel's URL changes every run, so `PUBLIC_URL` must be set each time (or use a named tunnel).
- **Alternatives:**
  - *QR from the display's own `window.location`:* simplest, but breaks whenever the display runs on `localhost`.
  - *Third-party QR image API:* no dependency, but needs internet access and leaks the join URL.
  - *Host types the URL in settings:* always correct, but one more setup step on every game night.

### AD-14 — Spec traceability enforced by git hooks

- **Status:** Accepted · **Serves:** T-1, T-2, T-3, T-4
- **Context:** The spec exists so that every change and decision can be checked against intent. Checking by hand gets skipped.
- **Decision:**
  - `scripts/check-spec.mjs` (`npm run check:spec`) parses SPEC.md's requirement tables and fails on:
    - duplicate or malformed IDs;
    - references in the docs or source (`packages/**`) to IDs that don't exist;
    - decisions without a `**Serves:**` line naming a requirement;
    - TODO tasks after Phase 0 that cite no requirement;
    - requirements that no TODO task covers.
  - `scripts/check-commit-msg.mjs` requires a `Spec:` trailer naming existing requirement IDs, or `Spec: none (reason)`.
  - Hooks live in `.githooks/`, enabled by `npm install` (the `prepare` script sets `core.hooksPath`):
    - **pre-commit** runs `npm run check`: spec trace, typecheck, lint, format check, tests;
    - **commit-msg** runs the trailer check.
- **Pros:**
  - No extra dependencies; plain Node scripts that a future CI job can run as-is.
  - Catches drift in both directions: code citing intent that doesn't exist, and intent that nothing delivers.
- **Cons:**
  - Client-side hooks can be skipped with `--no-verify`. CI (AD-15) re-runs the same checks, so a skipped hook only delays the failure.
  - Parsing Markdown tables with a regex is brittle, so SPEC.md §1 documents the table format the checker relies on.
  - The full check runs on the working tree, not just staged files, and takes a few seconds per commit.
- **Alternatives:**
  - *husky + lint-staged:* faster staged-only checks, but adds dependencies and still can't do whole-repo trace checks.
  - *CI only:* binding, but feedback comes after the push.
  - *Requirements in YAML instead of Markdown:* more robust to parse, but harder to read and review.

### AD-15 — GitHub Actions CI re-runs every check

- **Status:** Accepted · **Serves:** T-1–T-5
- **Context:** The git hooks (AD-14) run on the developer's machine and can be skipped. `main` needs checks that can't be skipped.
- **Decision:** `.github/workflows/ci.yml` runs on every push and pull request to `main`:
  - **Checks**, on Ubuntu *and* Windows: `npm ci`, `npm run check` (spec trace, typecheck, lint, format, tests), `npm run build`.
  - **Browser tests**, on Ubuntu with Playwright's Chromium: `npm run test:e2e` (AD-11). The report and traces are uploaded when it fails.
  - **Dependencies:** override check against the npm registry, plus `npm audit --audit-level=high` (N-17, AD-2).
  - **Docker image:** build, run and smoke-test the container (N-16, AD-23).
  - **Spec trailers:** `scripts/check-commits.mjs` applies the commit-message rule to every new commit (the PR's commits, or the push's `before..after` range).
  - Branch protection on `main` must require these checks for them to block merges. That is a GitHub repository setting, not something the workflow can set.
- **Pros:**
  - The same scripts run locally and in CI, so a failure in one reproduces in the other.
  - The Windows job catches lockfiles missing platform packages (the npm bug in the README) before they reach a developer.
- **Cons:**
  - Two operating systems double the CI minutes.
  - Commits that predate the trailer rule can't be checked retroactively; the check only looks at new commits.
- **Alternatives:**
  - *Ubuntu only:* cheaper, but misses Windows-only install breakage.
  - *A required "Spec:" field in the PR template instead of per commit:* coarser; one PR could hide unmapped commits.

### AD-16 — One question library per server: built-in sets plus imported files

- **Status:** Accepted · **Serves:** C-3, C-4, C-5, C-11, R-6
- **Context:** Hosts want to bring their own sets and reuse them at later game nights (C-4), and to mix categories from any sets (C-5).
- **Decision:**
  - `QuestionLibrary` loads every `*.json` from `content/` (built-in, read-only) and from `data/question-sets/` (imported). The folders can be changed with `CONTENT_DIR` and `DATA_DIR`.
  - The library is shared by every lobby on the server.
  - **Import:** a host sends the file's text over their socket. The server validates it, migrates it to v2, and writes it as `data/question-sets/<set id>.json`. It refuses files over 1 MB, ids already in use, and more than 200 imported sets.
  - **Export:** goes over the socket too, never a public web address, so only host sessions can download answers (R-6).
  - **Delete:** only for imported sets. Lobbies that had picked a deleted set's columns lose them from their setup.
  - **Host views** get a catalog of set and category names with question counts, and no questions.
  - **At start-up**, a broken built-in file stops the server, because it ships with the app. A broken imported file is skipped with a warning.
- **Pros:**
  - Plain files: easy to back up, inspect, or drop in by hand.
  - No database.
  - Answers never leave the server except to hosts.
- **Cons:**
  - Anyone who can create a game can import or delete sets on the server. That's acceptable on a home server; size and count limits keep it bounded.
  - Several servers don't share their sets.
- **Alternatives:**
  - *Per-lobby imports kept in memory:* nothing to clean up, but sets are lost after each game, which the owner chose against.
  - *A plain HTTP upload/download API:* simpler for tools, but export would need its own authentication to protect answers.

### AD-17 — The board is built once, when the game starts

- **Status:** Accepted · **Serves:** C-5, C-6, C-7, C-9, C-10
- **Decision:**
  - In the lobby, the host's setup is just column keys plus the bonus count and multiplier:
    - `set/category` is a whole category, drawing on all its questions, sub-categories included (C-9);
    - `set/category/sub` is a single sub-category (C-8).
  - At **Start**, `buildBoard` (pure, in `shared`, with randomness injected) does three things:
    - resolves the keys through the library;
    - picks one random question per point value in each column (C-10);
    - picks the bonus questions at random from the whole board (C-6).
  - The resulting board is a snapshot owned by the game. Question ids are prefixed with the set id so mixed sets can't collide.
  - Bonus ids stay on the server. The board view sends face values only, and the current question carries `bonusMultiplier` only once it is picked (C-7).
  - Scoring uses the effective value (face × multiplier) for the first answer and for steals.
- **Pros:**
  - A running game can't be disrupted by imports or deletes.
  - Tests can fix the randomness.
  - The privacy rule for bonuses lives in the view projector with the other privacy rules (AD-5).
- **Cons:**
  - Setup changes after Start need a new game.
  - The host also can't see where the bonuses are, which is the owner's choice (C-7).
- **Alternatives:**
  - *Pick a bonus when each question is selected:* lets bonus odds drift during the game and is harder to test.
  - *Store bonus flags in the set file:* bonuses become predictable from one game to the next.

### AD-18 — Wagering is a server-timed phase, with bets settled on the first answer

- **Status:** Accepted · **Serves:** W-1–W-13, G-9, G-14–G-16, R-6 (on-screen queue wording: G-16)
- **Context:** Bets must stay private until the answer is judged (W-6), must not stall the game, and must keep answering worth more than betting (W-3, W-10).
- **Decision:**
  - **When betting happens:** betting waits until the buzz order is settled, so no money goes down while the steal slot is still open (W-1, G-16). Only the buzzes that can matter count: #1, plus #2 with steals on (G-9, G-14).
    - With steals off, betting opens at the first buzz.
    - With steals on, it opens at the second buzz, or when the queue window (`setup.queueSeconds`, G-17) runs out.
    - Buzzing closes once betting opens. If nobody can bet, the game goes straight to `ANSWERING`.
    - Eligible bettors are fixed when the round opens: every connected player except #1 who has points, #2 included (W-2, W-5, W-13).
    - There is one round per question, on #1's answer only. The one steal never reopens betting.
  - **Bets:**
    - Bets live only in the game on the server.
    - The view projector sends each player their own bet and cap, and gives every screen just "placed / eligible" plus the time left (W-6).
    - A bet is final once placed: money on the table (W-13). A stake of 0 is a pass, and no bet by close counts as 0.
  - **Closing:** betting closes when every eligible player who is still connected is in, when the host presses **Close betting**, or when the timer runs out (W-7, W-12, W-13).
    - The game stores its deadlines and reports the next one through `nextDeadline()`. There are three: the queue for #2 closing (G-16), the betting timer (W-12), and the moment Close unlocks for an unbuzzed question (G-15). The socket layer keeps one `setTimeout` per lobby that calls `expireDeadline()`, then re-sends views.
    - The Close unlock changes no state. It only re-sends views so the host's button appears; `canClose()` is the rule, checked again on the server when Close is pressed.
    - A disconnect re-checks "all in", so a dropped phone never holds up the round.
  - **Settlement:**
    - Bets settle once, when the first answer is judged (W-8), using `settleWager`. Scores never go below zero (W-4).
    - The result list then becomes public in `lastSettlement` (W-11).
    - Once anyone buzzes, the question must be judged; the host can't close it (G-15). Bets therefore always settle. A stake of 0, whether sent or by not betting in time, is a pass (W-3, W-7).
  - **Steals:**
    - A per-question ledger of each player's net gain caps a steal at `value − max(0, gain so far)` (`stealAward`, W-10).
    - With steals off, the first wrong answer closes the question (G-14). With steals on, #2's answer is the last one (G-9).
  - **Pure rules:** `wagerCap`, `isValidStake`, `settleWager` and `stealAward` are pure functions in `shared` (pillar P4). The client uses the same cap the server enforces.
- **Pros:**
  - Privacy is enforced in one place, like answers (AD-5).
  - The timer lives on the server, so a slow phone can't extend it, and clients only display a countdown.
  - Every rule from the spec's worked example is a unit-tested pure function.
- **Cons:**
  - The countdown started from the time left when each view was sent, so it drifted by about one network trip. AD-29 sends deadlines instead.
  - A server restart mid-round loses the round, along with everything else (AD-7).
  - The W-10 cap relies on settling the bets before the steal is judged; the ledger keeps that order explicit.
- **Alternatives:**
  - *Client-side timers:* simpler, but a phone could keep betting open by never reporting.
  - *Settling bets when the question ends:* would let a steal change the bets' outcome, which W-1 rules out.
  - *Opening betting at the first buzz with steals on:* players could bet and then buzz to become the stealer. Waiting for #2 settles the order first (G-16).
  - *Showing bets to the host controller:* rejected by W-6.

### AD-19 — Keep screens awake: Wake Lock API, else a silent looping video

- **Status:** Accepted · **Serves:** N-11, N-12, N-13
- **Context:** Phones locking mid-game make players miss buzzes and bets. The standard Screen Wake Lock API only exists on secure pages (HTTPS or localhost), and phones usually join over the plain-HTTP Wi-Fi address (AD-12), where it's missing.
- **Decision:** `client/src/wake.ts` keeps the screen on for every device that is in a game, from lobby to final standings: phones, display and controller (N-11, N-12).
  1. Use `navigator.wakeLock.request('screen')` where it exists.
  2. Otherwise, or if the lock is refused, play a tiny silent looping video. A playing video keeps phones awake, and muted inline video may start without a tap. The two clips (webm and mp4, about 12 KB) are imported from `nosleep.js` (MIT, Rich Tibbett); its looping approach is copied, but none of its other code.
  3. If neither works, the status becomes `blocked` and a one-line hint asks the player to turn off auto-lock (N-13).
  - Browsers drop the lock and pause video when the page is hidden, so the module re-acquires when the page becomes visible again.
  - Some browsers only allow the video after a tap, so every tap retries until the screen is awake.
  - Leaving the game releases everything.
  - The logic is a `ScreenWake` class with the browser injected (`WakeEnv`), so it's unit-tested without a browser. The browser tests replace the API and video playback to check each path.
- **Pros:**
  - Works over the plain Wi-Fi address as well as HTTPS, with no setup.
  - No console noise.
  - One small file.
- **Cons:**
  - Whether a silent video keeps a given phone awake depends on that phone's browser, so it needs checking on real phones.
  - The video uses a little battery while a game runs.
- **Alternatives:**
  - *The `nosleep.js` library as-is:*
    - it logs to the console;
    - it doesn't fall back to video when the Wake Lock API is present but refused;
    - its video isn't muted;
    - for very old iOS it reloads the page every 15 seconds, which would drop the game's connection.
  - *Only the Wake Lock API:* would do nothing for phones on the plain Wi-Fi address, which is the main case.
  - *Requiring HTTPS on the LAN:* needs certificates on a home network, which is too much setup for a game night.

### AD-20 — One session holds a game's host controls

- **Status:** Accepted · **Serves:** R-11, R-12, C-12, R-3, R-5
- **Decision:**
  - **Who holds the controls:** `GameManager.controlsHolder()` is the one host session whose view is `both` (single-device display) or `controller`. Every host power goes through a `holder()` check in the socket layer: host actions, import, export and delete (C-12). Display-only sessions and players are refused.
  - **Claiming (R-11):** `claimControls()` applies the rules for a host-code join, and for a display asking to show its controls again. It is allowed when:
    - nobody holds the controls;
    - the holder has no connected socket; or
    - the holder approves the claim (AD-25, which replaced the two-minute hand-over window that showing the host code used to open).
  - **After a claim:**
    - A display holder becomes display-only.
    - A controller holder is deleted and its sockets get `session:ended`, so its device returns to the start screen and its token can't resume. There is never a second host.
    - A holder resuming its own token keeps the spot unless someone claimed it since.
  - **Views:** host views carry `controlsElsewhere` (this screen is display-only while another device holds the controls) and, for the holder, `controlsRequest` (AD-25).
  - **Abandoned games (R-12):** `sweepIdle()` also removes games idle for 30 minutes with no connected host socket. The 2-hour sweep stays as the backstop (AD-7).
- **Pros:**
  - One check guards every host power.
  - The two-device setup keeps working through a deliberate hand-over.
  - A dropped host can be replaced with the code.
- **Cons:**
  - Anyone with the host code can take over a host whose device has dropped. That's intended (R-11), but it means the code should stay private.
- **Alternatives:**
  - *One game per server:* simpler permissions, but stops two groups from using one server.
  - *Host passwords:* more setup than a game night needs.
  - *Asking the holder to approve each claim:* first rejected as needing both devices at hand; adopted later as AD-25, since a hand-over always has both devices at hand.

### AD-21 — Replays prefer questions the lobby hasn't seen

- **Status:** Accepted · **Serves:** G-18, G-19
- **Decision:**
  - **Restart:** the `restart` host action (**Play again** after game over, or **Restart** mid-game after a confirm) keeps players and setup and resets scores. It drops the board, the current question and any bets, and returns to `LOBBY`.
  - **History:** the server's play history (AD-28, which replaced a `playedBefore` set that lived as long as the lobby and was filled at restart).
  - **Picking:** `buildBoard` picks, for each column and value, at random among unplayed candidates. Only when a value has none left does it reuse one: the one shown longest ago (AD-28; it used to be a random played one).
  - **Warning:** in the lobby, `repeatColumns()` (via `columnsThatRepeat`) names the setup columns that will repeat. Host views carry it, and setup shows "some questions will repeat in: …".
  - `lastJudgement` and `lastSettlement` keep counting across restarts, so effects don't replay on screens that are already open.
- **Pros:**
  - Reuses the pure board builder (AD-17), so it stays easy to test.
  - No change to the question-set format.
  - The host sees in advance where repeats will happen.
- **Cons:**
  - The history lived in memory and was lost with the lobby, and reuse was random among played questions. AD-28 fixes both.

### AD-22 — The question editor edits a draft and saves through import validation

- **Status:** Accepted · **Serves:** C-13, C-12, C-4, C-11
- **Decision:**
  - **Where it is:** in lobby setup, the device holding the controls gets **New set**, **Edit** (imported sets) and **Copy** (built-in sets).
  - **Editing:** the editor (`QuestionEditor.tsx`) edits a draft in the browser:
    - the set name;
    - categories and sub-categories;
    - questions, with prompt, answer and points.
    - New items get random ids.
    - Opening a set loads it through a host-only call (`host:exportSet` for a copy, `host:editSet` for an imported set, which also locks it; AD-26), so answers still only reach the holder (R-6).
  - **Copying:** **Copy** gives a built-in set a new id and "(copy)" name, so the original stays read-only.
  - **Saving:** `host:saveSet { set, replaceId }` goes through the same `holder()` check as other host powers (C-12). On the server, `QuestionLibrary.saveSet`:
    - validates the draft with the same schema and limits as imports;
    - refuses built-in ids, an id change on an existing set, and a new set whose id already exists;
    - writes the result to `data/question-sets/`.
  - **Errors:** they come back as `path: message` lines. The editor outlines each field whose path matches and lists the messages.
  - **Running games:** they keep their board snapshot (AD-17).
  - **Shared screens:** in single-device mode the editor warns that the screen may be shared, because answers typed there are visible.
- **Pros:**
  - One validation path for imports and edits.
  - Built-in content stays untouched.
  - No new storage.
- **Cons:**
  - Whole-set saves were last-write-wins: if two hosts edited the same imported set at once, one overwrote the other. AD-26 adds an edit lock and a change check.
  - The editor fitted a narrow side panel, so long sets meant scrolling. AD-27 gives it the whole screen.

### AD-23 — One container image, configured by environment, with sets on a volume

- **Status:** Accepted · **Serves:** N-14, N-15, N-16, N-9, N-10, AD-12
- **Decision:**
  - **Build:** a multi-stage `Dockerfile` on `node:22-bookworm-slim`. The build stage runs `npm ci` and `npm run build`. The runtime stage installs only the server's and shared package's production dependencies, then copies in the built server, the built client and `content/`.
  - **Runtime:** runs as the `node` user and listens on `PORT` (default 3000). Imported and edited sets go to `DATA_DIR=/data`, a volume, so they outlive the container. A `HEALTHCHECK` calls `/healthz`.
  - **Join address:** inside a container the "LAN address" is the container's own, so the join QR needs `PUBLIC_URL` (the tunnel hostname or the host's LAN address), or the display opened through that address. The server warns at start-up when it runs in a container without `PUBLIC_URL`.
  - **`docker-compose.yml`:** runs the app with a named volume and `restart: unless-stopped`. An optional `tunnel` profile adds `cloudflared` using a named-tunnel token, so the join address stays the same between game nights, with no open router ports.
  - **`docs/HOSTING.md`:** step-by-step guides for Docker anywhere, a home server, EC2 and the named tunnel.
  - **CI:** a job builds the image, starts it, smoke-tests it over HTTP and sockets, restarts it, and checks that an imported set is still there.
- **Pros:**
  - One artifact runs the same on a laptop, a home server or EC2.
  - Data is separate from code, so upgrades are a pull and restart.
  - The tunnel profile needs no inbound ports.
- **Cons:**
  - The join address must be configured.
  - Images are built per platform: CI builds amd64, and arm64 hosts (a Raspberry Pi or EC2 Graviton) build their own with the same command.
- **Alternatives:**
  - *Plain Node on the host (`npm start`):* still supported, but needs Node and the repo on the server.
  - *A PaaS (Fly.io, Render):* less to run, but a paid third party and not "a machine in my house".
  - *Reverse proxy with certificates (Caddy):* fine on EC2, but a tunnel avoids opening ports and managing certificates at home.

### AD-24 — The lockfile is checked for every platform's native packages

- **Status:** Accepted · **Serves:** N-18, T-4, T-5
- **Context:** Twice, adding a dependency with npm 11.5.2 silently removed every platform package of esbuild and rolldown from `package-lock.json` (npm/cli#4828). `npm ci` then broke on the next machine. Reproduced in a scratch copy:
  - npm 11.5.2 loses 56 entries;
  - npm 11.21.3 and npm 12.2.3 keep them all.
  - npm 12 needs Node 22.22 or later, so 11.21.3 is the lowest fixed version that works everywhere we run.
- **Decision:**
  - `scripts/check-lockfile.mjs` (`npm run check:lockfile`, part of `npm run check`, so pre-commit and CI) fails if any locked package declares an optional dependency that has no entry of its own in the lockfile. Its message explains the fix.
  - `package.json` records `"packageManager": "npm@11.21.3"`, and the README asks for npm 11.21.3 or newer. Nothing enforces the version: `npm ci` from a good lockfile works with any npm, including the npm 10 bundled with Node 22 in CI and Docker. Only lockfile-changing commands hit the bug, and the check catches those.
- **Pros:**
  - The bug can no longer reach `main`: the commit that would carry it fails the pre-commit check.
  - It's generic, covering any package with per-platform optional dependencies, not only esbuild and rolldown.
- **Cons:**
  - A developer on an old npm still gets a broken lockfile locally, and only learns at commit time. The check's message says how to fix it.
- **Alternatives:**
  - *`engine-strict` with `engines.npm`:* blocks old npm outright, but also breaks `npm ci` on Node 22's bundled npm 10 in CI and Docker unless npm is upgraded there too.
  - *Always regenerating the lockfile from scratch:* works, but churns every dependency's version.

### AD-25 — A hand-over is a request the holder approves

- **Status:** Accepted · **Serves:** R-13, R-11, R-3
- **Context:** AD-20 let showing the host code open a two-minute window in which anyone with the code could take the controls. The holder had no say over who did.
- **Decision:**
  - **Requests (R-13):** while a connected device holds the controls, a host-code join (`host:join`) or a display-only screen asking for its controls back (`host:setView` with `both`) opens a request instead of being refused. `GameManager` keeps at most one request per game: the asking socket, and the display session if it is a display asking. A second asker is refused with "try again".
  - **Held acks:** the socket layer keeps the asker's ack and answers it only when the request ends. It tells the asker `host:awaitingApproval` right away, so the screen can say it's waiting. A granted host-code join gets its `SessionInfo` in that ack, as a direct claim would.
  - **Answers:** the holder's view carries `controlsRequest` (`device` or `display`); nobody else's does. The holder sends `host:answerRequest`. Approving runs the AD-20 claim (the holder becomes display-only or is signed out); declining refuses the asker.
  - **Ending without an answer:** the asker can send `host:cancelRequest`, and a request ends when its socket disconnects. When the holder disconnects, leaves or hides its controls, `settleRequest()` grants the open request, so nobody waits on a host that has gone (R-11).
  - **No window:** `host:offerControls`, `offerUntil` and `handoffOpen` are removed. **Host code** / **Hand over** only shows the code.
  - **Unchanged:** with no connected holder, the code claims at once, exactly as in AD-20.
- **Pros:**
  - Knowing the code is no longer enough to take a connected host's controls; the host decides each time.
  - Hand-over is one step for the host (approve) instead of two (open the window, then hope the right device claims it).
  - The rules stay in `GameManager`, testable without sockets; the socket layer only parks and answers acks.
- **Cons:**
  - A hand-over needs both devices at hand: the new one to ask, the old one to approve.
  - Someone with the code can put a request on the host's screen. The host declines it, and only one can be open at a time.
  - A request is granted if the holder drops while it's open, even if the holder would have declined. That's the same power the code already has over a dropped host.
- **Alternatives:**
  - *Keep the window and add approval inside it:* two steps for every hand-over, and no extra safety, because approval is already the gate.
  - *Decline the request when the holder drops, and let the asker retry:* a page reload on the host wouldn't hand over, but the person trying to rescue a dead host has to ask twice.
  - *A queue of requests:* the host could approve the wrong one; one at a time is clearer.

### AD-26 — A set open in the editor is locked to one socket, and saves check a revision

- **Status:** Accepted · **Serves:** C-14, C-13, C-12
- **Context:** AD-22 saves a whole set at a time, so if two hosts (in one game after a hand-over, or in two games on one server) edit the same imported set, the second save silently replaces the first.
- **Decision:**
  - **Opening (C-14):** **Edit** on an imported set sends `host:editSet { setId }` instead of `host:exportSet`. It goes through the `holder()` check (C-12), takes the set's lock and returns the set's JSON and its `revision`. If another socket holds the lock, it is refused. **Copy** of a built-in set still uses `host:exportSet`: the copy is a new set, so nothing is locked.
  - **The lock:** `EditLocks` (`packages/server/src/editLocks.ts`) maps a set id to the socket id editing it, one set per socket. It is in memory, like games (AD-7), and server-wide, because the library is (AD-16).
  - **Releasing:** a successful save over the set, `host:closeEditor` (the editor's Cancel), the socket disconnecting, or its session losing the controls (a hand-over or hiding them). The lock belongs to a socket rather than a session, so a closed tab or a reloaded page can't leave a set locked.
  - **Others see it:** catalog entries carry `editing: true` while a set is locked. Setup shows "being edited" in place of **Edit** and **Delete**, and every lobby's hosts get a fresh view when a lock changes. `host:deleteSet` and `host:saveSet` over a set locked by another socket are refused on the server too.
  - **Revision:** a set's revision is a hash of its stored JSON, so it needs no extra state and survives restarts. `host:saveSet` over an imported set carries the revision the editor opened. `QuestionLibrary.saveSet` refuses a mismatch, and updates the set in memory before awaiting the file write, so a second save that arrives during the write sees the new revision. This covers a lock that lapsed while the editor's device was disconnected.
- **Pros:**
  - The normal case is prevented, not detected: a second host can't start editing a set someone else is editing.
  - The revision check makes "never silently overwritten" hold even when a lock lapses.
  - No new storage and no timers: socket disconnects already end locks.
- **Cons:**
  - A host who reconnects mid-edit loses the lock until they save. Their save still goes through if nobody changed the set meanwhile; if somebody did, it is refused and they keep the draft to copy from.
  - Two hosts can't work on one set at once. Each edits a copy or takes turns.
- **Alternatives:**
  - *Revision check only (optimistic concurrency):* simpler, but the second host learns of the clash only after doing the work.
  - *Lock by session instead of socket:* survives a reconnect, but a tab closed mid-edit would leave the set locked until its game ends.
  - *Merging edits per question:* the most flexible, but a large change to the editor and the save format for a rare case.

### AD-27 — The editor is a full-screen layer over the host's screen

- **Status:** Accepted · **Serves:** C-15, C-13, R-13
- **Context:** AD-22 put the editor where setup lives: the 18–24rem side panel on a single-device screen, a 40rem column on a controller. A set with a dozen categories is a long single column of cramped rows.
- **Decision:**
  - **Where it renders:** `QuestionEditor` still opens from setup (`GameSetup`), and its state stays there, but it renders through a React portal into `document.body` as a fixed layer over the whole viewport. A portal keeps it out of the side panel's scroll box, so no ancestor style can trap it in the panel.
  - **Stacking:** the layer sits above the game's transient effects (flash, settlement, wake hint) and below the reconnect banner and the hand-over request (R-13), so the holder can still answer a device asking for the controls. Approving ends this device's controls; the editor closes with them and the lock is released (AD-26).
  - **Layout:** a top bar holds the title, the set name, the number of categories and questions, **Cancel**, **Save set**, the shared-screen warning (AD-22) and any reason a save was refused. Only the area below it scrolls, so the bar never covers a category the outline jumps to. There, categories are cards in a responsive grid, side by side when the screen is wide enough. On wide screens an outline lists categories and sub-categories with their question counts, marks the ones with errors and scrolls to them. On narrow screens a question row wraps the answer and points under the question.
  - **Page behind:** the page under the layer doesn't scroll while the editor is open. It is a `dialog` (with `aria-modal`) named by its heading. Escape does nothing, so a stray key can't throw a draft away.
- **Pros:**
  - Long sets use the screen's width; Save is always one tap away.
  - No router or new screen state: setup still decides when the editor is open, as before.
  - The hand-over request and connection banner keep working over it.
- **Cons:**
  - On a single-device screen the lobby, including the join QR, is hidden while the editor is open. A host editing during a party has to close it for latecomers to scan in.
  - A draft is still lost if the controls are handed over mid-edit (as before).
- **Alternatives:**
  - *A native `<dialog>` opened with `showModal()`:* the browser's top layer would cover the hand-over request and the reconnect banner too.
  - *A separate page or route:* the app has no router, and leaving the host view would drop its socket listeners and setup state.
  - *A wider side panel while editing:* still shares the screen with the board, and a phone controller gains nothing.

### AD-28 — The server keeps a play history on disk, and reuse picks the question shown longest ago

- **Status:** Accepted · **Serves:** G-20, G-19
- **Context:** AD-21 kept played questions in a per-lobby set, filled at restart, and reused a random played question when a value ran out. A new lobby forgot everything, and reuse could pick the question played a minute ago over one from last week.
- **Decision:**
  - **History:** `PlayHistory` (`packages/server/src/history.ts`) maps a namespaced question id (`set/question`) to when it was last shown, in ms. It is server-wide, like the library (AD-16), and saved as `played.json` in `DATA_DIR`, next to `question-sets/`, so it outlives lobbies and restarts (AD-7 still holds for games).
  - **Recording:** a game records a question when the host shows it (G-3), not at restart. A question picked and put back unseen isn't recorded; a game that ends without a restart still counts.
  - **Picking:** `buildBoard(sources, setup, random, lastShown)` takes the history as a read-only map. For each column and value it picks at random among questions never shown. If there are none, it takes the one shown longest ago, with ties broken at random. It stays pure (AD-17).
  - **Warning:** `repeatColumns()` reads the same history, so a new lobby also warns where questions will repeat. It is worked out when a lobby's view is sent, so a lobby that is sitting in setup sees another game's questions in its warning at its next update. The board itself is always built from the latest history.
  - **Saving:** writes run one at a time, each to a temporary file that then replaces `played.json`, so a crash can't leave half a file. A missing file is an empty history. An unreadable one is logged and replaced at the next write: losing the history only makes repeats likelier.
  - **Forgetting:** deleting a set (C-11) drops its questions' entries. Nothing else expires.
- **Pros:**
  - Fair reuse: every question comes round before any comes round twice.
  - Survives the lobby and the server restarting, with no new storage beyond one small file on the existing volume (AD-23).
  - Game code stays synchronous: recording updates memory at once and saves in the background.
- **Cons:**
  - The history belongs to the server, not to a group. Two groups sharing a server share it, so each also avoids what the other has seen. That only changes which questions come first.
  - There is no reset in the app; deleting `played.json` resets it.
  - Editing a question's text keeps its id, so it still counts as played.
- **Alternatives:**
  - *History per host device, in browser storage:* lost on a new device or after a hand-over, and the server would have to trust a list from the client.
  - *Keep the per-lobby set, but order reuse by time:* fair within a lobby, but a new lobby would still start from nothing.
  - *A full log of every game:* more than the board needs.

### AD-29 — Views carry deadlines in server time, and each screen estimates the server's clock

- **Status:** Accepted · **Serves:** N-19, W-12, G-16
- **Context:** AD-18 sent the time left (`remainingMs`) as of when a view was built. A screen counted down from when the view arrived, so it ran late by the network delay, and each resent view restarted the countdown from a slightly different figure.
- **Decision:**
  - **Deadlines, not durations:** views carry each running timer as `{ endsAt, seconds }` (`wagering.timer` and `buzzWindow`): the server's own deadline in epoch ms, and the timer's full length. Neither changes between sends, so a resent view doesn't restart a countdown.
  - **Clock estimate:** `time:sync` answers with the server's `Date.now()`. The client (`packages/client/src/clock.ts`) sends a few pings when it connects, keeps recent samples, and uses the one with the shortest round trip: offset = server time − the midpoint of send and receive. It samples again every minute and when the page becomes visible, since a phone waking from sleep may have stayed connected.
  - **Counting down:** `Countdown` shows `endsAt − (Date.now() + offset)`, rounded up to whole seconds and capped at `seconds`: an estimate a few milliseconds behind would otherwise show 31 on a 30-second timer for an instant. Before the first sample arrives, the offset is 0.
  - **The rule stays on the server:** the server still closes the window with its own timer (AD-18). The countdown is only a display.
- **Pros:**
  - Every screen reaches zero together, when the server closes the window, whatever its clock says and however late the view arrived.
  - Accurate to within half the shortest round trip seen, usually a few milliseconds on Wi-Fi.
  - A small protocol change, with the estimate in one client module.
- **Cons:**
  - A few extra tiny messages per screen per minute.
  - Very lopsided network paths (slow one way, fast the other) still leave an error of up to half the round trip.
- **Alternatives:**
  - *Keep `remainingMs` and subtract half the measured round trip:* fixes the delay, but resent views still restart the countdown, and a jump in a phone's clock between views isn't caught.
  - *The server pushes a tick every second:* simple on the client, but a constant stream to every screen, and each tick still arrives late.

### AD-30 — The display starts its audio on load, and any tap turns it back on

- **Status:** Accepted · **Serves:** G-21, G-10, N-3
- **Context:** AD-10 unlocks audio with the tap that creates or joins the game. A reload loses that: browsers only let a page start audio after a tap on that page, so a reloaded display stayed silent until someone found and pressed **Enable sound**. The rule can't be worked around from the page, but the page can take every chance it is given.
- **Decision:**
  - **On load:** the display creates its `AudioContext` and asks it to start straight away. Where the browser allows autoplay for the game's address (a site setting, or a kiosk flag on a dedicated TV machine), sound works with no tap at all.
  - **Any tap:** while audio is not running, the display listens for the first `pointerdown` or `keydown` anywhere on the page and starts audio then. In single-device mode, the host's next tap on the board or controls does it; on a display driven from a controller, one tap on the TV does.
  - **What it shows:** whether sound is on follows the audio context's real state (`statechange`), not the last button press. While it is off, the header shows **Sound off: tap to turn on**. The same applies if the browser suspends audio later, for example on a phone or tablet in the background.
  - **Docs:** the README explains allowing autoplay for the game's address in Firefox, and the kiosk flag for Chrome or Edge on a machine kept for the TV.
  - **Testing:** headless browsers don't reliably block audio, and Playwright's own checks count as user gestures. So the blocked case is tested with an init script that lets audio start only while a real tap or key press is being handled. The allowed case uses the kiosk flag.
- **Pros:**
  - No new step: the tap that unlocks audio can be one the host was going to make anyway.
  - Where autoplay is allowed, a reload is silent for no time at all.
  - The indicator can't claim sound is on while the browser has it blocked.
- **Cons:**
  - A display driven only from a controller still needs one tap on its own screen after a reload, unless its browser allows autoplay.
  - Creating audio before a tap makes Chrome and Edge log a console warning on load.
- **Alternatives:**
  - *Remember that sound was enabled and restore it after a reload:* the browser won't allow it; the tap has to happen on the page.
  - *A muted video or audio element:* muted autoplay is allowed, but unmuting needs the same tap.
  - *Play cues on the controller instead:* the controller is the host's phone, not the room's speakers (AD-10).

### AD-31 — The host picks the join address from the addresses the server has

- **Status:** Accepted · **Serves:** R-14, R-9, N-9
- **Context:** AD-13 works out one join URL by guessing. On a machine with a VPN, Docker or WSL adapter, or with both Wi-Fi and Ethernet, the guess can be an address phones can't reach. `PUBLIC_URL` fixes it, but only after stopping the server, and only for someone who knows which address to set.
- **Decision:**
  - **The list:** the server lists every address the join QR could use, in AD-13's order: `PUBLIC_URL`, the screen's own address unless it is `localhost`, then the IPv4 address of each network adapter. Each comes with a label saying where it is from: `PUBLIC_URL`, "This screen's address", or the adapter's name. Physical adapters come before virtual ones (VPN, Docker, WSL, Hyper-V), which are now listed last instead of left out. Loopback and link-local (169.254.x.x) addresses are skipped, and an address is listed once. The adapters are read again whenever views are sent, so one that comes or goes shows up without a restart.
  - **The pick:** host views carry the list (`joinOptions`) beside `joinUrl`. In the lobby, the host controls show a **Join address** list when it has more than one entry. Picking sends `host:setJoinUrl` from the device holding the controls; the server accepts only an address on that device's own list.
  - **Scope:** the pick belongs to the lobby and is kept with its game. Every screen in the lobby (display, display-only screen, controller) then shows that address, whatever address each was opened at. Until the host picks, each screen uses AD-13's best guess, as before. A pick made on another screen, which may not be on this screen's list, stays listed as **Picked earlier**.
  - **In a container:** the adapters are the container's own (AD-23), so only `PUBLIC_URL` and the screen's address are listed.
  - **Testing:** the browser tests' server sets `PUBLIC_URL` to its own loopback address, so the list always has it and at least one adapter, on any machine.
- **Pros:**
  - A wrong QR is fixed from the lobby, with no restart and no env var.
  - Labels tell the adapters apart, so the host doesn't need to know their IP addresses.
  - Nobody can put an arbitrary address in the QR.
- **Cons:**
  - A pick lasts for that lobby only; a new lobby starts from the best guess again.
  - The list shows the addresses the server has, not the ones phones can reach, so the host may still have to try one.
  - Virtual adapters are now listed, so the host can pick one that phones can't reach.
- **Alternatives:**
  - *The host types any address:* covers every case, but a typo makes the QR useless, and it brings back the setup step AD-13 avoided.
  - *Remember the pick across lobbies, or on disk:* survives a new lobby, but adapter addresses change with the network and the DHCP lease, and lobbies on one server can be reached in different ways.
  - *Have a phone test which addresses work:* the phone has to reach the server before it can test anything, which is the problem being solved.

### AD-32 — A per-game stats tally on the server, turned into cards and awards at the end

- **Status:** Accepted · **Serves:** G-22, G-23, G-24, G-25, G-26, G-13
- **Context:** The end-of-game cards and awards need to know what happened during the game: who buzzed first and how fast, who answered right in which category, who stole from whom, and who bet what on whom. The game only keeps scores and the current question; everything else is forgotten when the question ends.
- **Decision:**
  - **Tally:** each game keeps a `GameStats` tally per player, in memory with the game (AD-7). The game updates it as things happen: each buzz (its position, and milliseconds since the question appeared, on the game's clock), each judged answer (its category, the points it earned, and for a steal, whose miss it followed), each settled bet including passes, every player's place after each score change, and joins after the start. **Play again** and **Restart** clear it.
  - **Cards and awards:** a pure function turns the tally, the players and the setup into cards. The awards are a list of definitions in the spec's order; each picks its winners from a figure, ties share, steal awards are skipped with steals off, and the per-player cap and the fallback (G-25, G-26) are applied as the list is walked; with **No limit** there is no cap. Results are built when views are sent at the end of a game.
  - **Views:** at the end of a game, views carry `results`. Host views (display, display-only, controller) get every card; a player's view gets only that player's card (P2).
  - **Screens:** the display shows the cards in standing order, left to right, wrapping onto more rows. A phone shows its own card above the standings. The controller lists every card; the single-device side panel doesn't repeat what the display beside it shows. On a wide screen the cards keep a readable width and sit in the middle. Once the game is over, the display stops showing the last bet results, which would otherwise cover the cards for a few seconds.
- **Pros:**
  - Counters per player are small and fast, and they reset with the game.
  - Awards are pure and table-driven, so each one is tested on its own and the list can change without touching the game.
  - Phones never receive anyone else's bets or stats.
- **Cons:**
  - A stat that isn't tallied can't be worked out later; a new award may need a new counter.
- **Alternatives:**
  - *Keep a full event log and work out stats at the end:* more flexible, but more memory and code for the same cards.
  - *Send the raw stats to every device and build cards in the browser:* phones would receive everyone's bets.
  - *Save stats across games:* needs a database, which is out of scope.

### AD-33 — The server sends browser security headers; the client bundle stays browser-only

- **Status:** Accepted · **Serves:** N-20, N-21, N-10
- **Context:** A housekeeping scan found that the server sent no security headers, so another site could frame the host controls, and nothing limited where the page loads scripts from. It also found the validation library (zod) in the phone bundle: one client file imported a helper from the shared package's main entry, which brings the server's schemas with it.
- **Decision:**
  - **Headers:** a small middleware adds, to every response, a Content Security Policy (`default-src 'self'`; images and media also from `data:` and `blob:` URLs, for the QR code and the screen-wake video; styles from the game itself plus inline styles; no plugins, no frames, no other origins for scripts or connections), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`. No new dependency.
  - **Bundle:** client code imports runtime helpers from `@wits/shared/rules` and `@wits/shared/wagers`, which carry no zod; types may still come from `@wits/shared`. A lint rule refuses a runtime import of `@wits/shared` in the client.
  - **Caching:** built files under `/assets/` have the build's hash in their names, so they are served with a one-year, immutable cache. `index.html` keeps the default, so a new build is picked up on the next load.
  - **Testing:** the browser tests fail on any console error, which includes a blocked script, style or connection, so the whole suite checks the policy.
- **Pros:**
  - Clickjacking and injected scripts are blocked at the browser.
  - The phone download is about a fifth smaller, and a reload fetches only the page.
- **Cons:**
  - A future feature that loads anything from another origin has to change the policy.
  - Inline styles stay allowed, because the game uses them.
- **Alternatives:**
  - *Helmet:* the same headers, plus a dependency to keep patched.
  - *Split the shared package so the client can't reach zod:* stronger, but a bigger change than one lint rule.

### AD-34 — Type-check with TypeScript 7; keep TypeScript 6 only for ESLint

- **Status:** Accepted · **Serves:** T-4, N-4
- **Context:** TypeScript 7 is the native compiler, rewritten in Go: faster, and where new TypeScript work goes. But typescript-eslint 8 parses and lints through TypeScript's JavaScript API, which 7.0 replaces with a new one. It accepts TypeScript below 6.1, and plans to support 7 through a separate `@typescript/native` package from 7.1. Replacing 6 with 7 outright would stop the lint check working.
- **Decision:**
  - **Two versions side by side:** TypeScript 7 is installed under the npm alias `typescript7` and runs the `typecheck` step, so the pre-commit hook and CI judge types with 7. The `typescript` package stays at 6.0, only for typescript-eslint.
  - **Nothing else uses tsc:** Vite, esbuild, tsx, Vitest and Playwright compile TypeScript themselves, so builds, tests and the dev server are unchanged. The tsconfig files were accepted by 7 as they are.
  - **Exit:** once typescript-eslint supports TypeScript 7, remove 6 and the alias, and make `typescript` 7.
- **Pros:**
  - Type errors are judged by the current compiler, and the check is faster.
  - Linting keeps working, with no rule changes.
- **Cons:**
  - Two TypeScript versions are installed, and `npm outdated` keeps listing 7 for `typescript`.
  - An editor using the workspace's TypeScript runs 6, so in rare edge cases it could disagree with the check.
- **Alternatives:**
  - *Replace 6 with 7:* the lint check fails to load.
  - *Drop typescript-eslint:* loses linting of the TypeScript code.
  - *Wait for typescript-eslint:* nothing gained in the meantime.

### AD-35 — `npm run share`: the tunnel first, then a server only the tunnel can reach

- **Status:** Proposed · **Serves:** N-23, N-7, N-9, R-9
- **Context:** A quick tunnel took two terminals and a restart: start the server, start `cloudflared`, copy its random address, and restart with `PUBLIC_URL`. Skipping the restart left the Wi-Fi address in the QR, so players in the room buzzed over a shorter route than remote ones. The owner's Mahjong Rogue does this with one command, `npm run share`.
- **Decision:**
  - **One script:** `scripts/share.mjs` runs `cloudflared` and the server as child processes. If either stops, both stop. It has no dependencies beyond the `cloudflared` program. `npm run share` builds first, so it never serves an old client.
  - **Tunnel first:** the script reads the public address from `cloudflared`'s output, then starts the server with it as `PUBLIC_URL`. The join QR is right from the first lobby (AD-13).
  - **This machine only:** the server listens on `127.0.0.1`. `cloudflared` and the display on the same computer can reach it; phones on the Wi-Fi can't, so they use the tunnel like everyone else. The server then leaves the network adapters out of the **Join address** list (AD-31), since they wouldn't work.
  - **Show the link once it works:** a new tunnel's name takes 2 to 3 seconds to appear in DNS, and a phone that asks sooner remembers "not found" for about 30 seconds. The script asks Cloudflare's own name server until the name exists, for up to 10 seconds, before it starts the server.
  - **Ctrl-C:** the server and the tunnel get it too. The script waits up to 3 seconds for them, so the play history is saved (AD-28), then stops whatever is left.
- **Pros:**
  - One command and one link, with nothing to copy.
  - Nobody can end up on a faster route by accident.
- **Cons:**
  - Players in the room go out to Cloudflare and back, so every buzz is a little slower than over Wi-Fi, and the game needs internet access.
  - The route is the same, but each player's own connection to Cloudflare still differs (N-7).
  - The address changes on every run. A named tunnel keeps one (docs/HOSTING.md).
- **Alternatives:**
  - *Start the server first, as Mahjong Rogue does:* the server would have to learn its public address while running. Mahjong Rogue doesn't need to, because it shows no join address.
  - *Keep listening on the network and rely on the QR:* the server would still offer Wi-Fi addresses in the lobby and in its log, so one player could get the shorter route.
  - *Even out the buzzes by measured delay:* the server would have to trust timing reported by phones, which AD-6 rules out.
