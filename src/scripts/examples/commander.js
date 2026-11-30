// Commander: your clicks steer your script. Shift+click a tile to send your
// strongest free walker there; Shift+right-click to call every order off; press
// C over the map to switch between raiding far and holding back.
const RAIDING_FAR = 20;
const HOLDING = 0;

god.on('command', ({ name, tx, ty }) => {
    if (name === 'click') {
        const free = god.myWalkers().filter((w) => !w.ordered);
        if (free.length === 0) return god.log('no free walker to send');
        const strongest = free.reduce((best, w) => (w.strength > best.strength ? w : best));
        const sent = god.order(strongest, tx, ty);
        god.log(sent.ok ? `walker ${strongest.id} (${strongest.strength}) to (${tx}, ${ty})` : `can't send there: ${sent.reason}`);
    } else if (name === 'rightClick') {
        // Up to 3 actions a tick: dismiss what we can now, the rest next time.
        for (const w of god.myWalkers().filter((w) => w.ordered)) {
            if (!god.dismiss(w).ok) break;
        }
        god.log('orders called off');
    } else if (name === 'key') {
        const holding = god.policy.raidRange === HOLDING;
        god.setPolicy({ raidRange: holding ? RAIDING_FAR : HOLDING });
        god.log(holding ? 'raid far and wide' : 'hold back: no raids');
    }
});
