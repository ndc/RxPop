// ============================================================================
// Builder: a patient god that grows its settlements.
//
// This is the computer rival's whole brain, written as a god script with the
// same API you can use. It runs with two names in scope:
//   god - your tribe's god: events, views of the world, and actions
//   rx  - the RxJS library (optional; plain god.on(...) callbacks work too)
//
// Every second it looks at a few of its buildings and walkers, finds edits
// that would flatten land for them, and makes the one that does the most good
// for the least mana.
// ============================================================================

// --- Persona: tweak these to change how this god plays ----------------------
const THINK_EVERY = 10;   // ticks between decisions (10 ticks = 1 second)
const MANA_RESERVE = 10;  // mana always kept in hand, never spent
const MAX_COST = 8;       // most mana spent on a single edit
const GROW_WEIGHT = 1;    // how much it values growing its buildings...
const SETTLE_WEIGHT = 0.6; // ...versus flattening land so walkers can settle
const LOOK_AT = 4;        // buildings and walkers considered per decision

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
