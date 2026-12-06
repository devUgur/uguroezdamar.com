import type { SqlPort, SqlStatement } from "../../apps/api/src/platform/ports.ts";

/**
 * Counts the queries a SQL port runs, as D1 counts them against its limit per call of the Worker (H2): each `first`,
 * `all` and `run` is one, a batch is one however many statements it holds. The port is changed in place, so the
 * extras of an adapter (PGlite's handle, the readiness promise) stay where tests expect them.
 */
export function countQueries<T extends SqlPort>(port: T): T & { queries: { count(): number; reset(): void } } {
  let count = 0;
  const prepare = port.prepare.bind(port);
  const batch = port.batch.bind(port);
  const original = new WeakMap<SqlStatement, SqlStatement>();
  const wrap = (statement: SqlStatement): SqlStatement => {
    const wrapped: SqlStatement = {
      ...statement,
      bind: (...values: unknown[]) => wrap(statement.bind(...values)),
      first: (column?: string) => {
        count += 1;
        return statement.first(column);
      },
      all: () => {
        count += 1;
        return statement.all();
      },
      run: () => {
        count += 1;
        return statement.run();
      },
    } as SqlStatement;
    original.set(wrapped, statement);
    return wrapped;
  };
  port.prepare = (query: string) => wrap(prepare(query));
  port.batch = (statements: SqlStatement[]) => {
    count += 1;
    return batch(statements.map((statement) => original.get(statement) ?? statement));
  };
  return Object.assign(port, { queries: { count: () => count, reset: () => void (count = 0) } });
}
