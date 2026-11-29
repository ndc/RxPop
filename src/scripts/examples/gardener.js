// Gardener (plain JavaScript, no RxJS): every 2 seconds, make the cheapest
// edit that helps your smallest building grow.

const EVERY = 20;   // ticks between edits (10 ticks = 1 second)
const RESERVE = 5;  // mana always kept in hand
const MAX_COST = 10;

god.on('tick', ({ tick }) => {
    if (tick % EVERY !== 0) return;
    const budget = Math.min(god.mana - RESERVE, MAX_COST);
    if (budget < 1) return;

    // Smallest buildings first.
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
