// A god script's sandbox: a Web Worker with no page, no DOM and no storage.
// It runs one script (see sandbox.ts); the game talks to it with the messages
// in protocol.ts and replays what the script did on the real world.
import * as rx from 'rxjs';
import { createSandbox } from './sandbox';
import { lockDown } from './lockdown';
import { READY, type ToSandbox } from './protocol';

interface WorkerScope {
    postMessage(message: unknown): void;
    addEventListener(type: 'message', listener: (event: MessageEvent<ToSandbox>) => void): void;
}

// Take what the sandbox itself needs, then lock the worker down before any
// script runs: scripts can't reach the network, storage or this channel.
const scope = self as unknown as WorkerScope;
const post = scope.postMessage.bind(scope);
let handle: (message: ToSandbox) => void = () => {};
scope.addEventListener('message', (event) => handle(event.data));
const compile = lockDown(self);
handle = createSandbox(rx, (message) => post(message), compile);
post(READY);
