import type { GodApi } from './godApi';

/**
 * The `god` a script sees: a frozen plain object with only the documented
 * members (see docs/scripting.md), each forwarding to the real GodApi.
 *
 * Scripts never get the GodApi itself: its fields (the World it plays in) are
 * private only to TypeScript, and its host-side methods (`dispatch`,
 * `onError`, `removeAllListeners`) are not for scripts. Through the facade a
 * script reaches nothing but copies and charged actions.
 *
 * It keeps `on` / `off`, so RxJS's `fromEvent(god, name)` still works.
 */
export type GodFacade = Readonly<Pick<GodApi,
    | 'on' | 'off' | 'once'
    | 'tribe' | 'mana' | 'tick' | 'mapSize' | 'beacon' | 'policy'
    | 'myBuildings' | 'enemyBuildings' | 'myWalkers'
    | 'heightAt' | 'isSwamp' | 'buildingLevelAt'
    | 'levellingCandidates' | 'settlingCandidates'
    | 'raise' | 'lower' | 'levelTowards' | 'cast' | 'removeBeacon' | 'order' | 'dismiss' | 'setPolicy'
    | 'random' | 'log'
>>;

export function createGodFacade(api: GodApi): GodFacade {
    const facade: GodFacade = {
        on: (event, handler) => api.on(event, handler),
        off: (event, handler) => api.off(event, handler),
        once: (event, handler) => api.once(event, handler),

        tribe: api.tribe,
        get mana() { return api.mana; },
        get tick() { return api.tick; },
        get mapSize() { return api.mapSize; },
        get beacon() { return api.beacon; },
        get policy() { return api.policy; },

        myBuildings: () => api.myBuildings(),
        enemyBuildings: () => api.enemyBuildings(),
        myWalkers: () => api.myWalkers(),
        heightAt: (x, y) => api.heightAt(x, y),
        isSwamp: (tx, ty) => api.isSwamp(tx, ty),
        buildingLevelAt: (tx, ty) => api.buildingLevelAt(tx, ty),
        levellingCandidates: (building, maxCost) => api.levellingCandidates(building, maxCost),
        settlingCandidates: (walker, maxCost) => api.settlingCandidates(walker, maxCost),

        raise: (x, y) => api.raise(x, y),
        lower: (x, y) => api.lower(x, y),
        levelTowards: (x, y, h) => api.levelTowards(x, y, h),
        cast: (power, tx, ty) => api.cast(power, tx, ty),
        removeBeacon: () => api.removeBeacon(),
        order: (walker, tx, ty) => api.order(walker, tx, ty),
        dismiss: (walker) => api.dismiss(walker),
        setPolicy: (changes) => api.setPolicy(changes),

        random: () => api.random(),
        log: (...parts) => api.log(...parts),
    };
    return Object.freeze(facade);
}
