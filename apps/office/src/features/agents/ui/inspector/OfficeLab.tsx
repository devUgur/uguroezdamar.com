"use client";

import { useSearchParams } from "next/navigation";
import type { OfficeOutside } from "../../links";
import type { AgentSummary, ChatMessage, OfficeBoard, OfficeDelivery, OfficeRoom, OfficeTask, TaskStatus } from "../../types";
import { ChatRoom } from "../chat/ChatRoom";
import { AgentOffice } from "../office/AgentOffice";
import { OfficeShell } from "../shell/OfficeShell";
import { Panel } from "./frame";
import { LAB_DESIGN_INITIATIVE } from "./lab-design";

const THREAD = "00000000-0000-4000-8000-000000000000";
const NOW = 1_796_050_000;

const agent = (id: string, name: string, role: string, x: number, summary: string): AgentSummary => ({ id, name, role, summary, modelAlias: "", dailyBudgetUsd: 1, desk: { x, y: 1 }, lastEvent: null, lastEventAt: NOW * 1000, lastThreadId: null });

const AGENTS = [
  agent("chef", "Assistent", "ceo", 1, "Nimmt Wünsche an, gibt sie weiter und berichtet."),
  agent("product-owner", "Product Owner", "product-analyst", 2, "Plant Vorhaben: Anforderungen, Tickets, Sprint."),
  agent("developer", "Entwickler", "coding-agent", 3, "Setzt zugewiesene Aufgaben um: Branch, Commit, Pull Request."),
  agent("reviewer", "QA-Reviewer", "qa-reviewer", 4, "Prüft Aufgaben unabhängig anhand der Abnahmekriterien."),
  agent("designer", "Designer", "designer", 5, "Entwirft die Oberfläche eines Vorhabens vor der Planung."),
];

const PROJECTS = [
  { id: "beispiel-a", name: "Beispielprojekt A", repo: "beispiel/a", visibility: "private" as const },
  { id: "beispiel-b", name: "Beispielprojekt B", repo: "beispiel/b", visibility: "public" as const },
];

const task = (id: string, title: string, status: TaskStatus, agentId: string | null, projectId = "beispiel-a"): OfficeTask => ({
  id,
  key: null,
  projectId,
  title,
  status,
  priority: status === "blocked" ? "high" : "normal",
  storyPoints: 2,
  threadId: null,
  updatedAt: NOW,
  agent: agentId ? { id: agentId, name: AGENTS.find((entry) => entry.id === agentId)?.name ?? agentId } : null,
  description: "Wozu das Ticket da ist und was es nicht umfasst.",
  acceptanceCriteria: "Das Skript läuft ohne Befund.\nDie Beschreibung nennt den Weg zum Ausprobieren.",
  completionNote: null,
  kind: "task",
  parentId: null,
  latestReview: null,
});

const step = (name: string, status: string, agentId: string, summary: string | null = null): OfficeDelivery["steps"][number] => ({ step: name, label: name === "qa" ? "QA" : "Umsetzung", agentId, threadId: `${THREAD}-${agentId}-${name}`, attempt: 1, status, summary });
const delivery = (taskId: string, status: OfficeDelivery["status"], note: string | null, steps: OfficeDelivery["steps"]): OfficeDelivery => ({ id: `run-${taskId}`, taskId, status, step: steps.at(-1)?.step ?? "implement", rework: 0, note, steps });

