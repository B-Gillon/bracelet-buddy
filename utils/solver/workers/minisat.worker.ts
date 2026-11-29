// FALLBACK worker entry, not built by default (see ../README.md).
import { minisatBackend } from '../backends/minisat';
import { serve } from '../serve';

serve(minisatBackend, {
  post: (m) => (self as any).postMessage(m),
  listen: (f) => (self.onmessage = (e: MessageEvent) => f(e.data)),
});
