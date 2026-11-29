import { SLOT_COUNT, SaveSlots, describeSlot } from '../save/slots';

/**
 * A small panel for saving the current game into one of the slots. Each slot
 * shows what it holds now, so you can see what you would overwrite.
 */
export class SaveDialog {
    private readonly root: HTMLElement;
    private readonly list: HTMLElement;
    private readonly status: HTMLElement;

    constructor(
        private readonly onSave: (slot: number) => boolean,
        private readonly slots = new SaveSlots(),
        parent: HTMLElement = document.body,
    ) {
        this.root = document.createElement('div');
        this.root.className = 'save-dialog';
        this.root.hidden = true;
        this.root.innerHTML = `
            <div class="save-card" role="dialog" aria-label="Save game">
                <div class="save-head"><strong>Save game</strong>
                    <button type="button" data-id="close" class="save-close" title="Close">✕</button></div>
                <div data-id="list" class="save-list"></div>
                <div data-id="status" class="save-status"></div>
            </div>`;
        parent.appendChild(this.root);
        this.list = this.root.querySelector('[data-id="list"]') as HTMLElement;
        this.status = this.root.querySelector('[data-id="status"]') as HTMLElement;
        this.root.querySelector('[data-id="close"]')!.addEventListener('click', () => this.close());
        // Clicking the dimmed background closes it too.
        this.root.addEventListener('click', (e) => { if (e.target === this.root) this.close(); });
    }

    get isOpen(): boolean {
        return !this.root.hidden;
    }

    open(): void {
        this.status.textContent = '';
        this.render();
        this.root.hidden = false;
    }

    close(): void {
        this.root.hidden = true;
    }

    private render(): void {
        const summaries = this.slots.list();
        this.list.innerHTML = '';
        for (let slot = 1; slot <= SLOT_COUNT; slot++) {
            const summary = summaries[slot - 1];
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'save-slot';
            button.innerHTML = `<b>Slot ${slot}</b><span>${summary ? describeSlot(summary) : 'Empty'}</span>`;
            button.addEventListener('click', () => {
                const ok = this.onSave(slot);
                this.status.textContent = ok ? `Saved to slot ${slot}.` : 'Could not save (browser storage is full or blocked).';
                this.render();
            });
            this.list.appendChild(button);
        }
    }
}