const BOARD: OfficeBoard = {
  answers: [],
  tasks: [
    task("t1", "Abschnitt „Entwicklung“ in der README ergänzen", "in_progress", "developer"),
    task("t2", "Prüfskript für Markdown anlegen", "qa", "reviewer"),
    task("t3", "Workflow für die Prüfung in der CI", "blocked", "developer"),
    task("t4", "Konventionen festhalten", "ready", null),
    task("t5", "Startseite übersetzen", "backlog", null, "beispiel-b"),
    task("t6", "Projekt einrichten", "in_progress", "chef", "beispiel-b"),
  ],
  approvals: [
    {
      id: "a1",
      agentId: "developer",
      threadId: THREAD,
      action: "repo_commit_files",
      summary: "Commit auf agent/ci: „Workflow anlegen“ – schreiben .github/workflows/check.yml",
      risk: "security",
      warnings: ["Sicherheitsrelevant – .github/workflows/check.yml: CI/Deploy-Workflow"],
      expiresAt: NOW + 86_400,
      projectId: "beispiel-a",
      preview: { kind: "files", branch: "agent/ci", message: "Workflow anlegen", files: [{ path: ".github/workflows/check.yml", delete: false, excerpt: "on: push\njobs:\n  check:\n    runs-on: ubuntu-latest", lines: 4 }] },
    },
  ],
  usage: { costUsd: 1.37, calls: 84, running: 2, byProject: { "beispiel-a": { costUsd: 1.12, calls: 61 }, "beispiel-b": { costUsd: 0.25, calls: 23 } } },
  policies: {
    version: "1",
    levels: ["manual", "balanced", "high", "max"],
    defaultLevel: "balanced",
    classes: [
      { id: "branch", label: "Commit auf einen Arbeitszweig (agent/…)", levels: { manual: "approve", balanced: "allow", high: "allow", max: "allow" }, hard: false },
      { id: "pr", label: "Pull Request öffnen", levels: { manual: "approve", balanced: "approve", high: "allow", max: "allow" }, hard: false },
      { id: "deps", label: "Abhängigkeiten ändern", levels: { manual: "approve", balanced: "approve", high: "approve", max: "allow" }, hard: false },
      { id: "pipeline", label: "CI/CD, Deploy-Konfiguration", levels: { manual: "approve", balanced: "approve", high: "approve", max: "approve" }, hard: true },
    ],
    automations: [
      { id: "local", label: "Tickets auf deinen Rechnern umsetzen, mit dem Coding-CLI deines Abos", from: "balanced", below: "Darunter setzt der Entwickler in der Cloud um, mit einem API-Modell, und fragt vor jedem Commit.", never: null },
      { id: "merge", label: "Pull Request nach bestandener Prüfung mergen", from: "max", below: "Darunter mergst du selbst.", never: "Nie bei geschützten Dateien und nie im Repository der Plattform." },
    ],
    agents: [
      { id: "chef", classes: ["read", "work", "branch", "pr", "deps", "pipeline"] },
      { id: "product-owner", classes: ["read", "work"] },
      { id: "developer", classes: ["read", "branch", "pr", "deps", "pipeline"] },
      { id: "reviewer", classes: ["read"] },
    ],
    limits: [{ agentId: "chef", projectId: null, level: "manual", version: 1 }],
    projects: [
      { projectId: "beispiel-a", level: "balanced", version: 1, updatedBy: null, mode: "off" },
      { projectId: "beispiel-b", level: "high", version: 1, updatedBy: null, mode: "guided" },
    ],
  },
  deliveries: [
    delivery("t1", "running", null, [{ ...step("implement", "running", "developer"), startedAt: Date.now() - 11 * 60_000, progress: { machine: "Desktop", phase: "coding", since: Date.now() - 9 * 60_000, startedAt: Date.now() - 11 * 60_000 } }]),
    delivery("t2", "awaiting_acceptance", "Wartet auf deinen Merge: QA bestanden. Von selbst mergt das Team in der Betriebsart „Selbstständig“.", [step("implement", "done", "developer", "Übergabe:\n- Branch agent/check"), step("qa", "done", "reviewer", "Kriterien erfüllt.")]),
    delivery("t3", "waiting_owner", "Der Commit braucht eine Freigabe.", [step("implement", "failed", "developer")]),
  ],
  waits: {
    idle: { code: "owner", label: "Wartet auf dich", text: "„Beispiel A“: Ticket abnehmen: „Prüfskript für Markdown anlegen“. Wartet auf deinen Merge: QA bestanden.", projectId: "beispiel-a" },
    projects: [
      { id: "beispiel-a", waiting: null },
      { id: "beispiel-b", waiting: { code: "autopilot_off", label: "Betriebsart „Aus“", text: "Neues Vorhaben für „Beispiel B“ planen: wartet auf deinen Klick. In „Begleitet“ oder „Selbstständig“ ginge es von selbst.", projectId: "beispiel-b" } },
    ],
  },
  seats: [
    {
      id: "node:11111111-1111-4111-8111-111111111111", kind: "node", name: "Desktop", status: "online", readiness: { state: "working", blockers: [] },
      occupant: { id: "developer@node:11111111-1111-4111-8111-111111111111", role: "developer", name: "Developer · Desktop" },
      device: { hostname: "UGUR", platform: "win32", architecture: "x64", logicalCpus: 20, memoryBytes: 34_016_759_808 }, capabilities: { containers: true, coders: ["claude"] }, projectId: null, lastSeenAt: NOW - 120,
      jobs: [{ taskId: "t1", title: "Abschnitt „Entwicklung“ in der README ergänzen", projectId: "beispiel-a", threadId: THREAD, phase: "coding", startedAt: Math.floor(Date.now() / 1000) - 660 }],
      recent: [{ runId: "r1", taskId: "t2", title: "Prüfskript für Markdown anlegen", projectId: "beispiel-a", status: "done", startedAt: (NOW - 5400) * 1000, endedAt: (NOW - 4200) * 1000 }],
    },
    {
      id: "node:22222222-2222-4222-8222-222222222222", kind: "node", name: "Laptop", status: "offline", readiness: { state: "offline", blockers: ["offline"] },
      occupant: { id: "developer@node:22222222-2222-4222-8222-222222222222", role: "developer", name: "Developer · Laptop" },
      device: { hostname: "UGUR-LAPTOP", platform: "darwin", architecture: "arm64", logicalCpus: 8, memoryBytes: 16 * 1024 ** 3 }, capabilities: { containers: false, coders: ["claude"] }, projectId: "beispiel-b", lastSeenAt: NOW - 7200,
      jobs: [], recent: [],
    },
    {
      // The desktop, paired a second time: connected, but Docker is off there and no CLI is signed in.
      id: "node:33333333-3333-4333-8333-333333333333", kind: "node", name: "Ugur", status: "online", readiness: { state: "blocked", blockers: ["no_containers", "no_coder"] },
      sameMachineAs: { seatId: "node:11111111-1111-4111-8111-111111111111", name: "Desktop", certain: true },
      occupant: { id: "developer@node:33333333-3333-4333-8333-333333333333", role: "developer", name: "Developer · Ugur" },
      device: { hostname: "UGUR", platform: "win32", architecture: "x64", logicalCpus: 20, memoryBytes: 34_016_759_808 }, capabilities: { containers: false, coders: [] }, projectId: null, lastSeenAt: NOW - 200,
      jobs: [], recent: [],
    },
    {
      // A rented server without a screen: it stands in the yard as a cabinet.
      id: "node:44444444-4444-4444-8444-444444444444", kind: "node", name: "VPS Frankfurt", status: "online", readiness: { state: "ready", blockers: [] },
      occupant: { id: "developer@node:44444444-4444-4444-8444-444444444444", role: "developer", name: "Developer · VPS Frankfurt" },
      device: { hostname: "vps-fra-1", platform: "linux", architecture: "x64", logicalCpus: 4, memoryBytes: 8 * 1024 ** 3 }, capabilities: { containers: true, coders: ["codex"] }, projectId: null, lastSeenAt: NOW - 30,
      jobs: [], recent: [],
    },
    { id: "cloud", kind: "cloud", name: "Cloud", status: "online", occupant: { id: "developer@cloud", role: "developer", name: "Developer · Cloud" }, device: null, capabilities: null, projectId: null, lastSeenAt: null, jobs: [], recent: [] },
  ],
  initiatives: [
    {
      id: "i1",
      projectId: "beispiel-a",
      title: "README und CI",
      brief: "Eine verständliche README und eine automatische Prüfung.",
      createdAt: NOW,
      planning: delivery("i1", "waiting_owner", null, [step("intake", "done", "chef")]),
      questions: [{ id: "q1", question: "Soll die Prüfung auch bei Pull Requests laufen?", why: "Davon hängt der Auslöser ab.", proposal: "Ja, bei Push und Pull Request.", answer: null, askedBy: "chef" }],
      artifacts: [{ kind: "intake", version: 1, content: "Ziel: Wer das Projekt öffnet, versteht es in einer Minute.\n\nOffen: Auslöser der Prüfung.", agentId: "chef", createdAt: NOW }],
      backlog: { epic: 2, task: 4 },
    },
    LAB_DESIGN_INITIATIVE,
  ],
};

