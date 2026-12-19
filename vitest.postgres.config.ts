import { defineConfig, mergeConfig } from "vitest/config";
import base from "./vitest.config.ts";

/**
 * The same tests with the agent API on Postgres (PGlite) instead of SQLite (ADR 0045, R2): `pnpm test:pg`. Only the
 * API's harness switches; everything else is unchanged. Fewer workers, since each harness boots its own Postgres.
 */
export default mergeConfig(
  base,
  defineConfig({
    test: {
      env: { API_TEST_SQL: "postgres" },
      include: ["tests/api-*.test.ts", "tests/platform-seams.test.ts", "tests/node-host.test.ts", "tests/*workflow*.test.ts", "tests/policy-engine.test.ts", "tests/office-*.test.ts", "tests/thread-scheduler.test.ts", "tests/thread-shared-view.test.ts", "tests/live-batch.test.ts", "tests/publish-backlog.test.ts", "tests/tool-check.test.ts", "tests/github-app-manifest.test.ts", "tests/execution-nodes.test.ts", "tests/node-executor.test.ts", "tests/delivery-complete.test.ts", "tests/qa-evidence.test.ts", "tests/node-implement.test.ts", "tests/scenario-ticket-on-a-machine.test.ts", "tests/scenario-conversation-on-a-machine.test.ts", "tests/project-keys.test.ts", "tests/task-transitions.test.ts", "tests/git-mirror.test.ts", "tests/git-rules.test.ts", "tests/github-inbox.test.ts", "tests/git-limits.test.ts", "tests/github-fixtures.test.ts", "tests/git-ci.test.ts", "tests/git-health.test.ts", "tests/git-history.test.ts","tests/git-convention.test.ts", "tests/flow-starts.test.ts", "tests/log-retention.test.ts"],
      maxWorkers: 4,
    },
  }),
);
