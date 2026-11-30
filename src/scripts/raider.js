// ============================================================================
// Raider: a builder that sends its people to take your towns.
//
// It grows its settlements the way the builder does (see builder.js), only a
// little faster, and it fights. It tells its people to raid sooner and
// further, sends its strongest homeless walkers against enemy buildings they
// can beat (god.order), rallies to its buildings under attack, and strikes
// at the enemy more often.
//
// It runs with two names in scope:
//   god - your tribe's god: events, views of the world, and actions
//   rx  - the RxJS library (optional; plain god.on(...) callbacks work too)
// ============================================================================

// --- Persona: tweak these to change how this god plays ----------------------
const THINK_EVERY = 6;    // ticks between decisions (10 ticks = 1 second)
const MANA_RESERVE = 10;  // mana always kept in hand, never spent
const MAX_COST = 8;       // most mana spent on a single edit
const GROW_WEIGHT = 1;    // how much it values growing its buildings...
const SETTLE_WEIGHT = 0.6; // ...versus flattening land so walkers can settle
const LOOK_AT = 5;        // buildings and walkers considered per decision
const POWER_USE = 0.4;    // 0 = never casts powers, 1 = casts whenever it can
const AGGRESSION = 0.4;   // 0 = only defends, 1 = strikes at every chance
const STRIKE_EVERY = 40;  // ticks between thinking about a strike
const RALLY_COOLDOWN = 60; // ticks between rallies to buildings under attack
const RAID_AFTER = 40;    // ticks a homeless walker looks for a home before raiding
const RAID_RANGE = 14;    // tiles raiders look for enemy buildings by themselves
const ORDER_EVERY = 20;   // ticks between sending a walker to attack
const ORDER_RANGE = 28;   // furthest enemy building it sends a walker to, in tiles
const MIN_HOMELESS = 20;  // leave walkers that just left home time to settle
const ORDER_ABOVE = 200;  // only sends walkers to attack with this much mana: earthquakes come first

const COSTS = { beacon: 20, earthquake: 120, order: 5 };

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

// Strike: every STRIKE_EVERY ticks, with a chance set by the persona, go after
// the enemy's prize. An earthquake if we can afford one; otherwise move our
// beacon to our building nearest to it, so our people mass at the front.
fromEvent(god, 'tick')
    .pipe(
        filter(({ tick }) => (tick + god.tribe) % STRIKE_EVERY === 0),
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
        if (mine.length === 0 || !canAfford('beacon')) return;
        const front = mine.reduce((best, b) => (tiles(b, prize) < tiles(best, prize) ? b : best));
        if (god.cast('beacon', front.tx, front.ty).ok) {
            god.log(`massing at (${front.tx}, ${front.ty}) to face the enemy`);
        }
    });

// --- War ----------------------------------------------------------------------

// Raid-happy people: set once, on the first tick we play.
god.once('tick', () => god.setPolicy({ raidAfter: RAID_AFTER, raidRange: RAID_RANGE }));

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
