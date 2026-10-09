/**
 * P2-042f item 5: per-connection transaction scope.
 *
 * sql.js and PGlite each have exactly one connection. Before this, `transaction()` set a
 * client-wide `inTx` flag, so while one request's transaction was open any other request's
 * statements ran on the same connection (seeing and joining the uncommitted work and being
 * rolled back with it), and another request's `transaction()` call was treated as "nested"
 * and silently joined the open transaction.
 *
 * TxScope fixes that inside the adapter, without touching call sites:
 *  - "inside a transaction" is tracked per async call chain (AsyncLocalStorage), not per client;
 *  - single-connection drivers serialize: a transaction holds the connection lock until
 *    COMMIT/ROLLBACK, and statements from outside that call chain wait for it;
 *  - nested `transaction()` calls from within the same call chain still join the outer one.
 */
import { AsyncLocalStorage } from 'node:async_hooks';

export interface TxFrame<C = unknown> {
  /** Driver-specific handle for the open transaction (pg: the checked-out PoolClient). */
  conn: C;
}

export class TxScope<C = unknown> {
  private readonly als = new AsyncLocalStorage<TxFrame<C>>();
  private tail: Promise<void> = Promise.resolve();

  /** The open transaction frame for the current call chain, if any. */
  frame(): TxFrame<C> | undefined {
    return this.als.getStore();
  }

  inTx(): boolean {
    return this.als.getStore() !== undefined;
  }

  /** Run `fn` with this call chain marked as inside the given transaction frame. */
  within<T>(frame: TxFrame<C>, fn: () => Promise<T>): Promise<T> {
    return this.als.run(frame, fn);
  }

  /**
   * Run `fn` holding the connection lock (FIFO). Callers already inside a transaction on this
   * scope must not call this (they already hold the lock); the adapters check `inTx()` first.
   */
  async exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const prev = this.tail;
    let release!: () => void;
    this.tail = new Promise<void>((resolve) => {
      release = resolve;
    });
    try {
      await prev;
      return await fn();
    } finally {
      release();
    }
  }
}
