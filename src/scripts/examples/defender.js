// Defender (RxJS): when one of your buildings is attacked, plant your beacon
// on it so your people rally there to fight back.

const { fromEvent, filter } = rx;

const BEACON_COST = 20;
const COOLDOWN = 100; // ticks between rallies (10 ticks = 1 second)

let lastRally = -Infinity;

fromEvent(god, 'buildingAttacked')
    .pipe(
        // Time is counted in ticks, never milliseconds, so games replay exactly.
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
