// Runs the solver on its own thread, as the browser runs it in a web worker, so
// a crash or a hang cannot take the test run down with it.
import { parentPort, workerData } from 'node:worker_threads';
import { watchMemory } from './memory.mjs';

const memory = watchMemory();
const { serve, cadicalBackend } = await import(workerData.bundle);
serve(cadicalBackend(), {
  // memory is reported ahead of each answer, because the thread is stopped after it
  post: (message) => {
    if (message.type === 'invalid' || message.type === 'done') parentPort.postMessage({ type: 'memory', ...memory() });
    parentPort.postMessage(message);
  },
  listen: (handler) => parentPort.on('message', handler),
});
