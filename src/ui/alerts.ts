import type { GameEvent } from '../sim/world';
import type { TribeId } from '../sim/tribe';
import type { PowerKind } from '../sim/powers';

export type AlertTone = 'bad' | 'good' | 'info';

const RIVAL_POWER_TEXT: Record<PowerKind, string> = {
    beacon: 'The rival planted a beacon',
    earthquake: 'The rival caused an earthquake!',
    swamp: 'The rival made a swamp',
    flood: 'The rival flooded the land!',
};

export interface Alert {
    /** Alerts with the same key close together in time are merged (shown as "×2"...). */
    key: string;
    text: string;
    tone: AlertTone;
    tx: number;
    ty: number;
}

/** Which alerts the viewer should get for one tick's events. Pure, so it is easy to test. */
export function alertsFor(events: readonly GameEvent[], viewer: TribeId): Alert[] {
    const alerts: Alert[] = [];
    for (const e of events) {
        if (e.kind === 'raid') {
            const area = `${e.tx >> 2},${e.ty >> 2}`;
            if (e.defender === viewer) {
                const text = e.result === 'captured' ? 'Your building was captured!'
                    : e.result === 'razed' ? 'Your building was destroyed'
                    : 'Raiders are attacking your building';
                alerts.push({ key: `lost:${e.result}:${area}`, text, tone: 'bad', tx: e.tx, ty: e.ty });
            } else if (e.attacker === viewer && e.result !== 'repelled') {
                const text = e.result === 'captured' ? 'You captured a rival building' : 'Your raiders razed a rival building';
                alerts.push({ key: `won:${e.result}:${area}`, text, tone: 'good', tx: e.tx, ty: e.ty });
            }
        } else if (e.kind === 'power' && e.tribe !== viewer) {
            alerts.push({
                key: `power:${e.tribe}:${e.power}`,
                text: RIVAL_POWER_TEXT[e.power],
                tone: e.power === 'beacon' ? 'info' : 'bad',
                tx: e.tx,
                ty: e.ty,
            });
        }
    }
    return alerts;
}

/** How long an alert stays up, and how long repeats keep merging into it (ms). */
const ALERT_LIFETIME_MS = 7000;
const MAX_ALERTS = 5;

interface Shown {
    alert: Alert;
    element: HTMLElement;
    count: number;
    shownAt: number;
}

/**
 * A short stack of messages in the top-right corner. Clicking one calls
 * `onFocus` with its location so the camera can jump there. Repeats of the
 * same alert are merged and keep it up longer instead of flooding the stack.
 */
export class AlertFeed {
    private readonly root: HTMLElement;
    private readonly shown: Shown[] = [];

    constructor(
        private readonly onFocus: (tx: number, ty: number) => void,
        parent: HTMLElement = document.body,
    ) {
        this.root = document.createElement('div');
        this.root.className = 'alerts';
        parent.appendChild(this.root);
    }

    push(alert: Alert, now: number): void {
        const existing = this.shown.find((s) => s.alert.key === alert.key);
        if (existing) {
            existing.count++;
            existing.shownAt = now;
            existing.alert = alert; // jump to the latest location
            this.render(existing);
            return;
        }
        if (this.shown.length >= MAX_ALERTS) this.remove(this.shown[0]);

        const element = document.createElement('button');
        element.type = 'button';
        element.className = `alert alert-${alert.tone}`;
        const entry: Shown = { alert, element, count: 1, shownAt: now };
        element.addEventListener('click', () => this.onFocus(entry.alert.tx, entry.alert.ty));
        this.root.appendChild(element);
        this.shown.push(entry);
        this.render(entry);
    }

    /** Fade out and drop old alerts. `now` in ms. */
    update(now: number): void {
        for (const s of [...this.shown]) {
            const age = now - s.shownAt;
            s.element.style.opacity = String(Math.min(1, (ALERT_LIFETIME_MS - age) / 1000));
            if (age >= ALERT_LIFETIME_MS) this.remove(s);
        }
    }

    private render(s: Shown): void {
        s.element.textContent = s.count > 1 ? `${s.alert.text} ×${s.count}` : s.alert.text;
        s.element.title = 'Click to look';
    }

    private remove(s: Shown): void {
        s.element.remove();
        this.shown.splice(this.shown.indexOf(s), 1);
    }
}
