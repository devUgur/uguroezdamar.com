/**
 * What must not leave a tool: credentials (efficiency plan E19). One filter for everything the cloud's tools return,
 * before a model reads it and before it is logged; the machines have the same shapes in the CLI (node-job.ts), and a
 * test keeps both lists equal in what they catch.
 *
 * Two strengths. A tool's result is often a file the model writes back, so there only shapes go that nothing else has
 * (redactSecrets). A log or a preview is only read: there a URL with a password and a bearer header go as well (redact).
 */
export const REDACTED = "[geschwärzt]";

/** Real keys are random: a name like `sk-loading-spinner-container` has no digit and stays. */
const random = (match: string): boolean => /\d/.test(match);

const TOKENS: readonly RegExp[] = [
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  /\bsk-[A-Za-z0-9_-]{20,}/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bAIza[0-9A-Za-z_-]{35}/g,
  /\bxox[abprs]-[0-9A-Za-z-]{10,}/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
];
const HEADER = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{16,}/gi;
const URL_LOGIN = /\/\/[^/\s:@]+:[^/\s@]+@/g;

/** Removes what is a credential beyond doubt; safe for text a model works with. */
export function redactSecrets(text: string): string {
  return TOKENS.reduce((result, pattern) => result.replace(pattern, (match) => (match.startsWith("-----") || random(match) ? REDACTED : match)), text);
}

/** Removes anything that looks like a credential; for output and logs that are only read. */
export function redact(text: string): string {
  return redactSecrets(text).replace(HEADER, REDACTED).replace(URL_LOGIN, `//${REDACTED}@`);
}

/** The same value with every text in it filtered; a tool's result keeps its shape. */
export function withoutSecrets<T>(value: T): T {
  if (typeof value === "string") return redactSecrets(value) as T;
  if (Array.isArray(value)) return value.map(withoutSecrets) as T;
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, withoutSecrets(entry)])) as T;
  }
  return value;
}
