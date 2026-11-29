// Runs inside the worker. The worker entry picks the backend.
import type { Backend } from './backends/types';
import { analyze } from './engine';

export function serve(backend: Backend, port: { post(m: unknown): void; listen(f: (m: any) => void): void }) {
  port.listen(async ({ pattern, timeLimitMs }) => {
    try {
      const result = await analyze(pattern, backend, Date.now() + timeLimitMs, (partial) =>
        port.post({ type: 'invalid', result: partial }),
      );
      port.post({ type: 'done', result });
    } catch (error) {
      port.post({ type: 'error', message: String(error) });
    }
  });
  // load the solver before the clock starts
  Promise.resolve(backend.create()).then(
    (s) => {
      s.dispose();
      port.post({ type: 'ready' });
    },
    (error) => port.post({ type: 'error', message: String(error) }),
  );
}
