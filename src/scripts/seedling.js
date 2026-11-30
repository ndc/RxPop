// ============================================================================
// Seedling: a gentle god, the easiest rival.
//
// It tends its land slowly and makes small edits, and it keeps a large mana
// reserve it never touches. It casts no powers at all, and it tells its people
// to stay home: they wait a long time before raiding, and only raid close by.
//
// Like every rival, it is a god script with the same API you can use:
//   god - your tribe's god: events, views of the world, and actions
//   rx  - the RxJS library (this one doesn't need it)
// ============================================================================

// --- Persona: tweak these to change how this god plays ----------------------
const THINK_EVERY = 30;   // ticks between decisions (10 ticks = 1 second)
const MANA_RESERVE = 30;  // mana always kept in hand, never spent
const MAX_COST = 3;       // most mana spent on a single edit
const SETTLE_WEIGHT = 0.6; // how much it values flattening land for walkers vs growing a building
const LOOK_AT = 2;        // buildings and walkers considered per decision
const RAID_AFTER = 300;   // ticks a homeless walker looks for a home before raiding
const RAID_RANGE = 4;     // tiles raiders look for enemy buildings

// Pick up to `n` items at random, with the game's seeded generator.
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

// The best edit we can afford: more room to grow and a lower cost are better.
function bestEdit(budget) {
    let best = null;
    const consider = (edit, value) => {
        const score = value / edit.cost;
        if (!best || score > best.score) best = { ...edit, score };
    };
    for (const building of sample(god.myBuildings(), LOOK_AT)) {
        for (const edit of god.levellingCandidates(building, budget)) consider(edit, edit.room);
    }
    for (const walker of sample(god.myWalkers(), LOOK_AT)) {
        for (const edit of god.settlingCandidates(walker, budget)) consider(edit, SETTLE_WEIGHT);
    }
    return best;
}

// A timid people: set once, on the first tick we play.
god.once('tick', () => god.setPolicy({ raidAfter: RAID_AFTER, raidRange: RAID_RANGE }));

// Every THINK_EVERY ticks, make the best small edit we can afford.
god.on('tick', ({ tick }) => {
    if ((tick + god.tribe) % THINK_EVERY !== 0) return;
    const budget = Math.min(god.mana - MANA_RESERVE, MAX_COST);
    if (budget < 1) return;
    const edit = bestEdit(budget);
    if (!edit) return;
    if (edit.action === 'raise') god.raise(edit.x, edit.y);
    else god.lower(edit.x, edit.y);
});