/** Tool servers and devices for the server room, model providers for the model room. */
const OUTSIDE: OfficeOutside = {
  tools: [
    { id: "mcp-1", label: "Neon", url: "https://mcp.neon.tech/mcp", enabled: true, mode: "read", agents: [], tools: [1, 2, 3], lastError: null },
    { id: "mcp-2", label: "Cloudflare Docs", url: "https://docs.mcp.cloudflare.com/mcp", enabled: true, mode: "ask", agents: ["developer"], tools: [1], lastError: "401 Unauthorized" },
  ],
  devices: [{ id: "d1", name: "Claude Desktop", createdAt: (NOW - 86_400) * 1000, lastUsedAt: Date.now() - 60_000 }],
  providers: [
    { id: "anthropic", label: "Anthropic (Claude)", keySource: "tenant", models: 4, trainsOnData: false, calls: 1240, costUsd: 18.4, balance: null, problem: null },
    { id: "workers-ai", label: "Workers AI", keySource: "builtin", models: 6, trainsOnData: false, calls: 310, costUsd: 0.4, balance: null, problem: null },
    { id: "openai", label: "OpenAI", keySource: "tenant", models: 3, trainsOnData: false, calls: 0, costUsd: 0, balance: { amount: 0, currency: "USD" }, problem: "kein Guthaben mehr" },
  ],
};

