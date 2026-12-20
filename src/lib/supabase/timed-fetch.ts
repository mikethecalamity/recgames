/**
 * fetch that gives up after `ms`, so a stalled Supabase answers with an error in seconds
 * instead of holding a page (and a server function) open for minutes.
 */
export function timedFetch(ms: number): typeof fetch {
  return (input, init) => {
    const timeout = AbortSignal.timeout(ms);
    const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
    return fetch(input, { ...init, signal });
  };
}

/** How long a Supabase call may take on the server before it's treated as failed */
export const SUPABASE_TIMEOUT_MS = 10_000;
