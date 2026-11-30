import type { ScriptState } from '../script/host';
import type { GodApi } from '../script/godApi';
import type { TribeScript } from '../script/runner';

/** localStorage key holding the player's last script. */
export const SCRIPT_STORAGE_KEY = 'godScript';
/** How often the log view is refreshed while the panel is open (ms). */
const LOG_REFRESH_MS = 250;

/**
 * A collapsible panel for scripting your own god: a code editor, Run/Stop,
 * the script's state and its log. The script runs alongside your clicks;
 * both spend the same mana. The source is kept in localStorage between visits.
 * The script runs in a sandbox (see ScriptRunner), never in this page.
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
    ) {
        this.root = document.createElement('div');
        this.root.className = 'script-panel collapsed';
        this.root.innerHTML = `
            <button type="button" class="sp-toggle" title="Script your god">⟨/⟩ Script</button>
            <div class="sp-body">
                <div class="sp-head">
                    <strong>Your god's script</strong>
                    <span class="sp-state" data-id="state">stopped</span>
                </div>
                <textarea class="sp-editor" data-id="editor" spellcheck="false" wrap="off"
                    aria-label="Script source"></textarea>
                <div class="sp-actions">
                    <button type="button" data-id="run">Run</button>
                    <button type="button" data-id="stop">Stop</button>
                    <button type="button" data-id="example" class="sp-quiet">Load example</button>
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

        this.editor.value = loadSource() ?? exampleSource;
        this.editor.addEventListener('input', () => saveSource(this.editor.value));
        // Tab inserts spaces instead of leaving the editor.
        this.editor.addEventListener('keydown', (e) => {
            if (e.key !== 'Tab') return;
            e.preventDefault();
            this.editor.setRangeText('    ', this.editor.selectionStart, this.editor.selectionEnd, 'end');
            saveSource(this.editor.value);
        });

        this.root.querySelector('.sp-toggle')!.addEventListener('click', () => this.root.classList.toggle('collapsed'));
        this.runButton.addEventListener('click', () => this.run());
        this.stopButton.addEventListener('click', () => this.stop());
        find('example').addEventListener('click', () => {
            this.editor.value = exampleSource;
            saveSource(exampleSource);
        });
        this.showState('stopped');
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

function loadSource(): string | null {
    try {
        return localStorage.getItem(SCRIPT_STORAGE_KEY);
    } catch {
        return null; // storage blocked: start from the example
    }
}

function saveSource(source: string): void {
    try {
        localStorage.setItem(SCRIPT_STORAGE_KEY, source);
    } catch {
        // storage blocked: the script just isn't remembered
    }
}
