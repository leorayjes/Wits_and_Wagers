# Wits and Wagers — Product Spec

## 1. Purpose and how to use this spec

Wits and Wagers is a browser-based trivia game in the style of Jeopardy. It is played by a group in one room or on a call such as Discord. A host runs the board on a shared screen and players buzz in from their phones. In a later phase, players also bet privately on whether the person answering is right.

This spec is the record of intent. Every requirement has an ID (for example `G-5`).

- [TODO.md](TODO.md) tasks cite the requirement IDs they deliver.
- [ARCHITECTURE.md](ARCHITECTURE.md) decisions cite the requirement IDs they serve.
- If a change maps to no ID, update this spec first (in the same PR) or don't make the change.

**Source** says where each requirement came from:

- **Brief**: stated by the product owner.
- **Proposed**: added during planning to fill a gap. It can change, and items marked Proposed are the first place to look when something feels wrong.

**Phase** says when it ships (see §7).

### Traceability requirements

These keep the mapping from intent to change honest. They are checked by machine, so the requirement tables must keep their format: one row per requirement, the ID in the first column and the phase number in the last.

| ID | Requirement | Source | Phase |
| --- | --- | --- | --- |
| T-1 | Every requirement ID cited in the docs or the source code exists in this spec, and every requirement is covered by at least one TODO.md task. | Brief | 1 |
| T-2 | Every TODO.md task after Phase 0 cites the requirements it delivers, and every ARCHITECTURE.md decision cites the requirements it serves. | Brief | 1 |
| T-3 | Every commit message names the requirements it serves in a `Spec:` line (for example `Spec: G-4, R-9`). A change with no product effect says `Spec: none (reason)`. | Proposed | 1 |
| T-4 | The spec checks above, plus typecheck, lint, formatting and tests, run automatically before every commit. | Brief | 1 |
| T-5 | CI re-runs the same checks, plus the `Spec:` line check on every new commit and the browser test suite, for every push and pull request to `main`. A change that fails them does not merge. | Brief, Proposed (browser tests in CI) | 1 |
| T-6 | Tests are deterministic. A test that fails intermittently is investigated and fixed at the cause, not retried until it passes. | Proposed | 4 |

---

## 2. Roles and devices

All roles use the same web app. The role depends on the code the person joins with.

| Role | Joins with | Sees | Does |
| --- | --- | --- | --- |
| **Player** | 4-digit lobby code + display name | Own score, buzzer state, own wager form | Buzzes in; places private wagers |
| **Host display** | Creates the game | Board, current question, buzz order, scoreboard, results. **Never the answer.** | Shown on a TV or screen-shared to a call |
| **Host controller** | Secret host code | Everything the display shows, plus the answer and the judging controls | Picks and shows questions, marks Right/Wrong, passes the question to the next player to steal |

