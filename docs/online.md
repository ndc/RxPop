# Online games

Two players can play each other over the internet. One hosts a game from the
start menu and reads out its 5-letter code, and the other joins with it. The
host plays blue (tribe 0) and the guest plays red (tribe 1).

## How it works

- A small Node program, the **game server** (`server/`), runs the real game
  for each room at 10 ticks a second.
- Your clicks go to the server. On each tick it applies everyone's clicks in
  one order and tells both browsers which clicks it applied.
- Each browser runs its own copy of the game, applying the same clicks on the
  same tick, so both copies stay the same and only a few bytes go over the
  network.
- Every 2 seconds the server also sends a fingerprint of its world (a hash).
  A browser whose copy disagrees fetches the real world and carries on from
  there.
- The server's copy is the real one, so changing your own browser's copy
  gets you nowhere.
- An online game can't be paused, sped up or saved, and no god scripts run in
  it. Leaving ends the game, and the other player wins.

The messages are described in `src/net/protocol.ts`.

## Trying it on your own computer

```sh
npm run build:server
npm run server      # the game server, on 127.0.0.1:8787
npm run dev         # the game; Vite passes /ws through to the game server
```

Open http://localhost:5173 in two browser tabs. Host in one and join with the
code in the other.

## Putting it on a Linux server with nginx

You need Node.js 20 or newer on the server.

1. **Build** (on your own machine or on the server):

   ```sh
   npm ci
   npm run build          # the game: dist/
   npm run build:server   # the game server: dist-server/main.js
   ```

2. **The game's files.** Copy `dist/` to the folder nginx serves, for example
   `/var/www/rxpop`.

3. **The game server.** Copy `dist-server/`, `package.json` and
   `package-lock.json` to `/opt/rxpop`. Then install the one package it needs
   (`ws`) and give it a user of its own:

   ```sh
   cd /opt/rxpop && sudo npm ci --omit=dev
   sudo useradd --system --no-create-home rxpop
   sudo cp deploy/rxpop.service /etc/systemd/system/
   sudo systemctl daemon-reload && sudo systemctl enable --now rxpop
   curl http://127.0.0.1:8787/health      # {"ok":true,"rooms":0}
   ```

   `HOST` and `PORT` in the unit file set where it listens. Keep it on
   127.0.0.1, so only nginx can reach it.

4. **nginx.** Add the `location` blocks from `deploy/nginx.conf` to your site's
   `server { }` block. Use the site-root or the sub-folder version, whichever
   matches where the game lives. Then:

   ```sh
   sudo nginx -t && sudo systemctl reload nginx
   ```

   The game looks for its server at `ws` next to its own page (so
   `https://example.com/ws`, or `https://example.com/games/rxpop/ws`). It uses
   `wss://` when the page is served over https.

5. **Play.** Open the site in two browsers, on two machines if you can. Host
   in one and join in the other.

### Game and server in different places

The game's files and the game server don't have to share a host. For example,
the game could be on `https://example.com` and the server on
`wss://play.example.com/ws`.

1. **Tell the game where its server is.** Use either way:
   - When building:

     ```sh
     VITE_GAME_SERVER=wss://play.example.com/ws npm run build
     ```

   - After building: edit the built `index.html` and fill in its meta tag:

     ```html
     <meta name="rxpop-server" content="wss://play.example.com/ws" />
     ```

     This wins over the build setting, so you can move the server without
     rebuilding.

   The address can be on any host and port. `https://...` and `http://...`
   are turned into `wss://...` and `ws://...`. It can also be a path on the
   game's own host, such as `/game-server`. Left empty, it is `ws` next to the
   page, as above.

2. **Serve the game server from its host.** Use the "host of its own" block at
   the end of `deploy/nginx.conf`. A page served over https can only connect
   to a `wss://` server, so that host needs a certificate too.

3. **Allow only your game's site.** Otherwise any website could use your
   server. Set the sites (origins) allowed to connect in
   `deploy/rxpop.service`:

   ```ini
   Environment=ALLOWED_ORIGINS=https://example.com,https://www.example.com
   ```

   Pages from anywhere else are refused. Left unset, every page may connect.
   That is fine when the game and server share a host, but not otherwise.
   When the server starts, it logs which sites it accepts.

### Updating

Rebuild and copy the files again, then run `sudo systemctl restart rxpop`.
Games in progress end when the server restarts.

### Limits

- The server holds at most 200 rooms at once.
- A room nobody joins within 15 minutes is closed.
- Each player can apply at most 8 clicks per tick.
- These limits are constants at the top of `server/main.ts` and in
  `src/net/protocol.ts`.
