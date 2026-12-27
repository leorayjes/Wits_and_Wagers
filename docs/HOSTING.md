# Hosting Wits and Wagers

How to run the game for a game night, from a laptop to an always-on server (SPEC N-14, N-15; ARCHITECTURE AD-23). Every option runs the same container image.

| Where | Players join over | Best for |
| --- | --- | --- |
| [Any machine with Docker](#1-any-machine-with-docker) | Your Wi-Fi | Trying it out, one-off game nights |
| [Always-on home server](#2-always-on-home-server) | Your Wi-Fi, or the internet with a tunnel | Regular game nights at home |
| [EC2](#3-ec2) | The internet, through a tunnel | Remote players, no home server |
| [Named Cloudflare tunnel](#4-a-stable-address-with-a-named-cloudflare-tunnel) | The internet, at an address that never changes | Discord nights, any of the above |

Without Docker, `npm run build && npm start` still works, and `npm run share` puts a one-off game night on a public link with one command (N-23). See the README.

## Before you start: the join address

The join QR on the display must point at an address phones can open. Inside a container the server can't see your machine's network address, so set **`PUBLIC_URL`**:

- **Same Wi-Fi:** `http://<this machine's LAN IP>:3000`, for example `http://192.168.1.50:3000`.
  - Find the IP with `ipconfig` (Windows) or `ip addr` (Linux), and reserve it in your router so it doesn't change.
- **Through a tunnel:** the tunnel's `https://` address.

Without `PUBLIC_URL`, opening the display at the LAN address (not `localhost`) also gives the right QR, and the lobby's **Join address** list offers that address. The server prints a warning at start-up as a reminder.

Outside a container, the lobby's **Join address** list also shows each of the machine's network adapters, so the host can pick the right one without setting anything (R-14).

**Mixing locations:** buzz order is decided by when the server *receives* each buzz. If some players use your Wi-Fi and others a tunnel, tell everyone to join through the same address (N-7). `npm run share` does this for you: while it runs, the tunnel is the only way in (N-23).

## 1. Any machine with Docker

Install Docker ([Docker Desktop](https://docs.docker.com/get-docker/) on Windows or Mac, Docker Engine on Linux), then from this repository:

```sh
cp .env.example .env               # then set PUBLIC_URL in .env
docker compose up -d --build
```

Open `http://localhost:3000` on the computer driving the TV and press **Create game**. Players scan the QR.

- **Stop:** `docker compose down`. Imported sets and the play history stay in the `wits-data` volume.
- **Update** to a newer version: `git pull && docker compose up -d --build`.
- **Logs:** `docker compose logs -f wits`.

Plain `docker` works too:

```sh
docker build -t wits-and-wagers .
docker run -d --name wits -p 3000:3000 -v wits-data:/data \
  -e PUBLIC_URL=http://192.168.1.50:3000 --restart unless-stopped wits-and-wagers
```

## 2. Always-on home server

Any small always-on machine works: an old laptop, a mini PC, a NAS that runs containers, or a Raspberry Pi 4 or 5 (64-bit OS).

1. Install Docker Engine: <https://docs.docker.com/engine/install/>. On Linux, add yourself to the `docker` group so you don't need `sudo` every time.
2. Clone the repository and configure it:
   ```sh
   git clone https://github.com/leorayjes/Wits_and_Wagers.git
   cd Wits_and_Wagers
   cp .env.example .env
   ```
   Set `PUBLIC_URL=http://<server's LAN IP>:3000`, and reserve that IP in your router.
3. Start it: `docker compose up -d --build`. `restart: unless-stopped` brings it back after a reboot.
4. On game night, open `http://<server's LAN IP>:3000` on the TV computer.

For players outside your home, add the [named tunnel](#4-a-stable-address-with-a-named-cloudflare-tunnel). No router ports need opening.

**Back up imported sets:**

```sh
docker run --rm -v wits_and_wagers_wits-data:/data -v "$PWD":/backup busybox \
  tar czf /backup/wits-data.tgz -C /data .
```

Compose names the volume after the project folder; `docker volume ls` shows the exact name.

## 3. EC2

The game is light, so a `t3.micro` or `t4g.small` is plenty. Use a tunnel instead of opening ports to the internet.

1. **Launch an instance:** Ubuntu 24.04 LTS, `t4g.small` (Arm) or `t3.small` (x86).
   - In the security group, allow **SSH from your IP only**. With a tunnel, the game needs no inbound ports.
2. **Install Docker:** follow <https://docs.docker.com/engine/install/ubuntu/>, then run `sudo usermod -aG docker ubuntu` and log in again.
3. **Get the code:** clone the repository and `cp .env.example .env`.
4. **Set up a [named tunnel](#4-a-stable-address-with-a-named-cloudflare-tunnel):** put `TUNNEL_TOKEN` and `PUBLIC_URL=https://<your hostname>` in `.env`.
5. **Start it:** `docker compose --profile tunnel up -d --build`.

The image builds for the instance's own architecture, so Arm instances need nothing extra.

**Quick test without a tunnel:** temporarily allow TCP 3000 from your own IP in the security group and set `PUBLIC_URL=http://<instance public IP>:3000`. Remove the rule afterwards.

To save money, stop the instance between game nights. The public IP changes when it restarts, but the tunnel's address doesn't.

## 4. A stable address with a named Cloudflare tunnel

A *quick* tunnel (`cloudflared tunnel --url …`) gets a new random address on every run. A *named* tunnel keeps one address, such as `https://trivia.example.com`, which you can share once and reuse.

You need a free Cloudflare account and a domain whose DNS is managed by Cloudflare.

1. **Create the tunnel:** in the Cloudflare dashboard, go to **Zero Trust → Networks → Tunnels → Create a tunnel**, choose **Cloudflared**, and name it (for example `wits`).
2. **Copy the token:** on the **Install connector** step, choose **Docker** and copy the token, the long string after `--token`. Put it in `.env` as `TUNNEL_TOKEN=`.
3. **Add a public hostname:**
   - Subdomain `trivia` on your domain.
   - Service type **HTTP**, URL `wits:3000`. `wits` is the game's service name inside Docker Compose.
4. **Set the join address:** in `.env`, set `PUBLIC_URL=https://trivia.example.com`.
5. **Start both:** `docker compose --profile tunnel up -d --build`.

Players open `https://trivia.example.com`. The tunnel carries the game's live connection (WebSockets) as well as the pages. HTTPS also lets phones use the browser's built-in screen wake lock (N-11).

The tunnel only runs while the `tunnel` profile is up. `docker compose --profile tunnel down` takes the game offline.

## Settings

All settings are environment variables. With Compose, put them in `.env`.

| Variable | Default | What it does |
| --- | --- | --- |
| `PUBLIC_URL` | — | The address in the join QR |
| `PORT` | `3000` | The port on this machine (Compose maps it to the container's 3000) |
| `TUNNEL_TOKEN` | — | The named tunnel's token, for `--profile tunnel` |
| `DATA_DIR` | `/data` in the image | Where imported and edited sets are saved, with the play history (`played.json`) that replays use to avoid repeats; a volume |

## Troubleshooting

- **The QR opens an address phones can't reach:** pick another under **Join address** in the lobby, set `PUBLIC_URL`, or open the display through the LAN address rather than `localhost`.
- **Phones can't reach the server on Wi-Fi:** the computer's firewall may block port 3000. Allow it for private networks, or use the tunnel.
- **The `tunnel` container keeps restarting:** `TUNNEL_TOKEN` is missing or wrong. Check `docker compose logs tunnel`, fix `.env`, then run `docker compose --profile tunnel up -d`.
- **Imported sets disappeared after an update:** use `docker compose up -d --build` without `down -v`. `-v` deletes the volume.
- **Is it healthy?** `docker ps` shows `(healthy)` once `/healthz` answers.
