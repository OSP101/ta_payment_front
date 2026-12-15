// AbortSignal.timeout/any are unavailable in older mobile Safari versions.
// Use the widely supported controller so requests still reach the server.
const expired = new WeakSet<AbortSignal>();

// Some browsers reject fetch with AbortError even when abort(reason) supplies
// TimeoutError. Track our own deadlines independently of the browser's reason.
export function requestFailure(error: unknown, signal?: AbortSignal | null): unknown {
  return signal && expired.has(signal)
    ? new DOMException("Request timed out", "TimeoutError")
    : error;
}

export function requestTimeout(ms: number, parent?: AbortSignal | null) {
  const controller = new AbortController();
  let timedOut = false;
  const cancel = () => controller.abort(parent?.reason);
  if (parent?.aborted) cancel();
  else parent?.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(() => {
    if (controller.signal.aborted) return;
    timedOut = true;
    expired.add(controller.signal);
    controller.abort(new DOMException("Request timed out", "TimeoutError"));
  }, ms);
  return {
    signal: controller.signal,
    timedOut: () => timedOut,
    dispose() {
      clearTimeout(timer);
      parent?.removeEventListener("abort", cancel);
    },
  };
}
