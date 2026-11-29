/**
 * A tiny typed event emitter with no dependencies.
 *
 * It is deliberately shaped like jQuery/Node emitters (`on` / `off`), which is
 * what RxJS's `fromEvent(target, name)` looks for, so a script can stay with
 * plain callbacks or opt into RxJS:
 *
 *   god.on('tick', ({ tick }) => ...);                    // plain
 *   fromEvent(god, 'tick').pipe(filter(...)).subscribe()  // RxJS
 */

export type Handler<T> = (payload: T) => void;

export class GodEmitter<Events extends object> {
    private readonly handlers = new Map<keyof Events, Set<Handler<never>>>();

    /**
     * @param onError called when a handler throws; the other handlers still run.
     *                By default the error is rethrown after all handlers ran.
     */
    constructor(private readonly onError?: (error: unknown, event: keyof Events) => void) {}

    /** Listen for `event`. Returns a function that stops listening. */
    on<K extends keyof Events>(event: K, handler: Handler<Events[K]>): () => void {
        let set = this.handlers.get(event);
        if (!set) {
            set = new Set();
            this.handlers.set(event, set);
        }
        set.add(handler as Handler<never>);
        return () => this.off(event, handler);
    }

    /** Stop calling `handler` for `event`. Unknown handlers are ignored. */
    off<K extends keyof Events>(event: K, handler: Handler<Events[K]>): void {
        this.handlers.get(event)?.delete(handler as Handler<never>);
    }

    /** Listen for the next `event` only. Returns a function that cancels it. */
    once<K extends keyof Events>(event: K, handler: Handler<Events[K]>): () => void {
        const wrapper: Handler<Events[K]> = (payload) => {
            this.off(event, wrapper);
            handler(payload);
        };
        return this.on(event, wrapper);
    }

    listenerCount(event: keyof Events): number {
        return this.handlers.get(event)?.size ?? 0;
    }

    /**
     * Call every handler for `event` with `payload`. Handlers added or removed
     * during the emit take effect from the next emit.
     */
    emit<K extends keyof Events>(event: K, payload: Events[K]): void {
        const set = this.handlers.get(event);
        if (!set || set.size === 0) return;
        let firstError: { error: unknown } | null = null;
        for (const handler of [...set]) {
            try {
                (handler as Handler<Events[K]>)(payload);
            } catch (error) {
                if (this.onError) this.onError(error, event);
                else firstError ??= { error };
            }
        }
        if (firstError) throw firstError.error;
    }

    /** Remove every handler (e.g. when a script is stopped). */
    clear(): void {
        this.handlers.clear();
    }
}
