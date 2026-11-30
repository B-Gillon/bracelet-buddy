// Runs the solver on its own thread, as the browser runs it in a web worker, so
// a crash or a hang cannot take the test run down with it.
import { parentPort, workerData } from 'node:worker_threads';

const { serve, cadicalBackend } = await import(workerData.bundle);
serve(cadicalBackend(), {
  post: (message) => parentPort.postMessage(message),
  listen: (handler) => parentPort.on('message', handler),
});
