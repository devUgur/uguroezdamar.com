import { DurableObject } from "cloudflare:workers";
import type { ChatMessage } from "../models/port.ts";
import type { Accepted, AgentRuntimePort, AgentStatus, ChatInput, MachineAnswer, NoticeInput, ResumeInput } from "../runtime/port.ts";
import { THREAD_VALUES, ThreadRuntime } from "../runtime/thread-runtime.ts";
import { actorThread, importIntoSql, sqlThread } from "../runtime/thread-store.ts";
import { actorState, platformFrom, type CloudflareBindings } from "./platform.ts";

/**
 * One Durable Object per chat thread; the runtime itself is platform-free (runtime/thread-runtime.ts).
 *
 * Since R6a (ADR 0045) the object only runs the thread: its state lives in D1 (`sqlThread`), so the API answers
 * history and status without calling the object, and another host can continue the thread later. Its wake-ups stay
 * the object's alarm. On first start the object moves what it kept in its own storage over to D1 (`importIntoSql`).
 */
export class AgentRuntime extends DurableObject<CloudflareBindings> implements AgentRuntimePort {
  private readonly runtime: ThreadRuntime;

  constructor(ctx: DurableObjectState, bindings: CloudflareBindings) {
    super(ctx, bindings);
    const platform = platformFrom(bindings);
    const own = actorThread(actorState(ctx));
    const key = ctx.id.name;
    if (!key) {
      // Without a name the object cannot be found in D1; it keeps its state as before R6a.
      this.runtime = new ThreadRuntime(own, platform);
      return;
    }
    const shared = sqlThread(platform.DB, key);
    void ctx.blockConcurrencyWhile(() => importIntoSql(platform.DB, key, own.store, THREAD_VALUES));
    this.runtime = new ThreadRuntime({ store: shared.store, scheduler: own.scheduler }, platform);
  }

  chat(input: ChatInput): Promise<Accepted> {
    return this.runtime.chat(input);
  }

  resume(input: ResumeInput): Promise<Accepted> {
    return this.runtime.resume(input);
  }

  notice(input: NoticeInput): Promise<void> {
    return this.runtime.notice(input);
  }

  machineAnswer(input: MachineAnswer): Promise<void> {
    return this.runtime.machineAnswer(input);
  }

  stop(): Promise<void> {
    return this.runtime.stop();
  }

  status(tenantId?: string): Promise<AgentStatus> {
    return this.runtime.status(tenantId);
  }

  history(): Promise<ChatMessage[]> {
    return this.runtime.history();
  }

  view(tenantId?: string): Promise<{ messages: ChatMessage[]; status: AgentStatus }> {
    return this.runtime.view(tenantId);
  }

  reset(): Promise<void> {
    return this.runtime.reset();
  }

  override alarm(): Promise<void> {
    return this.runtime.alarm();
  }
}
