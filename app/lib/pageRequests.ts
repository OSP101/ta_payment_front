// Release abandoned page reads on navigation. Writes and uploads must finish.
let pathname = "";
const reads = new Set<AbortController>();

export class ObsoleteReadError extends Error {
  constructor() {
    super("Page read cancelled after navigation");
    this.name = "AbortError";
  }
}

export function syncPageRequests(nextPath: string) {
  if (nextPath === pathname) return;
  pathname = nextPath;
  for (const controller of reads) controller.abort(new ObsoleteReadError());
  reads.clear();
}

export function startPageRead(method = "GET", parent?: AbortSignal | null) {
  if (typeof window === "undefined" || !["GET", "HEAD"].includes(method.toUpperCase())) return null;
  syncPageRequests(window.location.pathname);
  const controller = new AbortController();
  const cancel = () => controller.abort(parent?.reason);
  if (parent?.aborted) cancel();
  else parent?.addEventListener("abort", cancel, { once: true });
  reads.add(controller);
  return {
    signal: controller.signal,
    dispose() {
      reads.delete(controller);
      parent?.removeEventListener("abort", cancel);
    },
  };
}
