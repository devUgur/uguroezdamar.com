/**
 * Technical values in the owner's words. Pages that have no list of the staff at hand, or show a state as the API
 * stores it, showed "developer" and "waiting_approval". An unknown value stays as it is, so nothing new goes missing.
 */

/** The built-in roles (apps/api/definitions/agents); where a page has the staff loaded, its names win. */
const ROLES: Record<string, string> = {
  chef: "Assistent",
  designer: "Designer",
  developer: "Entwickler",
  devops: "DevOps",
  "product-owner": "Product Owner",
  reviewer: "QA-Reviewer",
  "scrum-master": "Scrum Master",
  "tech-lead": "Tech Lead",
};

export function roleName(agentId: string): string {
  return ROLES[agentId] ?? agentId;
}

const STATES: Record<string, string> = {
  backlog: "Backlog",
  ready: "Bereit",
  in_progress: "In Arbeit",
  review: "Code Review",
  qa: "QA / Test",
  blocked: "Blockiert",
  done: "Erledigt",
  planned: "geplant",
  active: "aktiv",
  running: "läuft",
  pending: "offen",
  waiting: "wartet",
  waiting_approval: "wartet auf Freigabe",
  waiting_owner: "wartet auf dich",
  awaiting_acceptance: "wartet auf Abnahme",
  approved: "freigegeben",
  rejected: "abgelehnt",
  denied: "abgelehnt",
  expired: "abgelaufen",
  failed: "gescheitert",
  stopped: "gestoppt",
  step_limit: "Schrittgrenze erreicht",
  completed: "abgeschlossen",
  closed: "geschlossen",
  cancelled: "abgebrochen",
  archived: "archiviert",
  ok: "in Ordnung",
  open: "offen",
  merged: "gemergt",
  success: "Checks grün",
  failure: "Checks rot",
};

export function stateWord(status: string): string {
  return STATES[status] ?? status;
}

/** The model without its provider's path: "nvidia/moonshotai/kimi-k3.1-pro" → "kimi-k3.1-pro". */
export function modelName(model: string): string {
  return model.split("/").at(-1) || model;
}
