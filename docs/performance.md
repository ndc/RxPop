# Performance: how big can a map be?

The code has no upper limit on map size. This page measures where bigger maps
stop playing smoothly, and why. The start menu used to stop at 64 tiles a side.
Following these results it now offers 32, 48, 64, 128 and 192 (`MAP_SIZES` in
[`src/ui/menu.ts`](../src/ui/menu.ts)).

**Short answer:** up to **192×192** plays smoothly. At **256×256** the frame rate
holds, but the game hitches each time the land changes. At **384×384** the game
stutters. The first cost to break is rebuilding the terrain mesh after each
change to the land. The per-tick world snapshots sent to the script workers
break next.

## Budgets

A map size counts as "OK" when it meets all of these:

| What | Budget | Why |
|---|---|---|
| Tick (sim, snapshots, scripts answering), average | under 10 ms | The game runs 10 ticks/s (`FixedStepLoop`, 100 ms a tick). Ticks that run late slow the game down, and the tick shares the main thread with drawing. |
| Tick, 95th percentile | under 30 ms | So bursts of work don't show as stalls. |
| Frame rate | 50 fps or better | Smooth camera and walkers. |
| Frame work, 95th percentile | under 16 ms | One frame at 60 fps. Over that, frames are dropped. |
| Terrain mesh rebuild | under 16 ms | Gods reshape the land 2 or 3 times a second. Each change redraws the whole mesh in one frame. |
| Startup (map generation and start search) | under 2 s | Time from pressing Start to playing. |

## How we measure

There are two measurements. Neither one covers everything, so we take both.

### 1. Headless benchmark (Node): `npm run bench`

[`src/bench/mapSize.test.ts`](../src/bench/mapSize.test.ts) runs only in vitest's
`bench` mode, so `npm test` skips it. For each map size and land shape, it
plays three seeds of builder against raider for 1500 ticks. The scripts run in
the same process. It times:

- **gen**: `generateMap`.
- **start search**: `findStartPositions`.
- **tick**: each `world.step()`, which includes both god scripts. It reports the average, the average over the last third of the game, that third's 95th percentile, and the maximum.
- **snapshots/tick**: the per-tick work the browser does that the in-process
  run skips: one `world.snapshot()`, then for each scripted tribe a snapshot
  that is `structuredClone`d (as `postMessage` does) and rebuilt with
  `World.fromSnapshot` (as the worker does). This is sampled every 25 ticks.
- **browser tick avg**: tick plus snapshots, which is what is checked against the tick budget.

You can change what it runs with environment variables. For example, in PowerShell:

```powershell
$env:BENCH_SIZES='64,128'; $env:BENCH_KINDS='continent'; $env:BENCH_SEEDS='1'; $env:BENCH_TICKS='500'; npm run bench
```

A size whose ticks average over 250 ms is stopped early, and larger sizes of
that land shape are skipped.

**What it misses:** drawing, terrain mesh rebuilds, the minimap, and the real
worker round trip.

### 2. In the browser (dev server only)

Dev builds (`npm run dev`) include two extras. Production builds leave them
out.

- **`?mapSize=N`** in the URL (16 to 512) replaces the menu's map size, for
  example `http://localhost:5173/?mapSize=192`.
- **`perf`** in the browser console is a recorder ([`src/devPerf.ts`](../src/devPerf.ts))
  that keeps the last 600 samples of each of these:
  - `frameGap`: time between frames. `fps` is derived from it.
  - `frameWork`: our own code in each frame: sim ticks, views, render calls.
  - `terrainRebuild`: each `TerrainMesh.update` after the land changed.
  - `tick`: a whole tick: sim, snapshots, and every script's worker answering.
    `ticksPerSecond` counts how many ticks completed.

  `perf.reset()` starts a fresh measurement, and `perf.report()` returns the averages, 95th percentiles and maxima.

Steps for each size:

1. Open `http://localhost:5173/?mapSize=N`. Keep the window visible, because hidden tabs throttle frames.
2. On the menu, choose Land **Continent**, Seed **1**, You **Your script** (the
   example), Rival **Raider**. Both tribes then run in script workers, like the
   benchmark. Press **Start**.
3. Wait a few seconds for start-up, run `perf.reset()`, wait 25 s, then run
   `perf.report()`.

## Results

Measured on 2026-12-01 at commit `3ae387a`, on an Intel Core i5-11400F with
16 GB RAM, Windows 11 and Node 26. The browser runs were in the Claude desktop
app's browser pane, at 800×318 pixels. Times are in milliseconds.

### Headless (`npm run bench`, 3 seeds × 1500 ticks)

