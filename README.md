# Wits and Wagers

A browser-based trivia game in the style of Jeopardy, for game nights in one room or on a call. The host runs the board on a shared screen; players buzz in from their phones.

- What it should do: [SPEC.md](SPEC.md)
- How it works and why: [ARCHITECTURE.md](ARCHITECTURE.md)
- What's done and what's next: [TODO.md](TODO.md)

## Requirements

Node.js 22 or newer, and npm 11.21.3 or newer if you add or update packages (`npm install -g npm@11`). Older npm can drop other platforms' packages from the lockfile; `npm run check:lockfile` catches that (AD-24).

```sh
npm install   # also enables the git hooks (see "Contributing")
```

## Run it

### Development

```sh
npm run dev
```

This starts the game server on port 3000 and the Vite dev server on port 5173, and Vite forwards sockets to the game server. Open `http://localhost:5173` on the computer that will be the display. Phones on the same Wi-Fi join using the address in the join QR (N-9).

### Game night (production build)

```sh
npm run build
npm start
```

One process serves everything on port 3000. On start-up it prints the addresses it can be reached at:

```
Wits and Wagers server on port 3000 (question set: Starter Set)
  Local:   http://localhost:3000
  Network: http://192.168.1.50:3000
```

1. Open the **Local** address on the computer driving the TV and press **Create game**.
2. Players scan the QR on screen, or type the address and the 4-digit code (R-9).
3. To run the board from your phone instead, tap **Host code** on the display. On your phone, choose **Hosting a game? → Use this device as the host controller** and enter that code, then tap **Approve** on the display (R-3, R-13). The display then stops showing controls and answers.

   A game has one host at a time (R-11). While the host's device is connected, the code alone won't let another device take over: the host approves or declines each request on their screen (R-13). The display can ask the controller for its controls back the same way. If the host's device drops out, the code works without approval, so keep it private.

4. When the board is cleared or the host taps **End game**, every phone shows that player's stats card, and the display shows everyone's cards in final-standing order. Each card lists the player's awards, such as Quick Draw McGraw or Personality Hire, and everyone gets at least one. **Awards per player** in setup sets the most one player can get; the default is 3 (G-22 to G-26).

#### Sound on the display

The display plays a cue for right and wrong answers and for bonus questions (G-10). Browsers only let a page start sound once someone has tapped it, so after the display is reloaded or opened again, its sound stays off until the first tap or key press anywhere on that screen. Until then the header shows **Sound off: tap to turn on** (G-21). In single-device mode your next tap on the board does it. If you run the game from a controller, tap the TV screen once.

To skip that tap on a computer kept for the TV, let its browser play sound without one:

- **Firefox:** click the icon left of the address, then under **Permissions** set **Autoplay** to **Allow Audio and Video**. This applies to the game's address only.
- **Chrome or Edge:** start the browser with `--autoplay-policy=no-user-gesture-required`, for example in the shortcut that opens the display. This applies to every site that browser opens, so keep it to the TV machine.

### With Docker (home server, EC2, a stable tunnel address)

```sh
cp .env.example .env            # set PUBLIC_URL, the address in the join QR
docker compose up -d --build
```

**[docs/HOSTING.md](docs/HOSTING.md)** has step-by-step guides for any machine with Docker, an always-on home server, EC2, and a named Cloudflare tunnel that keeps the same address between game nights (N-14, N-15).

### Remote players: `npm run share`

```sh
npm run share
```

One command builds and starts the game, opens a free [Cloudflare quick tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/do-more-with-tunnels/trycloudflare/) (no account needed), and prints a public `https://….trycloudflare.com` link (N-23). Install `cloudflared` once: `winget install Cloudflare.cloudflared` on Windows, or `brew install cloudflared` on macOS.

1. Open `http://localhost:3000` on the computer driving the display and press **Create game**.
2. Everyone joins by scanning the QR or opening the link, whether they're in the room or remote.

