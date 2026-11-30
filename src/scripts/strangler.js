// ============================================================================
// Strangler: a fast god that chokes your towns and strikes once it is ahead.
//
// Everything the raider does (see raider.js), thinking faster and looking
// at more of its land. It also reads the war: while it is behind its people
// behave as usual, and once it outnumbers you it sends them raiding far. Its
// strikes are harsher too: an earthquake on your best building when it can
// afford one, otherwise a swamp around it to choke its growth.
//
// It runs with two names in scope:
//   god - your tribe's god: events, views of the world, and actions
//   rx  - the RxJS library (optional; plain god.on(...) callbacks work too)
// ============================================================================

// --- Persona: tweak these to change how this god plays ----------------------
const THINK_EVERY = 5;    // ticks between decisions (10 ticks = 1 second)
const MANA_RESERVE = 10;  // mana always kept in hand, never spent
const MAX_COST = 8;       // most mana spent on a single edit
const GROW_WEIGHT = 1;    // how much it values growing its buildings...
const SETTLE_WEIGHT = 0.6; // ...versus flattening land so walkers can settle
const LOOK_AT = 6;        // buildings and walkers considered per decision
const POWER_USE = 0.4;    // 0 = never casts powers, 1 = casts whenever it can
const AGGRESSION = 0.4;   // 0 = only defends, 1 = strikes at every chance
const STRIKE_EVERY = 40;  // ticks between thinking about a strike
const RALLY_COOLDOWN = 50; // ticks between rallies to buildings under attack
const ORDER_EVERY = 10;   // ticks between sending a walker to attack
const ORDER_RANGE = 32;   // furthest enemy building it sends a walker to, in tiles
const MIN_HOMELESS = 15;  // leave walkers that just left home time to settle
const ORDER_ABOVE = 200;  // only sends walkers to attack with this much mana: earthquakes come first
const POLICY_EVERY = 50;  // ticks between rethinking how its people behave
const AHEAD_BY = 1.3;     // it attacks once its people outnumber the enemy's this many times
const HOLD_BACK = { raidAfter: 50, raidRange: 12 }; // policy while it is behind (the usual one)
const ALL_OUT = { raidAfter: 30, raidRange: 18 };   // policy once it is ahead

const COSTS = { beacon: 20, earthquake: 120, swamp: 80, order: 5 };

// A god may act at most 3 times a tick. Edits and orders fall on the same
// ticks, so strikes (up to two casts) and policy changes are shifted onto
// other ticks. With a rally on top, no tick asks for more than 3.
const STRIKE_PHASE = 3;
const POLICY_PHASE = 4;

const { fromEvent, filter, map } = rx;

// Pick up to `n` items at random. god.random() is the game's seeded random
// generator: use it instead of Math.random so games replay exactly.
function sample(items, n) {
    const pool = items.slice();
    const picked = [];
    while (picked.length < n && pool.length > 0) {
        const i = Math.floor(god.random() * pool.length);
        picked.push(pool[i]);
        pool[i] = pool[pool.length - 1];
        pool.pop();
    }
    return picked;
}

// The best edit we can afford: score = benefit × weight / cost.
// A building with more room to grow is worth more; cheaper edits are better.
function bestEdit(budget) {
    let best = null;
    const consider = (edit, value) => {
        const score = value / edit.cost;
        if (!best || score > best.score) best = { ...edit, score };
    };
    for (const building of sample(god.myBuildings(), LOOK_AT)) {
        for (const edit of god.levellingCandidates(building, budget)) {
            consider(edit, GROW_WEIGHT * edit.room);
        }
    }
    for (const walker of sample(god.myWalkers(), LOOK_AT)) {
        for (const edit of god.settlingCandidates(walker, budget)) {
            consider(edit, SETTLE_WEIGHT);
        }
    }
    return best;
}

// Every THINK_EVERY ticks (offset by tribe so several gods don't all think
// on the same tick): work out the budget, choose an edit, make it.
// Time is counted in ticks, never milliseconds, so the game stays deterministic.
fromEvent(god, 'tick')
    .pipe(
        filter(({ tick }) => (tick + god.tribe) % THINK_EVERY === 0),
        map(() => Math.min(god.mana - MANA_RESERVE, MAX_COST)),
        filter((budget) => budget >= 1),
        map((budget) => bestEdit(budget)),
        filter((edit) => edit !== null),
    )
    .subscribe((edit) => {
        if (edit.action === 'raise') god.raise(edit.x, edit.y);
        else god.lower(edit.x, edit.y);
    });

// --- Divine powers ------------------------------------------------------------

// Can we cast this and still keep our reserve?
const canAfford = (power) => god.mana - COSTS[power] >= MANA_RESERVE;

// Distance in tiles (diagonals count as one step).
const tiles = (a, b) => Math.max(Math.abs(a.tx - b.tx), Math.abs(a.ty - b.ty));

