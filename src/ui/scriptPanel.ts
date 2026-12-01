import type { ScriptState } from '../script/host';
import type { GodApi } from '../script/godApi';
import type { TribeScript } from '../script/runner';

/** localStorage key holding the player's last script. */
export const SCRIPT_STORAGE_KEY = 'godScript';
/** How often the log view is refreshed while the panel is open (ms). */
const LOG_REFRESH_MS = 250;

/** How one script panel looks and keeps its source. The defaults are your own god's panel. */
export interface ScriptPanelOptions {
    /** Text of the button that opens and closes the panel. */
    toggleLabel?: string;
    title?: string;
    /** localStorage key the source is kept under, or null to keep nothing. */
    storageKey?: string | null;
    /** What the editor starts with, instead of the kept source or the example. */
    initialSource?: string;
    /** Text of the button that puts `exampleSource` back in the editor. */
    exampleLabel?: string;
    /** Called when the panel is opened (e.g. to close another one). */
    onOpen?: () => void;
}

/**
 * A collapsible panel for scripting a god: a code editor, Run/Stop, the
 * script's state and its log. Your own god's script runs alongside your
 * clicks; both spend the same mana. The source is kept in localStorage
 * between visits. The rival's god gets the same panel (see Game), so you can
 * watch its log and change how it plays. A script runs in a sandbox (see
 * ScriptRunner), never in this page.
 */
export class ScriptPanel {
    private readonly root: HTMLElement;
    private readonly editor: HTMLTextAreaElement;
    private readonly runButton: HTMLButtonElement;
    private readonly stopButton: HTMLButtonElement;
    private readonly stateLabel: HTMLElement;
    private readonly logView: HTMLElement;
    /** Bumped on every Run and Stop, so a slow start can't overwrite a later state. */
    private generation = 0;
    private shownLogLines = -1;
    private shownLastLine = '';
    private lastRefresh = -Infinity;

    constructor(
        private readonly god: GodApi,
        private readonly script: TribeScript,
        exampleSource: string,
        parent: HTMLElement = document.body,
        options: ScriptPanelOptions = {},
    ) {
        const storageKey = options.storageKey === undefined ? SCRIPT_STORAGE_KEY : options.storageKey;
        this.root = document.createElement('div');
        this.root.className = 'script-panel collapsed';
        this.root.innerHTML = `
            <button type="button" class="sp-toggle" title="${options.title ?? 'Script your god'}">${options.toggleLabel ?? '⟨/⟩ Script'}</button>
            <div class="sp-body">
                <div class="sp-head">
                    <strong>${options.title ?? 'Your god\'s script'}</strong>
                    <span class="sp-state" data-id="state">stopped</span>
                </div>
                <textarea class="sp-editor" data-id="editor" spellcheck="false" wrap="off"
                    aria-label="Script source"></textarea>
                <div class="sp-actions">
                    <button type="button" data-id="run">Run</button>
                    <button type="button" data-id="stop">Stop</button>
                    <button type="button" data-id="example" class="sp-quiet">${options.exampleLabel ?? 'Load example'}</button>
                </div>
                <pre class="sp-log" data-id="log" aria-label="Script log"></pre>
            </div>`;
        parent.appendChild(this.root);

        const find = <T extends HTMLElement>(id: string): T => this.root.querySelector(`[data-id="${id}"]`) as T;
        this.editor = find<HTMLTextAreaElement>('editor');
        this.runButton = find<HTMLButtonElement>('run');
        this.stopButton = find<HTMLButtonElement>('stop');
        this.stateLabel = find('state');
        this.logView = find('log');

        const keep = (source: string): void => { if (storageKey) saveSource(storageKey, source); };
        this.editor.value = options.initialSource ?? (storageKey ? loadSource(storageKey) : null) ?? exampleSource;
        this.editor.addEventListener('input', () => keep(this.editor.value));
        // Tab inserts spaces instead of leaving the editor.
        this.editor.addEventListener('keydown', (e) => {
            if (e.key !== 'Tab') return;
            e.preventDefault();
            this.editor.setRangeText('    ', this.editor.selectionStart, this.editor.selectionEnd, 'end');
            keep(this.editor.value);
        });

        this.root.querySelector('.sp-toggle')!.addEventListener('click', () => {
            const opening = this.root.classList.toggle('collapsed') === false;
            if (opening) {
                this.lastRefresh = -Infinity; // show the state and log at once
                options.onOpen?.();
            }
        });
        this.runButton.addEventListener('click', () => this.run());
        this.stopButton.addEventListener('click', () => this.stop());
        find('example').addEventListener('click', () => {
            this.editor.value = exampleSource;
            keep(exampleSource);
        });
        this.showState(this.script.state);
    }

    /** Close the panel (its script keeps running). */
    collapse(): void {
        this.root.classList.add('collapsed');
    }

    /** Take the panel off the screen altogether (online games run no scripts). */
    hide(): void {
        this.collapse();
        this.root.hidden = true;
    }

    /** Start the editor's script (restarting it if one is running). */
    run(): void {
        const generation = ++this.generation;
        this.showState('starting');
        void this.script.start(this.editor.value).then((state) => {
            if (generation === this.generation) this.showState(state);
        });
    }

    stop(): void {
        this.generation++;
        this.script.stop();
        this.showState('stopped');
    }

    /** Refresh the state and log. Call every frame; it only redraws a few times a second. */
    update(now: number): void {
        if (this.root.classList.contains('collapsed') || now - this.lastRefresh < LOG_REFRESH_MS) return;
        this.lastRefresh = now;
        if (this.stateLabel.dataset.state !== 'starting') this.showState(this.script.state); // a script may fail while running
        const logs = this.god.logs;
        const last = logs[logs.length - 1] ?? '';
        if (logs.length === this.shownLogLines && last === this.shownLastLine) return;
        this.shownLogLines = logs.length;
        this.shownLastLine = last;
        this.logView.textContent = logs.slice(-60).join('\n');
        this.logView.scrollTop = this.logView.scrollHeight;
    }

    private showState(state: ScriptState | 'starting'): void {
        this.stateLabel.textContent = state;
        this.stateLabel.dataset.state = state;
        this.stopButton.disabled = state !== 'running';
        this.runButton.textContent = state === 'running' ? 'Restart' : 'Run';
    }
}

function loadSource(key: string): string | null {
    try {
        return localStorage.getItem(key);
    } catch {
        return null; // storage blocked: start from the example
    }
}

function saveSource(key: string, source: string): void {
    try {
        localStorage.setItem(key, source);
    } catch {
        // storage blocked: the script just isn't remembered
    }
}
