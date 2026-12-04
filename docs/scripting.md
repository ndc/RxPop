# Scripting your god

Every god in the game, including the computer rival, can be played by a
JavaScript script. Open the **⟨/⟩ Script** panel under the HUD, write or edit a
script, and press **Run**. Your script plays your tribe alongside your mouse
and keyboard, and it spends the same mana.

The panel opens with [`src/scripts/builder.js`](../src/scripts/builder.js), the
rival's complete brain. Reading it is the quickest way to learn the API.

## The two names in scope

A script is the body of a function called once with:

| Name | What it is |
|---|---|
| `god` | Your tribe's god: events, read-only views of the world, and actions. |
| `rx` | The [RxJS](https://rxjs.dev) library. Optional: plain callbacks work too. |

The script sets up its handlers and returns. From then on the game calls those
handlers at the end of every tick.

`god` is an ordinary event emitter (`on` / `off`), so both styles work:

```js
// Plain JavaScript
god.on('tick', ({ tick }) => { /* ... */ });

// RxJS (fromEvent understands on/off emitters)
rx.fromEvent(god, 'tick').pipe(rx.filter(({ tick }) => tick % 10 === 0)).subscribe(/* ... */);
```

## Events

`god.on(event, handler)` returns a function that stops listening. There are
also `god.off(event, handler)` and `god.once(event, handler)`.

| Event | Payload | When |
|---|---|---|
| `tick` | `{ tick }` | Every tick (10 per second), after everything else. A good moment to decide and act. |
| `fight` | `{ x, y }` | Enemy walkers fought (tile coordinates). |
| `drown` | `{ x, y, tribe }` | A walker standing in the sea lost one of its people (one every 0.5 s). Raise the land under it to save the rest. |
| `raid` | `{ tx, ty, result, attacker, defender }` | A walker attacked a building. `result` is `'captured'`, `'repelled'` or `'razed'`. |
| `terraform` | `{ x, y, action, tribe }` | Someone raised or lowered corner `(x, y)`. |
| `power` | `{ power, tx, ty, tribe }` | Someone cast a power, e.g. `'beacon'`. |
| `buildingAttacked` | `{ tx, ty, result, attacker }` | Shortcut: one of **your** buildings was raided. |
| `buildingLost` | `{ tx, ty, result, attacker }` | Shortcut: one of your buildings was captured or razed. |
| `walkerHomeless` | a walker (see below) | One of your walkers has gone 5 s without finding a home. |
| `command` | `{ name, tx, ty }` | You gave your script a command about tile `(tx, ty)`: **Shift+click** sends `'click'`, **Shift+right-click** `'rightClick'`, and **C** over the map `'key'`. Only your own script hears it, at the next tick. |

All of a tick's events arrive before that tick's `tick` event.

## Looking at the world

These return **copies**: changing them changes nothing in the game.

| Member | Gives |
|---|---|
| `god.tribe` | Your tribe id (0 is the human player's tribe). |
| `god.mana` | Your mana (fractional). |
| `god.tick` | The current tick. |
| `god.mapSize` | Tiles along each side; corners go from `0` to `mapSize`. |
| `god.beacon` | Your beacon's tile `{ tx, ty }`, or `null` while you have none. |
| `god.policy` | How your people behave: `{ raidAfter, raidRange, releaseShare }` (see `setPolicy`). |
| `god.myBuildings()` | `[{ id, tribe, tx, ty, level, population, capacity }]`. `level` is 1 hut, 2 house, 3 manor, 4 castle. |
| `god.enemyBuildings()` | The same, for every other tribe. |
| `god.myWalkers()` | `[{ id, tribe, x, y, tileX, tileY, strength, homelessTicks, drowningTicks, seeking, ordered }]`. `ordered` is true while it carries out your order. `drowningTicks` is how long it has stood in the sea (0 on land). |
| `god.heightAt(x, y)` | Height of corner `(x, y)`, or `-1` off the map. |
| `god.buildingLevelAt(tx, ty)` | The biggest building the land allows on a tile (0 = none). |
| `god.isSwamp(tx, ty)` | Whether a tile is swamp: walkers that enter it die, and nothing can be built there. |
| `god.levellingCandidates(building, maxCost?)` | Safe one-step edits `{ x, y, action, cost, room }` that help one of your buildings grow. They never touch another building's land. |
| `god.settlingCandidates(walker, maxCost?)` | Safe one-step edits `{ x, y, action, cost }` that help flatten the tile under one of your walkers. |
| `god.random()` | A random number in [0, 1) from the game's **seeded** generator. |

## Acting

Actions cost mana exactly like your clicks. Each returns
`{ ok, cost, reason }`, where `reason` is `'mana'`, `'target'` or `'budget'`
when the action was refused.

| Action | Does |
|---|---|
| `god.raise(x, y)` / `god.lower(x, y)` | Shape corner `(x, y)`. Costs one mana per corner moved. |
| `god.levelTowards(x, y, h)` | Raise or lower corner `(x, y)` one step towards height `h`. |
| `god.cast(power, tx, ty)` | Cast a power on a tile: `'beacon'` (20 mana), `'earthquake'` (120), `'swamp'` (80), `'flood'` (400, the whole island). |
| `god.order(walker, tx, ty)` | Send one of your walkers (from `myWalkers()`, or its id) to land tile `(tx, ty)`, for 5 mana. It walks there without settling on the way, and raids and your beacon leave it alone. Once there it carries on as usual: it may settle, or attack if the tile is an enemy's. |
| `god.removeBeacon()` | Take your beacon down (no mana). Walkers heading for it wander again. Refused with `'target'` when you have none. |
| `god.dismiss(walker)` | Free a walker from its order (no mana). |
| `god.setPolicy(changes)` | Change how your people behave (no mana). Give any of: `raidAfter`, the ticks a walker looks for a home before it raids (10–600, default 50); `raidRange`, how many tiles raiders look for enemy buildings (0–32, default 12); `releaseShare`, the share of a full building's people who move out (0.25–0.75, default 0.5). Values outside the limits are clamped. |
| `god.log(...parts)` | Write a line to the panel's log, tagged with the tick. |

**Limit:** at most **3 actions per tick** (orders, dismissals, beacon removals and policy changes count). Extra calls are refused with
`reason: 'budget'`.

## Rules that keep games fair and replayable

- **Count time in ticks, never milliseconds.** Use `tick % 10 === 0` or
  `god.tick - last >= 100`, not `setTimeout`, `Date.now()` or RxJS
  `throttleTime` / `interval`. Scripts run inside the game tick, so tick-based
  timing makes every game replay exactly. Anything a script does outside its
  handlers (in a timer, say) never reaches the game.
- **Use `god.random()`**, not `Math.random()`, for the same reason.
- **You see what a player sees.** The views above are all there is.
- **Errors don't break the game.** A handler that throws is logged and the
  script carries on. A script whose handlers throw **5 times within 50 ticks**
  is disabled, and so is one that fails to start. Fix it and press **Run**
  again.
- **Scripts run in a sandbox.** Each script has a Web Worker of its own,
  away from the game's page: no page or DOM, no `localStorage`, no network
  (`fetch`, `XMLHttpRequest`, `WebSocket` and the rest are gone), no other
  workers, and no `eval` or `Function` to make code from strings. A script may
  not contain the word `import` at all, even in a string. `god` and `rx` are
  all it has. The game replays what your god did on the real world, with the
  same mana costs and action limit. So you can run a script someone shared
  with you: the worst it can do is play your tribe badly.
- **Answer in time.** Each tick waits for every script. A script that takes
  longer than **500 ms** to handle a tick (for example, stuck in an endless
  loop) is stopped and marked failed, and the game carries on without it. Its
  top level gets 2 s.
- Your script is saved in the browser between visits. **Load example** brings
  back the builder.
- **Saved games restart scripts.** A save holds the whole world, but not a
  script's own variables. When a game is loaded, the rival's script starts
  fresh, and your panel script needs **Run** again. A script that keeps no state
  of its own (it decides only from `god` and the tick) carries on exactly as
  before. One that remembers things, like the builder's last rally time, starts
  from scratch.

## Example: a defender (RxJS)

When one of your buildings is attacked, plant your beacon on it so your people
rally there. This is [`src/scripts/examples/defender.js`](../src/scripts/examples/defender.js):

```js
const { fromEvent, filter } = rx;

const BEACON_COST = 20;
const COOLDOWN = 100; // ticks between rallies (10 ticks = 1 second)

let lastRally = -Infinity;

fromEvent(god, 'buildingAttacked')
    .pipe(
        filter(() => god.tick - lastRally >= COOLDOWN),
        filter(() => god.mana >= BEACON_COST),
    )
    .subscribe(({ tx, ty, result }) => {
        const cast = god.cast('beacon', tx, ty);
        if (cast.ok) {
            lastRally = god.tick;
            god.log(`raid on (${tx}, ${ty}) was ${result}: rallying there`);
        }
    });
```

## Example: a gardener (plain JavaScript)

Every 2 seconds, make the cheapest edit that helps your smallest building grow.
This is [`src/scripts/examples/gardener.js`](../src/scripts/examples/gardener.js):

```js
const EVERY = 20;   // ticks between edits
const RESERVE = 5;  // mana always kept in hand
const MAX_COST = 10;

god.on('tick', ({ tick }) => {
    if (tick % EVERY !== 0) return;
    const budget = Math.min(god.mana - RESERVE, MAX_COST);
    if (budget < 1) return;

    const buildings = god.myBuildings().sort((a, b) => a.level - b.level);
    for (const building of buildings) {
        const edits = god.levellingCandidates(building, budget);
        if (edits.length === 0) continue;
        const cheapest = edits.reduce((best, e) => (e.cost < best.cost ? e : best));
        if (cheapest.action === 'raise') god.raise(cheapest.x, cheapest.y);
        else god.lower(cheapest.x, cheapest.y);
        return;
    }
});
```

All the examples are run by the test suite
([`examples.test.ts`](../src/scripts/examples/examples.test.ts)), so they stay in
step with the API.

## Example: a raider (orders)

Walkers raid enemy buildings within 12 tiles by themselves. This script sends a
strong walker against a weaker building wherever it is. See
[`src/scripts/examples/raider.js`](../src/scripts/examples/raider.js); it is
tested with the other examples.

## Example: a commander (your commands)

Shift+click sends your strongest free walker to a tile, Shift+right-click calls
every order off, and **C** switches between raiding far and holding back. See
[`src/scripts/examples/commander.js`](../src/scripts/examples/commander.js).

## The computer rival

Pick the rival on the start menu. There are four built-in personas, named for
how they play and listed from the one that does least to you to the one that
does most. Each is an ordinary god script you can read and copy:

| Rival | Script | How it plays |
|---|---|---|
| Hermit | [`hermit.js`](../src/scripts/hermit.js) | Small edits every 3 s from a large reserve. No powers. It tells its people to wait long and raid only close by (`setPolicy`). |
| Builder | [`builder.js`](../src/scripts/builder.js) | The default. It grows its towns, rallies to buildings under attack with the beacon, and now and then strikes your best building with an earthquake or masses its people at the front. |
| Raider | [`raider.js`](../src/scripts/raider.js) | The builder, thinking faster. Its people raid sooner and further, and when it has mana to spare it sends its strongest homeless walker against the nearest building of yours it can beat (`god.order`), like a bigger [raider example](../src/scripts/examples/raider.js). |
| Strangler | [`strangler.js`](../src/scripts/strangler.js) | The raider, faster still. Its people raid all out once it outnumbers you. When it can't afford an earthquake, it swamps the land around your best building. |

The settings at the top of each script change how it plays: how often it
thinks and how much it spends (`THINK_EVERY`, `MANA_RESERVE`, `MAX_COST`, the
weights, `LOOK_AT`), how it uses powers (`POWER_USE`, `AGGRESSION`), and, for
the raider and strangler, its orders and policies. A new persona is a new script
plus an entry in `PERSONAS` in [`src/scripts/index.ts`](../src/scripts/index.ts).
Every persona must pass the checks in
[`personas.test.ts`](../src/scripts/personas.test.ts): it keeps running, grows
its settlement, keeps its mana reserve, and never damages a building by
shaping the land.

### How much harder?

`npm run playtest` (about a minute) plays each rival against the one below
it: script against script, on 20 islands (seeds 1–20, 48×48), from both
sides, for 5 minutes each. It checks that the harder rival ends with more
people in total and wins at least half the games. The last run:

| Match | Harder rival won | Mean people (harder vs easier) |
|---|---|---|
| Builder vs Hermit | 38 of 40 | 390 vs 19 |
| Raider vs Builder | 21 of 40 | 146 vs 129 |
| Strangler vs Raider | 24 of 40 | 182 vs 116 |
| Strangler vs Builder | 20 of 40 | 138 vs 133 |

The Hermit is clearly easier. Above the Builder the steps are small. The
Builder's simple growth is hard to beat on numbers, and most of the extra
tactics that were tried (raiding sooner, more powers, more edits) cost the
harder rivals more than they gained. Its earthquakes are the Builder's real
weapon, which is why the Raider and Strangler only order walkers once they
have 200 mana (`ORDER_ABOVE`): orders made early used up the mana an
earthquake needs.

### Scripting the rival yourself

Pick **Custom script…** as the rival on the start menu and write the rival's
script there (it starts as a copy of the builder, and is kept between visits).
The rival's `god` is the same API as yours, from its own side: `god.tribe` is
`1`, and `myBuildings()` are its buildings.

During a game, the **⟨/⟩ Rival** panel shows the rival's script and its log.
**Stop** it, or edit it and **Restart**, to try out a change on the spot. **Reset**
brings back the script the rival started with. An edit lasts until the game
ends: a saved game keeps the script the rival started the game with.

### Script vs script

Set **You** to **Your script plays from the start** on the start menu, and the
script in your panel plays your tribe from the very first tick. Pair it with any
rival, including a custom one, and watch them play (speed up with `]`). Your
clicks still work, so you can step in. A saved game of this kind restarts your
script by itself when it is loaded.

There is no command-line arena on purpose: scripts are only ever run in the
browser's sandbox, never in Node, where a script could reach your files.

When the rival was rewritten from built-in code into this script, it was
play-tested against the old version: same rules, the same 8 islands, an idle
opponent. Median rival population was 52 / 194 / 623 at 1 / 3 / 5 minutes,
against 51 / 220 / 565 before, so it plays at the same strength. It spends
somewhat more mana than the old version did over 5 minutes; that's one to tune
later.