const ROOM: OfficeRoom = {
  agents: AGENTS,
  presence: { revision: 1, serverTime: NOW * 1000, agents: { chef: { activity: "idle", lastEventId: 1 }, "product-owner": { activity: "idle", lastEventId: 1 }, developer: { activity: "working", lastEventId: 1 }, reviewer: { activity: "waiting", lastEventId: 1 } } },
  presenceError: null,
  projects: PROJECTS,
};

const MESSAGES: ChatMessage[] = [
  { role: "user", content: "Ergänze in der README einen Abschnitt „Entwicklung“." },
  { role: "assistant", content: "Der Abschnitt steht auf `agent/readme`. Die Prüfung ist grün:\n\n- `npm run check` ohne Befund\n- ein Pull Request ist offen" },
];

const THREAD_ROW = { id: THREAD, agentId: "developer", projectId: "beispiel-a", taskId: null, title: "README ergänzen", model: null, createdBy: null, createdAt: 0, updatedAt: 0, lastEvent: null };
const DETAIL = { thread: THREAD_ROW, projects: PROJECTS, messages: MESSAGES, status: { running: false, step: 0 }, approvals: BOARD.approvals, events: [] };

/** The office with sample work. `?chat=1` shows a conversation the way the inspector frames it. */
export function OfficeLab() {
  const params = useSearchParams();
  if (params.get("chat")) {
    return (
      <div className="h-dvh w-96 border-r border-border bg-background">
        <Panel title="Entwickler" kicker="Gespräch im Inspector" flush>
          <ChatRoom detail={DETAIL} catalog={{ providers: [], agentAliases: {} }} liveOrigin={null} onRefresh={() => undefined} scopeLocked compact recipient="Entwickler" />
        </Panel>
      </div>
    );
  }
  return (
    <OfficeShell projects={PROJECTS} portalUrl="" sidebarOpen={null} office={<AgentOffice room={ROOM} initialBoard={BOARD} outside={OUTSIDE} liveOrigin={null} canManage />}>
      {null}
    </OfficeShell>
  );
}
