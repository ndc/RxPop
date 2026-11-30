// Raider: send a strong homeless walker to capture a weaker enemy building,
// even one too far away for walkers to raid by themselves.
const EVERY = 20;        // ticks between decisions (10 ticks = 1 second)
const ORDER_COST = 5;    // mana per order
const RESERVE = 20;      // mana always kept in hand, e.g. for the beacon
const MIN_HOMELESS = 30; // leave walkers that just left home time to settle

god.on('tick', ({ tick }) => {
    if (tick % EVERY !== 0 || god.mana < RESERVE + ORDER_COST) return;
    const targets = god.enemyBuildings();
    if (targets.length === 0) return;

    for (const walker of god.myWalkers()) {
        if (walker.ordered || walker.homelessTicks < MIN_HOMELESS) continue;
        // The nearest enemy building it can beat (diagonal steps count as one).
        const distance = (b) => Math.max(Math.abs(b.tx - walker.tileX), Math.abs(b.ty - walker.tileY));
        const beatable = targets.filter((b) => b.population < walker.strength);
        if (beatable.length === 0) continue;
        const target = beatable.reduce((best, b) => (distance(b) < distance(best) ? b : best));
        if (god.order(walker, target.tx, target.ty).ok) {
            god.log(`walker ${walker.id} (${walker.strength}) marches on (${target.tx}, ${target.ty})`);
        }
        return; // one order per decision
    }
});
