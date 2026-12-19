import { cn } from "@ugur/core";
import type { ChatMessage } from "../../types";
import type { TranscriptEntry } from "../transcript/transcript";
import { toolWords } from "../transcript/toolWords";
import { WorkSteps } from "../transcript/WorkSteps";
import { AnswerOrigin } from "./AnswerOrigin";
import { OrderTrail } from "./OrderTrail";
import { TypedText } from "./TypedText";

interface MessageListProps {
  messages: ChatMessage[];
  /** The work behind each answer, by the time it was written (`workOfAnswers`): folded above the answer. */
  work?: Map<number, TranscriptEntry[]>;
  compact?: boolean;
}

/**
 * The stored conversation. Tool results stay hidden; an answer brings the steps that led to it, folded into one line
 * above it. Where those are not loaded (older turns), the tool calls appear as a quiet line under the assistant turn that
 * made them. Platform notes about approvals show as a centred marker.
 */
export function MessageList({ messages, work, compact = false }: MessageListProps) {
  // The newest answer may have been written live a moment ago: it goes on from there instead of standing there at once.
  const newest = messages.findLastIndex((message) => message.role === "assistant" && Boolean(message.content?.trim()));
  const covered = coveredTurns(messages, work);
  return (
    <ol className={cn("flex flex-col", compact ? "gap-4" : "gap-6")} aria-label="Verlauf">
      {messages.map((message, index) => {
        if (message.role === "tool" || message.role === "system") return null;
        const content = message.content?.trim() ?? "";
        if (message.role === "user" && content.startsWith("[System]")) {
          return (
            <li key={index} className="text-center text-xs text-muted-foreground">
              {content.replace(/^\[System\]\s*/, "").replace(/ Ergebnis: .*$/s, "")}
            </li>
          );
        }
        if (message.role === "user") {
          return (
            <li key={index} className="flex flex-col items-end gap-1">
              <div className="max-w-[min(42rem,85%)] rounded-2xl rounded-br-sm bg-accent px-3.5 py-2 text-sm text-accent-foreground">
                <p className="whitespace-pre-wrap break-words">{content}</p>
              </div>
              {message.order ? <OrderTrail order={message.order} /> : null}
            </li>
          );
        }
        // The choice under an answer is shown as buttons, not as a tool call (flow-plan K4).
        const tools = covered.has(index) ? [] : (message.toolCalls?.map((call) => call.name).filter((name) => name !== "offer_choices") ?? []);
        const steps = content && message.at !== undefined ? work?.get(message.at) : undefined;
        if (!content && !tools.length) return null;
        return (
          <li key={index} className="flex flex-col gap-2 text-sm">
            {steps ? <WorkSteps entries={steps} /> : null}
            {content ? <TypedText text={content} resume={index === newest} /> : null}
            {content ? <AnswerOrigin at={message.at} by={message.by} /> : null}
            {tools.length ? (
              <p className="text-xs text-muted-foreground">
                {tools.map((tool) => `→ ${toolWords(tool).label}`).join("  ")}
              </p>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

/** The assistant turns whose tool calls the folded steps of their answer already show. */
function coveredTurns(messages: ChatMessage[], work: Map<number, TranscriptEntry[]> | undefined): Set<number> {
  const covered = new Set<number>();
  if (!work) return covered;
  let answered = false;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (!message || message.role === "user") answered = false;
    else if (message.role === "assistant") {
      if (message.content?.trim() && message.at !== undefined) answered = work.has(message.at);
      if (answered) covered.add(index);
    }
  }
  return covered;
}
