import type { Outcome } from '../sim/world';
import { PLAYER, type TribeId } from '../sim/tribe';

/**
 * Full-screen result card shown when the game ends: Victory, Defeat or a draw,
 * with a button to play again.
 */
export class GameOverScreen {
    private readonly root: HTMLElement;

    constructor(
        private readonly onRestart: () => void,
        parent: HTMLElement = document.body,
    ) {
        this.root = document.createElement('div');
        this.root.className = 'game-over';
        this.root.hidden = true;
        parent.appendChild(this.root);
    }

    get visible(): boolean {
        return !this.root.hidden;
    }

    /** Show the result as `you` (a tribe) see it. */
    show(outcome: Extract<Outcome, { over: true }>, survivors: number, you: TribeId = PLAYER): void {
        const won = outcome.winner === you;
        const title = outcome.winner === null ? 'Nobody survived' : won ? 'Victory' : 'Defeat';
        const detail = outcome.winner === null
            ? 'Every tribe has perished.'
            : won
                ? `Your people rule the island: ${survivors} strong.`
                : 'Your people are gone.';

        this.root.innerHTML = `
            <div class="game-over-card ${won ? 'won' : 'lost'}">
                <h1>${title}</h1>
                <p>${detail}</p>
                <button type="button">Play again</button>
            </div>`;
        this.root.querySelector('button')!.addEventListener('click', () => this.onRestart());
        this.root.hidden = false;
        this.root.querySelector('button')!.focus();
    }
}