| ID | Requirement | Source | Phase |
| --- | --- | --- | --- |
| R-1 | One web app serves every role. The role depends on the code used to join. | Brief | 1 |
| R-2 | Players join a lobby with a 4-digit code. | Brief | 1 |
| R-3 | The host can join from a second device with a separate host code. That device is the controller: it shows the answer and has Right/Wrong buttons. | Brief | 1 |
| R-4 | The host code is distinct from the lobby code and not practical to guess, so a player cannot take host controls. | Proposed | 1 |
| R-5 | The host can also run the whole game on one device. In that mode the answer stays hidden until the host taps to reveal it, so a screen-shared view does not leak it. | Proposed | 1 |
| R-6 | Answers are never sent to player devices or to a display-only device. | Proposed | 1 |
| R-7 | The host is a facilitator (the MC), not a player. The host has no score or buzzer, places no wagers, and does not count toward the player limit. | Brief | 1 |
| R-8 | The host sets the maximum number of players when creating a lobby (default 5). A join beyond the limit is refused with a clear message. A disconnected player keeps their place. | Brief (limit, default 5), Proposed (refusal, keeping a disconnected player's place) | 1 |
| R-9 | The display shows a QR code next to the join address and lobby code. Scanning it opens the join page with the lobby code already filled in, so the player only types a name. Typing the address by hand still works. | Brief | 1 |
| R-10 | The QR code is large on the lobby screen. While seats are free, a small one stays in a corner of the board so latecomers can join. | Proposed | 1 |
| R-11 | One game has one host: exactly one device holds the host controls at a time, either the single-device display or the controller. While that device is connected, another device takes the controls only if the holder hands them over by approving it (R-13); this is how a controller joins a single-device game (R-3). When the holder leaves or disconnects, the host code can claim the spot again with no approval, and the holder can always rejoin with its own session unless someone has claimed the spot since. A device that hands over becomes display-only (if it was the display) or is signed out (if it was a controller). | Brief (one host; claim only when the holder leaves), Proposed (hand-over) | 4 |
| R-12 | A game that has been idle for 30 minutes with no host device connected ends, and its code is freed. | Brief | 4 |
| R-13 | While the device holding the host controls is connected, a host-code join, or a display-only screen asking for its controls back, is a request. The holder sees who is asking (a new device or the display) and approves or declines; there is no window in which the code alone is enough. The asking device shows that it is waiting and can cancel. A game has at most one open request; a second device is told to try again. If the holder leaves, disconnects or gives up its controls while a request is open, the request is granted, so a game never waits on a host that has gone (R-11). | Brief (approve each hand-over; not when the host drops), Proposed (one request at a time, waiting screen, granted on drop) | 6 |
| R-14 | When phones could reach the server at more than one address (several network adapters such as a VPN or Docker, a tunnel set in `PUBLIC_URL`, or the address the screen was opened at), the host picks the one in the join QR from a list in the lobby controls. Each address is labeled with where it comes from. The best guess (R-9) is used until the host picks another; the pick holds for that lobby, and every screen in it shows the same address. Only listed addresses can be picked. With a single address there is nothing to pick. | Brief (a picker on the host screen), Proposed (labels, one pick per lobby) | 6 |

---

## 3. Core gameplay loop

The host selects a question from the board, previews it on the controller, then shows it. The moment it appears, buzzers go live; players race to buzz in, and the server decides the order. The host then judges each answer in buzz order until someone is right or nobody is left to steal.

```mermaid
flowchart LR
    pick[Host selects a question<br/>controller previews it] --> show[Host shows it<br/>buzzers go live]
    show --> order[Server orders buzzes]
    order -. Phase 3 .-> wager[Private wagers]
    order --> answer[Next player in order answers]
    wager -.-> answer
    answer --> right{Right?}
    right -- yes --> award[Award the value]
    right -- no --> next{Anyone left to steal?}
    next -- yes --> answer
    next -- no --> close[Close question, no points]
    award --> board[Back to board]
    close --> board
    board --> pick
```

Until Phase 3, the dashed wager step is skipped and the buzz winner answers straight away.

| ID | Requirement | Source | Phase |
| --- | --- | --- | --- |
| G-1 | The host creates a lobby. The display shows the lobby code and the players who have joined. | Brief | 1 |
| G-2 | The board is a Jeopardy-style grid: one column per category, one row per point value. Used questions are visibly spent. | Brief | 1 |
| G-3 | The host selects a question. The controller previews the question and its answer; the display does not show it yet. | Brief (select), Proposed (preview before showing) | 1 |
| G-4 | The host presses **Show question**. The display shows it large and buzzers go live at that same moment. Any buzz before then is ignored, without penalty. Every buzz after then is fair. | Brief | 1 |
| G-5 | The server orders buzzes by the time it receives them. The display shows that order. | Brief | 1 |
| G-6 | The first player in buzz order answers aloud. The host marks Right or Wrong. | Brief | 1 |
| G-7 | Right: the player gains the question's value and the question closes. | Brief | 1 |
| G-8 | Wrong: the player gains nothing (no deduction). | Brief | 1 |
| G-9 | With steals on (G-14), only the first two buzzes count. #1 answers. If #1 is wrong, #2 gets the one and only steal attempt, and the controller shows who that is. If #2 is wrong too, or nobody buzzed second, the question ends with no points. | Brief (one steal, first two buzzes), Proposed (controller shows the stealer) | 1 |
| G-10 | Right and Wrong each trigger a sound and an on-screen effect. | Brief | 1 |
| G-11 | The display keeps a running scoreboard. | Brief | 1 |
| G-12 | Withdrawn on 2026-12-04: the host can't change scores by hand. Scores change only through answers and bets. | Proposed (correction by hand), Brief (withdrawn) | 1 |
| G-13 | The game ends when the board is cleared or the host ends it. The display then shows final standings. | Proposed | 1 |
| G-14 | In setup the host turns steals on or off (default on). With steals off, only the first buzz counts and a wrong answer ends the question with no points. | Brief | 3 |
| G-15 | Once anyone has buzzed, a question can only end by being judged Right or Wrong; the host can't close it. If nobody buzzes within the close delay (G-17) after the question is shown, the host gets a Close button (no points) so the game can go on. Players can still buzz until the host uses it. | Brief | 3 |
| G-16 | With steals on and wagering on, the buzz order is settled before betting. After the first buzz the queue for #2 is open; it closes at the second buzz, or when the queue window (G-17) runs out with nobody buzzing second. Betting opens when the queue closes, and no buzzes count after that. Screens describe this as the queue being open or closed, not as a steal, because #2 only answers if #1 is wrong. | Brief | 3 |
| G-17 | In setup the host sets the queue window (default 5 s, from 2 to 15 s) and the close delay (default 15 s, from 5 to 60 s). | Brief (settings, defaults), Proposed (ranges) | 4 |
| G-18 | The host can start again with the same players and settings: **Play again** on the final standings, and **Restart** during a game after a confirmation. Scores reset and the game goes back to the lobby. | Brief | 4 |
| G-19 | A replay picks different questions. Questions already played are avoided while unplayed ones remain (G-20). Where a column has run out, it reuses earlier questions, and the setup screen says so. | Brief (different questions), Proposed (reuse when out) | 4 |
| G-20 | The server remembers when each question was last shown, across lobbies and server restarts, so a new lobby avoids questions played in earlier ones too. Where a point value in a column has no unplayed question left, the board reuses the one shown longest ago. Deleting a set forgets its questions. | Brief (fairer reuse; keep the history after the lobby ends) | 6 |
| G-21 | A reloaded display gets its sound back without a separate step. It starts sound by itself where the browser allows it; otherwise the first tap or key press anywhere on the display turns sound back on. Until then the display shows that sound is off. The README says how to let a browser play the display's sound without a tap. | Brief (sound after a reload) | 6 |
| G-27 | In setup the host sets the **starting bank**: the points every player starts with (default 500, from 0 to 10,000). In the lobby every player holds it, and changing it updates them. **Play again** and **Restart** reset scores to it (G-18), and a player who joins after the start gets it too. A player who rejoins keeps their score (N-5). With a bank, players can bet from the first question (W-5). | Brief (setting, default 500), Proposed (range, lobby, late joiners, rejoins) | 7 |

### End-of-game awards

When a game ends, every player gets a card with their stats and the awards they won, so everyone leaves with something to laugh about.

| ID | Requirement | Source | Phase |
| --- | --- | --- | --- |
| G-22 | When a game ends (G-13), every player gets a stats card: final score and place, answers right and wrong, quickest buzz (seconds from the question appearing to their buzz) and best category (the category where their answers earned the most points). With steals on (G-14), the card adds steals made and their **nemesis**: the player who stole most often after they missed. With wagering on (W-9), it adds points staked, bets won and lost, points won and lost on bets, their **doubter** (who bet Wrong on their answers most often) and their **faithful** (who bet Right on their answers most often). A tie names everyone tied, and a stat with nothing behind it shows a dash. | Brief (the stats), Proposed (steal and betting stats only with those settings, ties, dashes) | 7 |
| G-23 | Each player's phone shows their own card. The display shows every player's card in final-standing order from left to right, each with that player's awards. The host's controls show them too. A phone receives only its own player's card. On a wide screen the cards sit in the middle rather than packed to the left, and once the game is over the display no longer shows the last question's bet results over them. | Brief (own card on phones, every card on the display in rank order, centered, nothing over the cards), Proposed (host controls, one card per phone) | 7 |
| G-24 | Awards are on in every game. Each award in the table below goes to the player with the best figure for it, and tied players share it. Nobody gets an award when nobody qualifies: the figure is zero or below the award's minimum, or the award needs steals and steals are off. On a card, each award shows its name and what it was for, with the figure (for example "Most first buzzes: 7"). | Brief (awards, shared ties, steal awards only with steals on), Proposed (qualifying figures, descriptions) | 7 |
| G-25 | In setup the host sets the most awards one player can get (default 3, from 1 to 5), or **No limit**. Awards are handed out in the table's order. A player at the cap gets no more, but tied players below the cap still get the award. An award never passes down to a runner-up. | Brief (lobby setting, 3 per player, an option for no limit), Proposed (range, order, no passing down) | 7 |
| G-26 | Everyone gets at least one award. After the table, a player with none gets **[Category] Guru** for their own best category or, if their answers earned no points, **Just Happy to Be Here**. These count toward nobody's cap. | Brief (an award for everyone), Proposed (the fallback) | 7 |

The awards, in the order they are handed out (G-25):

| Award | Goes to |
| --- | --- |
| Champion | Highest final score |
| Personality Hire | Lowest final score, unless everyone is tied |
| Quick Draw McGraw | Most first buzzes |
| Know-It-All | Most right answers |
| 5 Head | Best share of answers right, with at least 3 answered |
| Fastest Finger | The quickest single buzz after a question appeared |
| The Vulture | Most steals; steals on only |
| Lucky Charm | Best share of bets won, with at least 2 bets (passes don't count) |
| The Bookie | Most points won on bets |
| High Roller | Most points staked in total |
| Ol' Reliable | The answerer with the most Right bets from other players |
| [Category] Guru | Most points from answers in one category, named for it (for example "Geography Guru") |
| Comeback Kid | Biggest climb from their lowest place during the game to their final place |
| Peaked Too Early | Alone in first place at some point, but not first at the end |
| Trigger Happy | Most first buzzes answered wrong |
| Always the Bridesmaid | Most times buzzing second; steals on only |
| Generous Donor | Most points lost on bets |
| Safe Bet | Most passes (bets of 0) |
| I'm a Believer | Most bets on Right |
| Oh ye of Little Faith | Most bets on Wrong |
| Fashionably Late | Joined after the game started |
| Just Happy to Be Here | Answered nothing and bet nothing |

---

## 4. Wagering

After a player wins the buzz and before they answer, every other player can privately bet some of their points that the answer will be right or wrong.

| ID | Requirement | Source | Phase |
| --- | --- | --- | --- |
| W-1 | Wagering opens once the buzz order is settled, before #1 answers: at the first buzz with steals off, or as G-16 describes with steals on. There is one betting round per question, on #1's answer only; a steal never gets a new round. | Brief | 3 |
| W-2 | Every player except #1 may bet **Right** or **Wrong**, including #2, the possible stealer (whose winnings are capped by W-10). | Brief | 3 |
| W-3 | A stake is a whole number from 0 up to half the question's current value: on a bonus question, half the bonus value (400 × 2 = 800 → cap 400). A stake of 0 is a pass, the same as the Pass button. | Brief | 3 |
| W-4 | A stake is also capped at the bettor's current points, so wagers never push a score below zero. | Proposed (follows from W-5) | 3 |
| W-5 | A player with 0 points passes automatically (stake 0). | Brief | 3 |
| W-6 | A bet is private while wagering is open. No other player's device, the display, or the host controller shows it. Screens show only how many bets are in. | Brief (other players), Proposed (host screens) | 3 |
| W-7 | The answer starts once everyone has bet or passed. The host can close wagering early. Anyone who hasn't bet by then bets nothing (stake 0). | Brief, Proposed (early close) | 3 |
| W-8 | Settlement: a correct call gains the stake and an incorrect call loses it. The answering player is scored as in G-7 and G-8. Bets settle when the first answer is judged. | Brief | 3 |
| W-9 | The host turns wagering on or off for each game in setup (default off). When it's on, every question has a betting round. | Brief | 3 |
| W-10 | Across one question, a player can't gain more than the question's value from bets and a steal combined. Someone who already won their bet and then steals correctly is paid only the difference. Example on a 500 question: +250 bet, then +250 for the steal. A losing bet doesn't reduce the steal: −250, then +500. | Brief | 3 |
| W-11 | Bets are revealed only after the first answer is judged. The display then lists each bettor's call, stake and result, and each phone shows its own result. | Brief | 3 |
| W-12 | Betting closes on its own after a timer, set in setup (default 20 s, 10 to 60 s). Anyone who hasn't bet by then passes. | Proposed | 3 |
| W-13 | A bet is final once placed: money on the table, it can't be changed or withdrawn. Players who are disconnected when betting opens bet nothing. | Brief (final), Proposed (disconnected) | 3 |

**Why the cap is half the value:** answering has to stay worth more than betting. Nobody should be able to win by answering a single question and then winning bets, and winning a bet should never be worth as much as answering a question.

### Worked example

John buzzes in first on a 500-point question. I bet the maximum, 250 points, that John is **Wrong**.

| Outcome | John | Me |
| --- | --- | --- |
| John is right | +500 | −250 |
| John is wrong | 0 | +250 |

A player with 0 points at that moment passes automatically and their score does not change either way.

---

## 5. Question content

| ID | Requirement | Source | Phase |
| --- | --- | --- | --- |
| C-1 | Each question belongs to a category. | Brief | 1 |
| C-2 | Each question has a prompt, an answer and a point value. | Proposed | 1 |
| C-3 | The app ships with a built-in starter question set, so a game can run with no setup. | Proposed | 1 |
| C-4 | The host can import and export question sets as JSON files. Imported sets are saved on the server and offered in every later game. | Brief | 2 |
| C-5 | Before a game, the host chooses which categories to include and which to exclude, from any mix of sets, up to 8 board columns. One button deselects them all. | Brief | 2 |
| C-6 | Some questions, picked at random, are worth more than their face value. In setup the host sets how many (default 1) and the multiplier (default 2×). | Brief | 2 |
| C-7 | Which questions are bonus questions stays hidden from everyone, the host included, until the question is picked. | Proposed | 2 |
| C-8 | A category can hold sub-categories, each a focused set of questions much like a question set of its own (for example, Anime → Villains). A sub-category the host picks becomes its own board column, titled with its name and with the parent category shown small above it. | Brief | 2 |
| C-9 | Picking a whole category gives one column drawing on all its questions, sub-categories included. A category and one of its own sub-categories can't both be columns. | Proposed | 2 |
| C-10 | Each column has one question per point value. Where a column has several questions at a value, one is picked at random when the game starts. | Proposed | 2 |
| C-11 | Only host devices can export a set, because sets contain answers (R-6). Imports are limited to 1 MB per file, and the host can delete imported sets; built-in sets can't be deleted. | Proposed | 2 |
| C-12 | Only the device holding a game's host controls (R-11) can import, export or delete question sets, or use the editor. Display-only screens and players can't. | Brief | 4 |
| C-13 | The host can write question sets in the app: create a set and edit its categories, sub-categories, questions, answers and values. Imported sets can be edited the same way. Built-in sets stay read-only, but can be copied into a new editable set. Saved sets are checked like imports (C-4, C-11). | Brief (editor; copy built-ins) | 5 |
| C-14 | While a host has an imported set open in the editor, the set is locked to that device: hosts on other devices (in any game on the server) can't open it in the editor or delete it, and their setup shows that it is being edited. The lock ends when that device saves, closes the editor, disconnects or loses the host controls. A save over an imported set is also refused if the set changed since the editor opened it, so no edit is ever silently overwritten; the editor keeps the draft and says why. | Brief (lock a set while it is edited), Proposed (lock ends on disconnect; change check on save) | 6 |
| C-15 | The question editor fills the whole screen while it is open, on a controller and on a single-device screen, so a long set uses the screen's width instead of a narrow column. Save and Cancel, and the reason a save was refused, stay in view while scrolling. On wide screens categories sit side by side, with an outline to jump between them and to the ones with errors. A request for the host controls still shows on top of it (R-13). | Brief (full-screen editor) | 6 |

---

## 6. Non-functional requirements

| ID | Requirement | Source | Phase |
| --- | --- | --- | --- |
| N-1 | Mobile-first: the player screen is mainly one large buzzer, usable one-handed on a phone held upright. | Brief | 1 |
| N-2 | Runs in a current mobile or desktop browser. Nothing to install. | Brief | 1 |
| N-3 | Works in person (display on a TV) and online (display screen-shared to a call). | Brief | 1 |
| N-4 | The server enforces privacy: each device receives only what its role may see (R-6, W-6). | Proposed | 1 |
| N-5 | A player who reloads or briefly loses signal rejoins with the same name and score. | Proposed | 1 |
| N-6 | A buzz press is confirmed on the player's own phone right away (visual, plus vibration where supported). | Proposed | 1 |
| N-7 | Known limitation: buzz order is decided by when the server receives each buzz. Remote players on slow connections are at a disadvantage, and so is anyone reaching the server through a tunnel while others are on the same Wi-Fi. The host handles this by telling everyone which address to use, or by not mixing locations. The app does not enforce it, except when started for sharing (N-23). | Brief | 1 |
| N-8 | The initial look copies a Jeopardy board: blue grid, gold values. Original styling can replace it later. | Brief | 1 |
| N-9 | Self-hostable: the whole game runs as one process on one machine. It is reachable from phones on the same network, and from the internet through a tunnel (e.g. Cloudflare Tunnel) for a portable game night. | Brief | 1 |
| N-10 | Light enough to run on a small cloud VM (e.g. EC2) or a home machine once ready for regular use. | Brief | 1 |
| N-11 | Phones keep their screens awake while their player is in a game, from the lobby to final standings, so nobody misses a buzz or a bet because their phone locked. This must work over the plain-HTTP Wi-Fi address as well as over HTTPS (a tunnel). | Brief | 4 |
| N-12 | The display and controller also keep their screens awake during a game. | Proposed | 4 |
| N-13 | Where a browser allows no way to keep the screen awake, the game still works, and the phone shows a one-line hint to turn off auto-lock. | Proposed | 4 |
| N-14 | The game ships as a container image that runs with one command. Imported and edited question sets live on a mounted volume, so they survive restarts and upgrades. The container runs as a non-root user and reports its health. | Brief (container), Proposed (details) | 4 |
| N-15 | Written run steps cover: a Docker run on any machine, an always-on home server, an EC2 instance, and a named Cloudflare tunnel that keeps the same join address between game nights. | Brief | 4 |
| N-16 | CI builds the image and smoke-tests it, including that imported sets survive a container restart. | Proposed | 4 |
| N-17 | Dependencies have no known high-severity advisories. A temporary override that patches one is checked automatically: the check fails if the override stops applying, and again once upstream ships the fix, so the override is removed promptly. | Proposed | 4 |
| N-18 | A clean install (`npm ci`) on every supported OS gets every native package it needs. A check fails if the lockfile loses any platform's packages. | Proposed | 4 |
| N-19 | Countdowns (betting, W-12; the queue for #2, G-16) agree across screens and with the server's timer: each screen corrects for its own clock and for network delay, so a countdown reaches zero when the server closes the window, not one network trip later, and doesn't jump back when a view is resent. | Brief (fix countdown drift) | 6 |
| N-20 | Every page and file the server sends tells the browser to run only the game's own scripts and connect only to the game's own server, not to let other sites show the game inside a frame, and not to guess a file's type. The game still works with these rules on, with no browser warnings. | Proposed | 8 |
| N-21 | Phones download only browser code: server-only libraries, such as the question-set validator, stay out of the client bundle, and a check keeps them out. Files whose names change with every build are cached by the browser, so a reload doesn't fetch them again. | Proposed | 8 |
| N-22 | When the server can't save, import or delete a question set, the host sees a plain message saying what failed and what to try, never the server's own error text (which can name files and folders). The details go to the server's log. Losing the connection mid-request also gets a plain message. | Brief (plain messages), Proposed (server log, connection) | 8 |
| N-23 | One command (`npm run share`) starts a game night for players anywhere: it builds and starts the game, opens a free Cloudflare quick tunnel, and shows the public link. The join QR uses that link, and phones can't reach the game any other way while it runs, so everyone's buzz takes the same route, in the room or not (N-7). Each player's own connection still counts. | Brief | 6 |

---

## 7. Phasing, out of scope, open questions

| Phase | Delivers | Requirements |
| --- | --- | --- |
| 1 — Core game | Lobby and roles, board, buzzing, judging, steals, scores, sounds, starter set, local hosting, traceability checks | R-*, G-*, C-1–C-3, N-*, T-* |
| 2 — Content tools | Import/export, category include/exclude, random bonus questions, sub-categories | C-4–C-11 |
| 3 — Wagering | Private side bets on the answering player; steals on/off | W-*, G-14 |
| 4 — Game-night polish | Screens stay awake during a game; timing settings; one host per game; library locked to that host; restart and replay with new questions; container image and hosting guide; reliability | N-11–N-13, G-17, R-11, R-12, C-12, G-18, G-19, N-14–N-18, T-6 |
| 5 — Authoring | In-app question editor | C-13 |
| 6 — Host experience | Hand-overs need the holder's approval; sets being edited are locked; a full-screen editor; fairer question reuse; countdowns in step with the server; sound after a reload; a join-address picker; one command to share a game | R-13, C-14, C-15, G-20, N-19, G-21, R-14, N-23 |
| 7 — End-of-game awards | Stats cards on every phone and the display; awards, with a per-player cap and one for everyone; a starting bank | G-22–G-27 |
| 8 — Housekeeping | Browser security headers; a lighter, cached phone download; plain error messages | N-20, N-21, N-22 |

**Out of scope for now:** user accounts and logins, saved game history, built-in voice or video chat, automatic answer checking, importing question sets from CSV, and keeping games running across a server restart (that needs a database).

### Open questions

Decide each of these before building the requirements it affects, and record the answer in this spec.

None open right now.


### Resolved

| Date | Question | Decision | Spec IDs |
| --- | --- | --- | --- |
| 2026-12-26 | How does everyone get an equal chance at the buzzer when some players are remote? | `npm run share`, as in the owner's Mahjong Rogue: one command, one public link. While it runs, the tunnel is the only way in, so nobody at home gets the shorter Wi-Fi route. | N-23, N-7 |
| 2026-12-04 | What did the housekeeping scan find? | No dependency advisories. Missing browser security headers and a client bundle carrying the server's validator are fixed (N-20, N-21), and so is raw error text shown to hosts (N-22). An unlimited number of games, and socket connections from any site, are accepted for now: idle games are swept, and there are no cookies or logins for another site to use. | N-20, N-21, N-22, N-10 |
| 2026-12-04 | Do players start with points? | Yes: a starting bank set in the lobby, 500 by default, so betting can start on the first question. Play again resets to it, and late joiners get it. | G-27 |
| 2026-12-04 | Should the host be able to correct scores by hand? | No: there's no use case for it. The score controls go, and so does the Teacher's Pet award that counted them. | G-12, G-24 |
| 2026-12-04 | How should the cards look on a wide display, and can the award cap be turned off? | The cards are centered, and the last bet results no longer cover them at the end. Awards per player has a **No limit** option. | G-23, G-25 |
| 2026-12-04 | What does the end of a game show besides the final standings? | A stats card for every player, on their phone and on the display in standing order, with fun awards. Ties share an award, the host caps awards per player (default 3), steal awards need steals on, and everyone gets at least one. | G-22, G-23, G-24, G-25, G-26 |
| 2026-12-04 | Should question sets import from CSV, and should games survive a server restart? | No to both: CSV import is dropped, and keeping games across a restart needs a database, which is out of scope. | C-4 |
| 2026-12-04 | How does a host fix a join QR that shows an address phones can't reach, without restarting with `PUBLIC_URL`? | A list of the addresses the server has, labeled by adapter, in the lobby controls. The host's pick holds for that lobby. | R-14 |
| 2026-12-04 | How does a reloaded display get its sound back, given that browsers block audio until a tap? | It tries to start sound at once, which works where the browser allows autoplay; otherwise any tap or key on the display turns it on, not only the button. The README covers allowing autoplay for the game's address. | G-21 |
| 2026-12-04 | How should countdowns stay in step with the server? | Views carry the server's deadline; each screen estimates the server's clock with a short ping, and counts down to that deadline. | N-19 |
| 2026-12-04 | Whose play history decides which questions a replay avoids? | The server's, kept on disk with the question sets, so it outlives lobbies and restarts. When a value runs out, reuse the question shown longest ago. | G-20 |
| 2026-12-03 | Where should the question editor live? | Over the whole screen while it is open, instead of in the setup panel, with Save and Cancel always in view. | C-15 |
| 2026-12-03 | How should two hosts editing the same imported set be handled? | Lock the set to the device editing it; others can't open or delete it until it is saved or closed. A save also checks that the set hasn't changed, covering a lock lost to a disconnect. | C-14 |
| 2026-12-03 | Should the holder approve each hand-over, instead of a two-minute window? | Yes, while the holder is connected. A holder that has dropped can still be replaced with the code alone, so a game can't get stuck. | R-11, R-13 |
| 2026-12-03 | What does "only one host at a time" mean? | One game = one host: one device holds the controls; others can't claim the spot unless that device leaves. Library changes are limited to that device. | R-11, C-12 |
| 2026-12-03 | When does an abandoned game end? | After 30 minutes idle with no host device connected. | R-12 |
| 2026-12-03 | Restart, replay and the editor | Play again after game over and Restart mid-game (with a confirm), with new questions; the editor covers new and imported sets, and built-ins can be copied. | G-18, G-19, C-13 |
| 2026-12-03 | Should the queue window and close delay be fixed? | No: both become lobby settings, keeping 5 s and 15 s as the defaults. | G-15, G-16, G-17 |
| 2026-12-03 | Wording, passing, and closing unbuzzed questions | Screens say "queue open/closed" rather than "steal". A 0 bet is a pass. Close appears only after 15 s with no buzz. | G-15, G-16, W-3 |
| 2026-12-03 | How do steals and betting interact? | Steals on: only #1 and #2 count; one steal; betting waits for #2 (or 5 s). Steals off: only #1 counts; betting opens at the first buzz. #2 may bet, capped by W-10. | G-9, G-14, G-16, W-1, W-2 |
| 2026-12-03 | Can bets change? Can a question be closed unjudged? | Bets are final once placed. Once anyone buzzes, the question must be judged; it can only be closed with no buzz. | W-13, G-15 |
| 2026-12-03 | Does "as the game advances" mean a later build phase? | Yes. Wagering is a game setting; when on, every question has a betting round. | W-9 |
| 2026-12-03 | New bets for each stealer? | No. One betting round, on the first answer. Steals become a setup option (default on). | W-1, G-14 |
| 2026-12-03 | Is a steal worth the full value? | Yes, but a player's total gain on one question (bets plus steal) can't exceed its value. | G-9, W-10 |
| 2026-12-03 | Who sees the bets after settlement? | The display lists everyone's results; phones show their own. | W-11 |
| 2026-12-03 | Does a bonus raise the wager cap? | Yes: half the bonus value. | W-3 |
| 2026-12-03 | How long do players have to bet? | Proposed: a 20 s timer by default, set in setup. | W-12 |
| 2026-12-03 | How much more are bonus questions worth, and how many per board? | Set by the host before each game; default 2× on 1 question. | C-6 |
| 2026-12-03 | Are imported sets kept? What format? | JSON files, saved on the server for future games. | C-4 |
| 2026-12-03 | How do sub-categories appear on the board? | Each picked sub-category is its own column, with the parent shown small above. | C-8 |
| 2026-12-03 | Can one game mix sets? | Yes: any categories from any sets, up to 8 columns. | C-5 |
| 2026-12-03 | When do buzzers go live, and what happens to an early buzz? | Live the moment the host shows the question. A buzz before then is ignored, with no lockout. | G-4 |
| 2026-12-03 | How many players per lobby? | Set by the host, default 5. The host is a facilitator, not a player. | R-7, R-8 |
| 2026-12-03 | Sub-categories? | Deferred to Phase 2. They work like a question set inside a category (Anime → Villains). | C-1, C-8 |
| 2026-12-03 | Who deals with buzz latency between LAN and tunnel players? | The host, by telling players which address to use or by not mixing locations. The app only documents it. | N-7 |
| 2026-12-03 | Where does it run? | Locally first, through a tunnel for game nights, later on EC2 or a home machine. | N-9, N-10 |
