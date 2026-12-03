import type { ChatMessage } from "../models/port.ts";
import type { NextOption } from "../work/choices.ts";

/**
 * AgentRuntimePort: how the API talks to an agent. Today one Durable Object per chat thread
 * (agent.ts, "thread:<id>") implements it; the loop itself is runtime-neutral (loop.ts).
 *
 * chat and resume only accept work. The agent runs it in stages and reports through events
 * (live hub), so a long task never blocks the HTTP request.
 */
export interface ChatInput {
  tenantId: string;
  threadId: string;
  agentId: string;
  projectId: string;
  taskId?: string;
  text: string;
}

export interface ResumeInput {
  tenantId: string;
  threadId: string;
  agentId: string;
  projectId: string;
  taskId?: string;
  approvalId: string;
  tool: string;
  approved: boolean;
  outcome: string;
}

export interface Accepted {
  accepted: boolean;
  /** Set when the agent is still busy with an earlier task. */
  busy?: boolean;
  message?: string;
}

export interface AgentStatus {
  running: boolean;
  step: number;
  startedAt?: number;
  /** The thread has seen content of a private repository: only providers without data evaluation may answer. */
  private?: boolean;
}

/** How a question on a machine ended (nodes/ask.ts): the answer, or why there is none. */
export interface MachineAnswer {
  jobId: string;
  ok: boolean;
  /** The developer's answer; for a failure the reason in a sentence. */
  text: string;
}

/** A note of the platform in a conversation (orchestration plan O2): written without a model, with a choice under it. */
export interface NoticeInput {
  tenantId: string;
  threadId: string;
  agentId: string;
  projectId: string;
  text: string;
  next: NextOption[];
}

export interface AgentRuntimePort {
  chat(input: ChatInput): Promise<Accepted>;
  /** Says what delegated work did; while the conversation's own run is going, after it. */
  notice(input: NoticeInput): Promise<void>;
  /** The machine that answers this conversation's turn is done, or lost it; then the cloud answers (ADR 0055). */
  machineAnswer(input: MachineAnswer): Promise<void>;
  resume(input: ResumeInput): Promise<Accepted>;
  stop(): Promise<void>;
  status(tenantId?: string): Promise<AgentStatus>;
  history(): Promise<ChatMessage[]>;
  /** History and status together (one request on hosts where every call is one). */
  view(tenantId?: string): Promise<{ messages: ChatMessage[]; status: AgentStatus }>;
  reset(): Promise<void>;
}
