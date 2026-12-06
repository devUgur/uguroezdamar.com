import { describe, expect, it } from "vitest";
import { classifyTask, effectiveAliasForTier } from "../apps/api/src/intelligence/task-intelligence";

describe("deterministic task intelligence", () => {
  it("classifies mechanical formatting as T0", () => {
    const result = classifyTask({ title: "Formatiere die README-Tabelle", description: "Nur Formatierung" });
    expect(result.complexity).toBe("simple");
    expect(result.modelTier).toBe("T0");
    expect(result.effectiveAlias).toBe("worker-cheap");
  });

  it("classifies security architecture as critical and independent review", () => {
    const result = classifyTask({
      title: "Multi-Tenant-Sicherheitsarchitektur entwerfen",
      description: "Migration und Architektur einer Datenbankgrenze",
    });
    expect(result.complexity).toBe("critical");
    expect(result.risk).toBe("critical");
    expect(result.modelTier).toBe("T4");
    expect(result.reviewLevel).toBe("independent");
  });

  it("resolves stable aliases for model tiers", () => {
    expect(effectiveAliasForTier("T2")).toBe("coder");
    expect(effectiveAliasForTier("T4")).toBe("chef-smart");
  });
});