While it runs, the link is the only way in: phones can't use your Wi-Fi address, so nobody gets a shorter route to the buzzer. The link is random, changes every run, and stops working when you press Ctrl-C or close the window. For an address that stays the same, use a [named tunnel](docs/HOSTING.md#4-a-stable-address-with-a-named-cloudflare-tunnel).

**Screens stay awake (N-11):** phones, the display and the controller keep their screens on during a game, over the Wi-Fi address or a tunnel. If a phone shows "This screen may go to sleep", that browser blocked both methods; turn off auto-lock on that phone for the game.

**Buzzer fairness (N-7):** buzz order is the order the server *receives* buzzes. Players on your Wi-Fi reach the server faster than players coming through the tunnel. If you have both, use `npm run share`, which sends everyone through the tunnel. That evens out the route, but each player's own connection still makes a difference.

### Writing questions

In the lobby, the host's setup panel has **New set**, plus **Edit** on imported sets and **Copy** on built-in ones (C-13). The editor opens over the whole screen, with **Save set** and **Cancel** always at the top (C-15). Saved sets are checked like imports and kept on the server for future games. If the board is on a shared screen, write questions on a controller device, so nobody sees the answers.

### Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | Port for the app and sockets |
| `HOST` | `0.0.0.0` | Interface to listen on; the default lets phones on the LAN connect |
| `PUBLIC_URL` | — | Address encoded in the join QR (e.g. your tunnel hostname) |
| `CONTENT_DIR` | `content` | Built-in question sets (read-only) |
| `DATA_DIR` | `data` | Where imported question sets are saved (`data/question-sets/`), and the play history that replays use to avoid repeats (`data/played.json`; G-20) |
| `CLIENT_DIST` | `packages/client/dist` | Built client to serve |

If the QR shows the wrong network address (VPN, Docker or several network adapters), pick another under **Join address** in the lobby. Each address is labeled with its network adapter, and every screen in the lobby follows the pick (R-14). The list only appears when there is more than one address. To fix the address for every game instead, set `PUBLIC_URL`; it then comes first in the list.

## Troubleshooting

- **`Cannot find native binding` (rolldown) or `@esbuild/win32-x64 could not be found`:** npm dropped the platform-specific packages from the lockfile. This was a bug in npm before 11.21.3, and `npm run check:lockfile` now catches it before commit. Restore the committed lockfile (`git checkout package-lock.json`), delete `node_modules`, and run `npm ci`. Upgrade npm before adding packages again.
- **Avoid `npm audit fix --force`.** It may "fix" advisories by downgrading packages (for example `socket.io-client` to 4.2.0), and it can trigger the npm bug above. Known advisories are handled with `overrides` in `package.json`, and `npm run check:overrides` reports when one stops working or can be removed. See AD-2 in ARCHITECTURE.md.

## Contributing

Every change maps to a requirement in [SPEC.md](SPEC.md) (T-1–T-4):

- `npm run check` runs the spec trace, typecheck, lint, format check and tests. The **pre-commit** hook runs it.
- The **commit-msg** hook requires a `Spec:` line naming the requirements the commit serves:

  ```
  Show the join QR on the board

  Spec: R-9, R-10
  ```

  A change with no product effect uses `Spec: none (reason)`.
- **CI** (GitHub Actions) re-runs all of this on Ubuntu and Windows for every push and pull request to `main`, and checks the `Spec:` line on every new commit (T-5).
- `npm run test:e2e` builds the app and runs the browser tests (`e2e/`, Playwright) against a real server: a display plus several phones playing whole games. It takes about 20 s because the game's timers are real. The first time, run `npx playwright install chromium`, or use a browser you already have with `PW_CHANNEL=msedge npm run test:e2e`. The browser tests run in CI rather than in the pre-commit hook.
- `npm run check:spec` alone checks that every cited ID exists, every decision and task cites requirements, and every requirement is covered by a TODO task.

## Credits

- The two silent video clips that keep phones awake come from [NoSleep.js](https://github.com/richtr/NoSleep.js) by Rich Tibbett (MIT license).
