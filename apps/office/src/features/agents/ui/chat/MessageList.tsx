import { cn } from "@ugur/core";
import type { ChatMessage } from "../../types";
import { AnswerOrigin } from "./AnswerOrigin";
import { MessageText } from "./MessageText";

/**
 * The stored conversation. Tool results stay hidden; tool calls appear as a quiet line under the
 * assistant turn that made them, and platform notes about approvals as a centred marker.
 */
export function MessageList({ messages, compact = false }: { messages: ChatMessage[]; compact?: boolean }) {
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
            <li key={index} className="flex justify-end">
              <div className="max-w-[min(42rem,85%)] rounded-2xl rounded-br-sm bg-accent px-3.5 py-2 text-sm text-accent-foreground">
                <p className="whitespace-pre-wrap break-words">{content}</p>
              </div>
            </li>
          );
        }
        const tools = message.toolCalls?.map((call) => call.name) ?? [];
        return (
          <li key={index} className="flex flex-col gap-2 text-sm">
            {content ? <MessageText text={content} /> : null}
            {content ? <AnswerOrigin at={message.at} by={message.by} /> : null}
            {tools.length ? (
              <p className="font-mono text-xs text-muted-foreground">
                {tools.map((tool) => `→ ${tool}`).join("  ")}
              </p>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
