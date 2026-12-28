// Share in-flight reads across requests. A failed read can be retried immediately.
export function cacheCatalogRead(load, ttlMs = 60_000) {
  let current;
  const read = () => {
    if (current && Date.now() < current.expiresAt) return current.promise;
    const entry = { expiresAt: Infinity };
    entry.promise = Promise.resolve().then(load).then(
      (value) => {
        entry.expiresAt = Date.now() + ttlMs;
        return value;
      },
      (error) => {
        if (current === entry) current = undefined;
        throw error;
      }
    );
    current = entry;
    return entry.promise;
  };
  read.clear = () => { current = undefined; };
  return read;
}
