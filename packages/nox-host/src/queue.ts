/**
 * A write queue: operations run one after another in the order they were
 * queued, and one that fails neither blocks nor fails the ones behind it.
 */
export type WriteQueue = <T>(operation: () => Promise<T>) => Promise<T>;

export function createWriteQueue(): WriteQueue {
  let operations: Promise<unknown> = Promise.resolve();
  return <T>(operation: () => Promise<T>) => {
    const pending = operations.then(operation);
    operations = pending.then(
      () => {},
      () => {},
    );
    return pending;
  };
}