// Defend: when one of our buildings is attacked, plant the beacon there so our
// people gather to fight back.
let lastRally = -Infinity;
fromEvent(god, 'buildingAttacked')
    .pipe(
        filter(() => POWER_USE > 0 && god.tick - lastRally >= RALLY_COOLDOWN),
        filter(() => canAfford('beacon')),
    )
    .subscribe(({ tx, ty }) => {
        if (god.cast('beacon', tx, ty).ok) {
            lastRally = god.tick;
            god.log(`rallying to our building at (${tx}, ${ty})`);
        }
    });

// The enemy's most valuable building: highest level, then most people.
function enemyPrize() {
    let prize = null;
    for (const b of god.enemyBuildings()) {
        if (!prize || b.level > prize.level || (b.level === prize.level && b.population > prize.population)) prize = b;
    }
    return prize;
}

// A swamp spares a building's own land (its claim), so aim just past the
// claim's edge, on the far side from us, so our own walkers don't march into it.
const CLAIM = { 1: 0, 2: 1, 3: 1, 4: 2 }; // claim radius by building level
function swampSpot(prize, mine) {
    const step = CLAIM[prize.level] + 2;
    if (mine.length === 0) return { tx: prize.tx + step, ty: prize.ty };
    const near = mine.reduce((best, b) => (tiles(b, prize) < tiles(best, prize) ? b : best));
    const dx = Math.sign(prize.tx - near.tx);
    const dy = Math.sign(prize.ty - near.ty);
    return { tx: prize.tx + dx * step, ty: prize.ty + dy * step };
}

// Strike: every STRIKE_EVERY ticks, with a chance set by the persona, go after
// the enemy's prize. An earthquake if we can afford one; otherwise a swamp
// around it (it spares the building's own land, but nothing more can grow
// there, and walkers that step in drown); otherwise move our beacon to our
// building nearest to it, so our people mass at the front.
fromEvent(god, 'tick')
    .pipe(
        filter(({ tick }) => (tick + god.tribe + STRIKE_PHASE) % STRIKE_EVERY === 0),
        filter(() => god.random() < POWER_USE * AGGRESSION),
        map(() => enemyPrize()),
        filter((prize) => prize !== null),
    )
    .subscribe((prize) => {
        if (canAfford('earthquake')) {
            god.cast('earthquake', prize.tx, prize.ty);
            god.log(`earthquake on the enemy at (${prize.tx}, ${prize.ty})`);
            return;
        }
        const mine = god.myBuildings();
        if (canAfford('swamp')) {
            const spot = swampSpot(prize, mine);
            if (god.cast('swamp', spot.tx, spot.ty).ok) {
                god.log(`swamp around the enemy at (${prize.tx}, ${prize.ty})`);
                return;
            }
        }
        if (mine.length === 0 || !canAfford('beacon')) return;
        const front = mine.reduce((best, b) => (tiles(b, prize) < tiles(best, prize) ? b : best));
        if (god.cast('beacon', front.tx, front.ty).ok) {
            god.log(`massing at (${front.tx}, ${front.ty}) to face the enemy`);
        }
    });

// --- War ----------------------------------------------------------------------

// People in our buildings and walking about. We only see the enemy's buildings,
// so the enemy is counted by the people in them.
const ourPeople = () => god.myBuildings().reduce((n, b) => n + b.population, 0) + god.myWalkers().length;
const theirPeople = () => god.enemyBuildings().reduce((n, b) => n + b.population, 0);

// Read the war: hold back while behind, go all out once ahead. It decides from
// what it sees now, so it carries on the same after a saved game is loaded.
fromEvent(god, 'tick')
    .pipe(filter(({ tick }) => (tick + god.tribe + POLICY_PHASE) % POLICY_EVERY === 0))
    .subscribe(() => {
        const ahead = ourPeople() >= theirPeople() * AHEAD_BY;
        const want = ahead ? ALL_OUT : HOLD_BACK;
        const now = god.policy;
        if (now.raidAfter === want.raidAfter && now.raidRange === want.raidRange) return;
        if (god.setPolicy(want).ok) god.log(ahead ? 'we outnumber them: all out' : 'we are behind: holding back');
    });

// Attack: every ORDER_EVERY ticks, send one strong homeless walker against the
// nearest enemy building it can beat (more strength than the building has people).
fromEvent(god, 'tick')
    .pipe(
        filter(({ tick }) => (tick + god.tribe) % ORDER_EVERY === 0),
        filter(() => god.mana >= ORDER_ABOVE),
    )
    .subscribe(() => {
        const targets = god.enemyBuildings();
        if (targets.length === 0) return;
        const free = god.myWalkers()
            .filter((w) => !w.ordered && w.homelessTicks >= MIN_HOMELESS)
            .sort((a, b) => b.strength - a.strength);
        for (const walker of free) {
            const here = { tx: walker.tileX, ty: walker.tileY };
            const beatable = targets.filter((b) => b.population < walker.strength && tiles(b, here) <= ORDER_RANGE);
            if (beatable.length === 0) continue;
            const target = beatable.reduce((best, b) => (tiles(b, here) < tiles(best, here) ? b : best));
            if (god.order(walker, target.tx, target.ty).ok) {
                god.log(`walker ${walker.id} (${walker.strength}) marches on (${target.tx}, ${target.ty})`);
            }
            return; // one order per decision
        }
    });
