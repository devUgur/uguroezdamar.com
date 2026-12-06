"use server";

import { revalidatePath } from "next/cache";
import { agentsApi } from "@/src/adapters/agents-api";
import { ownerAction } from "@/src/adapters/viewer";
import { field, type ActionState } from "@/src/lib/action";

/** Keys pass through to the API and are never logged or answered back (ADR 0033). */
const PROVIDER_ID = /^[a-z0-9-]{1,40}$/;
const ALIAS = /^[a-z0-9-]{1,40}$/;

interface Verified {
  ok: boolean;
  models: string[] | null;
  lastError: string | null;
}

function providerId(form: FormData): string {
  const id = field(form, "providerId");
  if (!PROVIDER_ID.test(id)) throw new Error("Unbekannter Anbieter.");
  return id;
}

function saved(label: string, { ok, models, lastError }: Verified): string {
  revalidatePath("/settings", "layout");
  return ok ? `Schlüssel für ${label} gespeichert und geprüft: ${models?.length ?? 0} Modelle verfügbar.` : `Schlüssel für ${label} gespeichert, aber der Test schlug fehl: ${lastError ?? "unbekannt"}`;
}

export async function saveProviderKey(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("providers:write", async ({ actor, scopes }) => {
    const id = providerId(form);
    // Only sent when the form offers the box: a key of a provider that is free anyway keeps the provider's rule.
    const freeTier = form.has("offersFreeTier") ? form.get("freeTier") === "on" : undefined;
    const { credential } = await agentsApi<{ credential: Verified }>(`/api/providers/${id}/key`, actor, { method: "PUT", body: { apiKey: field(form, "apiKey"), freeTier }, scopes });
    return saved(field(form, "label") || id, credential);
  });
}

export async function addCustomProvider(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("providers:write", async ({ actor, scopes }) => {
    const name = field(form, "name");
    const slug = name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 30);
    if (!slug) throw new Error("Bitte einen Namen angeben.");
    const { credential } = await agentsApi<{ credential: Verified }>(`/api/providers/custom-${slug}/key`, actor, {
      method: "PUT",
      body: { apiKey: field(form, "apiKey"), label: name, baseUrl: field(form, "baseUrl"), trainsOnData: form.get("private") !== "on" },
      scopes,
    });
    return saved(name, credential);
  });
}

export async function verifyProviderKey(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("providers:write", async ({ actor, scopes }) => {
    const result = await agentsApi<Verified>(`/api/providers/${providerId(form)}/verify`, actor, { method: "POST", scopes });
    revalidatePath("/settings/models");
    if (!result.ok) throw new Error(`Test fehlgeschlagen: ${result.lastError ?? "unbekannt"}`);
    return `Schlüssel funktioniert: ${result.models?.length ?? 0} Modelle verfügbar.`;
  });
}

export async function deleteProviderKey(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("providers:write", async ({ actor, scopes }) => {
    await agentsApi(`/api/providers/${providerId(form)}/key`, actor, { method: "DELETE", scopes });
    revalidatePath("/settings", "layout");
    return "Schlüssel gelöscht. Laufende Gespräche nutzen ab dem nächsten Schritt die übrigen Anbieter.";
  });
}

export async function setFreeTier(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("providers:write", async ({ actor, scopes }) => {
    const freeTier = field(form, "freeTier") === "true";
    await agentsApi(`/api/providers/${providerId(form)}/free-tier`, actor, { method: "PUT", body: { freeTier }, scopes });
    revalidatePath("/settings/models");
    return freeTier ? "Als kostenlose Stufe markiert: die Modelle zählen 0 $ und dürfen im Free-Modus antworten." : "Als kostenpflichtig markiert.";
  });
}

const MODES = new Set(["manual", "auto", "free"]);
const PRIORITIES = new Set(["balanced", "quality", "speed", "cost"]);

export async function setRouting(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("providers:write", async ({ actor, scopes }) => {
    const mode = field(form, "mode");
    const priority = field(form, "priority");
    if (!MODES.has(mode) || !PRIORITIES.has(priority)) throw new Error("Unbekannter Modus.");
    const maxAttempts = Number(field(form, "maxAttempts"));
    await agentsApi("/api/models/routing", actor, {
      method: "PUT",
      body: { mode, priority, maxAttempts, paidFallback: form.get("paidFallback") === "on", explore: form.get("explore") === "on" },
      scopes,
    });
    revalidatePath("/settings/models");
    return mode === "manual" ? "Feste Reihenfolge je Rolle gilt ab dem nächsten Schritt." : mode === "free" ? "Auto-Free gilt ab dem nächsten Schritt: nur kostenlose Modelle." : "Auto gilt ab dem nächsten Schritt.";
  });
}

export async function resetModelHealth(): Promise<ActionState> {
  return ownerAction("providers:write", async ({ actor, scopes }) => {
    await agentsApi("/api/models/health/reset", actor, { method: "POST", scopes });
    revalidatePath("/settings/models");
    return "Gelerntes zurückgesetzt. Die Plattform lernt ab dem nächsten Aufruf neu.";
  });
}

export async function setCoderModel(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("providers:write", async ({ actor, scopes }) => {
    const coder = field(form, "coder");
    const tier = field(form, "tier");
    if (!/^[a-z]{1,20}$/.test(coder) || !/^[a-z]{1,20}$/.test(tier)) throw new Error("Unbekanntes Coding-CLI.");
    const model = field(form, "model");
    if (model) await agentsApi(`/api/models/coders/${coder}/${tier}`, actor, { method: "PUT", body: { model }, scopes });
    else await agentsApi(`/api/models/coders/${coder}/${tier}`, actor, { method: "DELETE", scopes });
    revalidatePath("/settings/models");
    return model ? "Modell gesetzt. Es gilt ab dem nächsten Auftrag." : "Es gilt wieder das eingebaute Modell.";
  });
}

export async function setRoleModel(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("providers:write", async ({ actor, scopes }) => {
    const alias = field(form, "alias");
    if (!ALIAS.test(alias)) throw new Error("Unbekannte Rolle.");
    const [provider, ...model] = field(form, "choice").split("::");
    if (provider) await agentsApi(`/api/models/defaults/${alias}`, actor, { method: "PUT", body: { provider, model: model.join("::") }, scopes });
    else await agentsApi(`/api/models/defaults/${alias}`, actor, { method: "DELETE", scopes });
    revalidatePath("/settings/models");
    return provider ? "Standardmodell gesetzt." : "Es gilt wieder die eingebaute Reihenfolge.";
  });
}
