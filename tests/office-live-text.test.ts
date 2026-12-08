import { describe, expect, it } from "vitest";
import type { ChatMessage } from "../apps/office/src/features/agents/types";
import { closeOpenMarks } from "../apps/office/src/features/agents/ui/chat/MessageText";
import { unstored } from "../apps/office/src/features/agents/ui/chat/pending";
import { noteOf } from "../apps/office/src/features/agents/ui/transcript/notes";
import { autopilotMoves, moveLabel } from "../apps/office/src/features/agents/ui/stream/autopilot";
import { insertById, liveLines, NO_RUN, reduceRun, settle, streamed, type LiveRun } from "../apps/office/src/features/agents/ui/chat/useLiveRun";
import { carriedOver, carry, forget, revealed, speedFor, STREAM_PACE } from "../apps/office/src/features/agents/ui/typing/reveal";

/**
 * Text of an agent in a conversation: it arrives in bursts, is written out evenly, and keeps its place when the event
 * that stores it arrives and when the stored history takes over. Nothing is there twice, nothing is gone for a moment.
 */
const event = (id: number, type: string, data: Record<string, unknown> = {}) => ({ id, type, data });
const writing = (run: LiveRun, text: string, seen: number): LiveRun => ({ ...run, running: true, streaming: run.streaming + text, streamingFrom: run.streaming ? run.streamingFrom : seen });
const play = (run: LiveRun, ...events: ReturnType<typeof event>[]) => events.reduce(reduceRun, run);

describe("text written out evenly", () => {
  it("spreads a burst over the time until the next one, and never crawls", () => {
    // 600 letters at once: all of them within the window, at one speed.
    const speed = speedFor(600, STREAM_PACE);
    expect(revealed(0, 600, STREAM_PACE.within ?? 0, speed)).toBe(600);
    expect(revealed(0, 600, (STREAM_PACE.within ?? 0) / 2, speed)).toBeCloseTo(300);
    // A few letters are not stretched over the whole window.
    expect(speedFor(10, STREAM_PACE)).toBe(STREAM_PACE.cps);
    expect(speedFor(600, { cps: 80 })).toBe(80);
    expect(revealed(590, 600, 10_000, 80)).toBe(600);
    expect(revealed(5, 600, -20, 80)).toBe(5);
  });

  it("goes on where the same text stood a moment ago in another place", () => {
    const live = {};
    const answer = "Hier ist die Antwort auf deine Frage. Sie hat mehrere Sätze und wird gerade noch geschrieben.";
    expect(carriedOver(answer, 1_000)).toBeNull();
    carry(live, `\n${answer}\n`, 40, 1_000);
    // The stored message is the same text, trimmed.
    expect(carriedOver(answer, 1_050)).toBe(40);
    // Another text is simply there, also one that only begins alike and is shorter.
    expect(carriedOver("Eine ganz andere Nachricht.", 1_050)).toBeNull();
    expect(carriedOver(answer.slice(0, 70), 1_050)).toBeNull();
    // Written out, or too long ago, there is nothing to take over.
    carry(live, answer, answer.length, 1_100);
    expect(carriedOver(answer, 1_150)).toBeNull();
    carry(live, answer, 40, 1_200);
    expect(carriedOver(answer, 9_000)).toBeNull();
    carry(live, answer, 40, 9_000);
    forget(live);
    expect(carriedOver(answer, 9_010)).toBeNull();
  });

  it("closes marks that are open where the text is cut off", () => {
    expect(closeOpenMarks("Das ist **wich")).toBe("Das ist **wich**");
    expect(closeOpenMarks("Das ist **wichtig*")).toBe("Das ist **wichtig**");
    expect(closeOpenMarks("Das ist **")).toBe("Das ist ");
    expect(closeOpenMarks("Das ist *")).toBe("Das ist ");
    expect(closeOpenMarks("Nutze `pnpm che")).toBe("Nutze `pnpm che`");
    expect(closeOpenMarks("Nutze `")).toBe("Nutze ");
    expect(closeOpenMarks("Fertig **ganz** und `gar`.")).toBe("Fertig **ganz** und `gar`.");
    expect(closeOpenMarks("- Punkt\n* ")).toBe("- Punkt\n* ");
    // An open code block runs to the end by itself.
    expect(closeOpenMarks("```ts\nconst a = `x")).toBe("```ts\nconst a = `x");
  });
});

