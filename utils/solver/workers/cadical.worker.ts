// Worker entry. Built into public/solver/ by scripts/build-solver.mjs; the app
// never imports this file.
import { cadicalBackend } from '../backends/cadical';
import { serve } from '../serve';

serve(cadicalBackend(new URL('./cadical.wasm', self.location.href).href), {
  post: (m) => (self as any).postMessage(m),
  listen: (f) => (self.onmessage = (e: MessageEvent) => f(e.data)),
});