| land | size | gen | start search | tick avg | late tick p95 | tick max | snapshots/tick | browser tick avg | walkers / buildings at end |
|---|---|---|---|---|---|---|---|---|---|
| continent | 32 | 0.80 | 1.75 | 0.05 | 0.16 | 1.41 | 0.20 | 0.25 | 4 / 12 |
| continent | 48 | 0.39 | 4.97 | 0.06 | 0.23 | 0.60 | 0.33 | 0.40 | 11 / 22 |
| continent | 64 | 0.61 | 6.48 | 0.10 | 0.56 | 2.00 | 0.57 | 0.67 | 24 / 34 |
| continent | 96 | 1.53 | 17 | 0.10 | 0.42 | 1.61 | 1.33 | 1.43 | 49 / 34 |
| continent | 128 | 2.64 | 56 | 0.18 | 0.78 | 6.87 | 3.36 | 3.54 | 46 / 36 |
| continent | 192 | 6.87 | 400 | 0.14 | 1.01 | 6.51 | 6.11 | 6.25 | 31 / 37 |
| continent | 256 | 8.19 | 1403 | 0.18 | 0.91 | 8.09 | 7.57 | 7.75 | 48 / 30 |
| archipelago | 32 | 0.54 | 0.37 | 0.03 | 0.12 | 0.70 | 0.17 | 0.21 | 6 / 14 |
| archipelago | 48 | 0.65 | 0.76 | 0.04 | 0.16 | 0.61 | 0.31 | 0.36 | 9 / 16 |
| archipelago | 64 | 0.97 | 0.70 | 0.04 | 0.20 | 0.67 | 0.50 | 0.54 | 34 / 25 |
| archipelago | 96 | 2.64 | 1.94 | 0.06 | 0.29 | 1.27 | 1.04 | 1.09 | 42 / 29 |
| archipelago | 128 | 5.51 | 4.63 | 0.04 | 0.15 | 1.86 | 1.76 | 1.80 | 26 / 22 |
| archipelago | 192 | 18 | 16 | 0.13 | 0.53 | 4.73 | 4.21 | 4.34 | 49 / 35 |
| archipelago | 256 | 46 | 49 | 0.14 | 0.52 | 4.82 | 7.12 | 7.26 | 49 / 35 |

### Browser (continent, seed 1, your script vs raider, 25 s measured)

| size | fps | frame gap p95 | frame work avg / p95 | terrain rebuild avg / max | tick avg / p95 / max | ticks/s |
|---|---|---|---|---|---|---|
| 64 | 60 | 16.8 | 0.30 / 0.7 | 1.5 / 2.4 | 1.4 / 1.8 / 2.1 | 10 |
| 128 | 60 | 16.8 | 0.46 / 0.9 | 5.3 / 5.9 | 2.6 / 3.3 / 4.6 | 10 |
| 192 | 60 | 16.8 | 0.70 / 1.5 | 11.9 / 20.3 | 4.7 / 5.9 / 7.9 | 10 |
| 256 | 60 | 16.8 | 1.44 / 3.6 | **20.3** / 23.6 | 7.7 / 9.4 / 11.5 | 10 |
| 384 | 55 | **33.3** | 3.36 / **48.7** | **46.6** / 50.5 | **21.6** / **67.3** / 73.1 | 10 |

The land was rebuilt 55 to 67 times in each 25 s run, about 2 or 3 times a second.

## What breaks first, and what to fix to go bigger

The simulation itself is cheap at every size measured: under 0.2 ms per tick
even at 256, including pathfinding. The costs that grow with map area are:

1. **Terrain mesh rebuild.** This is over budget at 256.
   - `TerrainMesh.update` ([`src/render/terrainMesh.ts`](../src/render/terrainMesh.ts))
     rewrites every tile's vertices and recomputes all normals whenever the
     heightmap's `version` changes ([`src/game.ts`](../src/game.ts), `frame()`).
   - **Fix:** rebuild only the tiles around the changed corners. Alternatively, split the land into
     chunks, for example 32×32, and rebuild only the chunks that changed.
2. **Per-tick snapshots for the script workers.** This reaches about 8 ms at 256 and 22 ms at 384.
   - Each tick, `ScriptRunner.beginTick` ([`src/script/runner.ts`](../src/script/runner.ts))
     takes a snapshot. Each `WorkerHost.runTick` ([`src/script/workerHost.ts`](../src/script/workerHost.ts))
     takes another and posts it. The worker then rebuilds a whole `World` from it
     ([`src/script/runtime.ts`](../src/script/runtime.ts)). Each snapshot includes the full
     heightmap as a plain `number[]`.
   - **Fix:** send the heightmap only when its `version` changed (or only the
     changed corners), and as a typed array rather than a `number[]`.
3. **Start-position search.** This takes 1.4 s on a 256 continent map, close to the 2 s
   budget, and grows with the square of the land area.
   - `findStartPositions` ([`src/sim/startPositions.ts`](../src/sim/startPositions.ts)) compares every pair of land tiles.
   - **Fix:** use the standard two-pass approximation: find the tile farthest from any tile, then the tile farthest from that one. Or sample the tiles.
4. **Not measured yet:** bigger battles. The games above end with about 50 walkers.
   - A walker with a goal runs a full-map BFS each time it reaches a tile
     ([`src/sim/walker.ts`](../src/sim/walker.ts)). That cost grows with walkers × map area, so
     crowded games on big maps will need A* or a shared flow field for each goal.

## Caveats

- One machine, one browser, and a small browser window. A full-screen window
  draws more pixels per frame, and slower machines have less headroom. Re-run on
  the slowest machine you care about before raising the menu sizes.
- The browser numbers come from one 25-second game per size, early in the
  game. Late games with more buildings and walkers cost more.
- Node and the browser use the same JavaScript engine (V8), but timings from
  the two runs are not directly comparable.