describe("the run in progress of a conversation", () => {
  it("keeps the text being written in its place when it is stored", () => {
    let run = play(NO_RUN, event(1, "user_message", { text: "Was fehlt?" }), event(2, "thinking", { step: 1 }));
    run = writing(run, "Ich schaue ", 2);
    run = writing(run, "nach.", 2);
    const live = liveLines(run);
    expect(live).toMatchObject([{ label: "Ich schaue nach.", state: "said" }]);
    // The step stores the text beside its tool call: the same line, with the same key.
    run = play(run, event(3, "model_result", { step: 1, text: "Ich schaue nach." }), event(4, "tool_call", { tool: "list_tasks", args: "{}" }));
    expect(run.streaming).toBe("");
    expect(liveLines(run).map((line) => [line.key, line.state, line.label])).toEqual([[live[0]?.key, "said", "Ich schaue nach."], ["line-1", "running", "list_tasks"]]);
    run = play(run, event(5, "tool_result", { tool: "list_tasks", ok: true, preview: "2 Tickets" }));
    expect(run.activity[1]).toMatchObject({ state: "ok", detail: "2 Tickets" });
  });

  it("keeps an answer in sight from its first letter until the history holds it", () => {
    let run = play(NO_RUN, event(1, "user_message"), event(2, "thinking", { step: 1 }));
    run = writing(run, "Zwei Tickets sind offen.", 2);
    const key = liveLines(run)[0]?.key;
    // The step of an answer has no text of its own: nothing changes, the text stays.
    run = play(run, event(3, "model_result", { step: 1 }));
    expect(liveLines(run)).toMatchObject([{ key, label: "Zwei Tickets sind offen." }]);
    // The answer is stored: still the same line, and the run is over.
    run = play(run, event(4, "message", { step: 1, text: "Zwei Tickets sind offen." }));
    expect(run).toMatchObject({ running: false, streaming: "" });
    expect(liveLines(run)).toMatchObject([{ key, label: "Zwei Tickets sind offen.", at: 4 }]);
    // The history that holds it takes over: the live line goes in the same moment.
    expect(liveLines(settle(run, { running: false, approvals: [], covered: 4, seen: 4 }))).toEqual([]);
    // A history read too early does not hold it yet: it stays.
    expect(liveLines(settle(run, { running: false, approvals: [], covered: 3, seen: 4 }))).toHaveLength(1);
  });

  it("keeps a run that began while the history was read", () => {
    let run = play(NO_RUN, event(1, "user_message"), event(2, "thinking", { step: 1 }));
    run = writing(run, "Erste Antwort.", 2);
    run = play(run, event(3, "message", { text: "Erste Antwort." }), event(4, "user_message"), event(5, "thinking", { step: 1 }));
    run = writing(run, "Zweite Ant", 5);
    const after = settle(run, { running: false, approvals: [], covered: 3, seen: 5 });
    expect(after).toMatchObject({ running: true, streaming: "Zweite Ant" });
    expect(after.activity).toEqual([]);
    // A line added now does not take the key of one that was there before.
    const keys = liveLines(play(after, event(6, "tool_call", { tool: "x" }))).map((line) => line.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("drops text nobody stored once the run is over, and keeps it while the run goes on", () => {
    let run = play(NO_RUN, event(1, "user_message"), event(2, "thinking", { step: 1 }));
    run = writing(run, "Ich fange an und", 2);
    expect(settle(run, { running: true, approvals: [], covered: 2, seen: 2 }).streaming).toBe("Ich fange an und");
    run = play(run, event(3, "stopped"));
    expect(settle(run, { running: false, approvals: [], covered: 3, seen: 3 })).toMatchObject({ running: false, streaming: "", status: "" });
    // History that knows more than came live is trusted alone.
    expect(settle(writing(NO_RUN, "halb", 2), { running: true, approvals: [], covered: 9, seen: 2 }).streaming).toBe("");
  });

  it("keeps the words of a step that goes on without an answer", () => {
    let run = play(NO_RUN, event(1, "thinking", { step: 1 }));
    run = writing(run, "Ich mache das gleich.", 1);
    run = play(run, event(2, "model_result", { step: 1 }), event(3, "thinking", { step: 2 }));
    expect(run.streaming).toBe("");
    expect(run.activity).toMatchObject([{ label: "Ich mache das gleich.", state: "said", at: 3 }]);
  });
});

describe("messages just sent", () => {
  const message = (role: ChatMessage["role"], content: string): ChatMessage => ({ role, content }) as ChatMessage;

  it("stay in sight until the history holds them", () => {
    const history = [message("user", "Hallo"), message("assistant", "Hallo Ugur.")];
    const pending = [{ text: "Und jetzt?", after: 2 }];
    expect(unstored(pending, history)).toBe(pending);
    expect(unstored(pending, [...history, message("user", "Und jetzt?")])).toEqual([]);
    // The same words from earlier in the conversation are not this message.
    const again = [{ text: "Hallo", after: 2 }];
    expect(unstored(again, history)).toBe(again);
    expect(unstored(again, [...history, message("assistant", "Hallo")])).toBe(again);
  });
});

describe("live events and text that do not come in order", () => {
  const event = (id: number) => ({ id, ts: id, tenantId: "owner", threadId: "t1", agentId: "chef", projectId: "", type: "thinking", data: {} }) as never;

  it("puts an event that arrives late in its place, and a known one only once", () => {
    const events = insertById(insertById(insertById([], event(1)), event(3)), event(2));
    expect(events.map((known: { id: number }) => known.id)).toEqual([1, 2, 3]);
    expect(insertById(events, event(2))).toBe(events);
  });

  it("starts the text of a step over when the server says so", () => {
    const writing = streamed(NO_RUN, "Halb geschrie", false, 4);
    expect(streamed(writing, "Neu", false, 4).streaming).toBe("Halb geschrieNeu");
    expect(streamed(writing, "", true, 4).streaming).toBe("");
  });

  it("pairs a tool's result with its own call, not the last call of the same tool", () => {
    let run: LiveRun = { ...NO_RUN, running: true };
    run = reduceRun(run, { id: 1, type: "tool_call", data: { tool: "repo_read_file", callId: "a", args: "A" } });
    run = reduceRun(run, { id: 2, type: "tool_call", data: { tool: "repo_read_file", callId: "b", args: "B" } });
    run = reduceRun(run, { id: 3, type: "tool_result", data: { tool: "repo_read_file", callId: "a", ok: true, preview: "von A" } });
    expect(run.activity.map((line) => [line.callId, line.state])).toEqual([
      ["a", "ok"],
      ["b", "running"],
    ]);
  });

  it("does not leave a call that waits for an approval running", () => {
    let run: LiveRun = { ...NO_RUN, running: true };
    run = reduceRun(run, { id: 1, type: "tool_call", data: { tool: "repo_write_file", callId: "a" } });
    run = reduceRun(run, { id: 2, type: "approval_requested", data: { approvalId: "x", tool: "repo_write_file", summary: "schreiben" } });
    expect(run.activity[0]).toMatchObject({ state: "note", detail: "wartet auf deine Freigabe" });
  });

  it("keeps the whole streamed words of a step when the stored text is only a preview", () => {
    let run = streamed(NO_RUN, "Ich lese zuerst die Konfiguration und dann die Tests, bevor ich etwas ändere.", false, 0);
    run = reduceRun(run, { id: 5, type: "model_result", data: { step: 1, text: "Ich lese zuerst die Konfi…" } });
    expect(run.activity.at(-1)?.label).toBe("Ich lese zuerst die Konfiguration und dann die Tests, bevor ich etwas ändere.");
  });
});

describe("a flow that goes on in the next step's conversation", () => {
  it("ends the live run with a line that points there", () => {
    let run = streamed({ ...NO_RUN, running: true }, "Fertig umgesetzt.", false, 0);
    run = reduceRun(run, { id: 9, type: "workflow_handoff", data: { label: "QA", step: "qa", nextThreadId: "t2" } });
    expect(run.running).toBe(false);
    expect(run.streaming).toBe("");
    expect(run.activity.at(-1)).toMatchObject({ state: "note", label: "Weiter im nächsten Schritt: QA", threadId: "t2" });
  });

  it("keeps the line in the stored transcript, with its link", () => {
    expect(noteOf("workflow_handoff", { label: "QA", nextThreadId: "t2" })).toEqual({ tone: "info", text: "Weiter im nächsten Schritt: QA", threadId: "t2" });
  });
});

describe("the autopilot in the history", () => {
  it("lists its moves newest first, in the owner's words", () => {
    const event = (id: number, data: Record<string, unknown>) => ({ id, ts: id * 1000, type: "autopilot", projectId: "p", data }) as never;
    const moves = autopilotMoves([event(1, { move: "start_task", outcome: "done", detail: "UGR-1 gestartet" }), event(2, { move: "settle", outcome: "failed", detail: "kein Planer frei" })]);
    expect(moves.map((move) => [move.move, move.outcome])).toEqual([["settle", "failed"], ["start_task", "done"]]);
    expect(moveLabel("start_task")).toBe("Ticket gestartet");
    expect(moveLabel("unbekannt")).toBe("unbekannt");
  });
});
