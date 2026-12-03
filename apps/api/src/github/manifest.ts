/**
 * The one GitHub App of the platform (ADR 0046), as a manifest: name, rights, events and addresses live here and
 * nowhere else. GitHub registers the app from it in one click; the platform never asks for a hand-made app again.
 *
 * Rights follow what the agents do: commits and CI files (contents, workflows), pull requests, the issues of the
 * backlog, reading CI results (checks, actions, statuses) and deployments (ADR 0063, E1). Metadata is required by
 * GitHub.
 */
export const APP_PERMISSIONS = {
  contents: "write",
  pull_requests: "write",
  issues: "write",
  workflows: "write",
  checks: "read",
  actions: "read",
  statuses: "read",
  deployments: "read",
  metadata: "read",
} as const;

// push feeds the Git mirror (ADR 0062, N3); it also reports created and deleted branches and tags, so create and
// delete are not needed. deployment and deployment_status feed the environments (ADR 0063, E1).
export const APP_EVENTS = ["issues", "pull_request", "check_suite", "push", "deployment", "deployment_status"] as const;

export interface ManifestInput {
  /** Public origin of this API, e.g. https://api-dev.uguroezdamar.com. */
  apiOrigin: string;
  /** Public origin of the portal, shown as the app's homepage. */
  portalOrigin: string;
  /** Stage label, so dev and production apps can live side by side. */
  stage: string;
}

/** GitHub limits app names to 34 characters; the owner may still rename the app on GitHub's form. */
export function appName(stage: string): string {
  return `uguroezdamar Agents${stage === "production" ? "" : ` ${stage}`}`.slice(0, 34);
}

export function appManifest(input: ManifestInput): Record<string, unknown> {
  const api = input.apiOrigin.replace(/\/+$/, "");
  return {
    name: appName(input.stage),
    url: input.portalOrigin.replace(/\/+$/, ""),
    description: "Agenten von uguroezdamar.com: Commits auf agent/…-Branches, Pull Requests, Issues und CI-Status.",
    public: false,
    hook_attributes: { url: `${api}/webhooks/github`, active: true },
    // After GitHub registered the app, the browser returns here with a code for the credentials.
    redirect_url: `${api}/api/github/app/created`,
    // Installing asks for the user sign-in in the same step; both come back to the setup address.
    callback_urls: [`${api}/api/github/setup`],
    setup_url: `${api}/api/github/setup`,
    request_oauth_on_install: true,
    setup_on_update: true,
    default_permissions: APP_PERMISSIONS,
    default_events: APP_EVENTS,
  };
}

/** Rights of an installation that fall short of the manifest: missing ones, or read where write is needed. */
export function missingPermissions(granted: Record<string, string> | null | undefined): string[] {
  const rank = (level: string | undefined) => (level === "admin" ? 3 : level === "write" ? 2 : level === "read" ? 1 : 0);
  return Object.entries(APP_PERMISSIONS)
    .filter(([name, level]) => rank(granted?.[name]) < rank(level))
    .map(([name, level]) => `${name}:${level}`);
}
