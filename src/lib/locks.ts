/** Serialises async work per key so two requests for the same project cannot interleave. */
const g = globalThis as unknown as { __frameflowLocks?: Map<string, Promise<void>> };
const chains = (g.__frameflowLocks ??= new Map<string, Promise<void>>());

export async function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = chains.get(key) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const tail = prev.then(() => gate);
  chains.set(key, tail);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (chains.get(key) === tail) chains.delete(key);
  }
}
