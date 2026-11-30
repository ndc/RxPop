// A god script's sandbox: a Web Worker with no page, no DOM and no storage.
// It runs one script (see sandbox.ts); the game talks to it with the messages
// in protocol.ts and replays what the script did on the real world.
import * as rx from 'rxjs';
import { createSandbox } from './sandbox';
import { READY, type ToSandbox } from './protocol';

interface WorkerScope {
    postMessage(message: unknown): void;
    onmessage: ((event: MessageEvent<ToSandbox>) => void) | null;
}

const scope = self as unknown as WorkerScope;
const post = scope.postMessage.bind(scope);
const handle = createSandbox(rx, (message) => post(message));
scope.onmessage = (event) => handle(event.data);
post(READY);
