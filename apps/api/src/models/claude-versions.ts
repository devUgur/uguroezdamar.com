/**
 * The Claude models the platform names by version, in one place (audit 16.12.2026, C3): the API catalogue and the
 * aliases of the router (`config.ts`) and Claude Code's fixed versions on a machine (`nodes/port.ts`) read this list.
 * A new generation changes these lines and nothing else. Fable is offered to Claude Code only, where a plan may include
 * it; the API catalogue has no price for it.
 */
export const CLAUDE = {
  haiku: { id: "claude-haiku-5-5", label: "Claude Haiku 5.5" },
  sonnet: { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5" },
  opus: { id: "claude-opus-5-5", label: "Claude Opus 5.5" },
  fable: { id: "claude-fable-5-2", label: "Claude Fable 5.2" },
} as const;
