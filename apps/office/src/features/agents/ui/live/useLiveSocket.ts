"use client";

import { useEffect, useRef, useState } from "react";
import { liveTicket } from "../../actions";
import type { AgentEvent, OfficeSnapshot } from "../../types";

export interface LiveDelta {
  agentId?: string;
  threadId?: string;
  /** The seat whose developer writes; missing: the cloud, and every other agent. */
  seatId?: string;
  step?: number;
  text: string;
  /** What streamed for this step so far is void (a model failed halfway, another one answers): start it over. */
  reset?: boolean;
}

type LivePayload = { type: string; event?: AgentEvent; snapshot?: OfficeSnapshot; messages?: LivePayload[] } & Partial<LiveDelta>;

interface Handlers {
  onEvent: (event: AgentEvent) => void;
  onOffice?: (snapshot: OfficeSnapshot) => void;
  onOpen?: () => void | Promise<void>;
  onDelta?: (delta: LiveDelta) => void;
  /** Runs before every reconnect, to catch up on what happened while the socket was down. */
  onReconnect?: () => Promise<void>;
}

/**
 * One WebSocket to the agent API's live hub. The portal server hands out a one-time ticket, so the
 * service token never reaches the browser. Reconnects on its own and pings every 30 seconds; the hub answers the ping
 * automatically without waking its Durable Object, so the heartbeat costs no request.
 *
 * Without a socket the view still follows (ADR 0045, R5): every attempt to reconnect first catches up through
 * `onReconnect`; after three failed attempts `polling` is true and the attempts come every 5 seconds.
 *
 * A phone puts the page to sleep: back in front or back online, the view catches up at once instead of at the next
 * attempt, and a socket that only looks open (no answer to a ping within PONG_MS) is replaced.
 */
const FAILURES_BEFORE_POLLING = 3;
const POLL_MS = 5_000;
const PONG_MS = 5_000;

export function useLiveSocket(origin: string | null, handlers: Handlers): { connected: boolean; polling: boolean } {
  const [connected, setConnected] = useState(false);
  const [failures, setFailures] = useState(0);
  const latest = useRef(handlers);
  latest.current = handlers;

  useEffect(() => {
    if (!origin) return;
    let socket: WebSocket | undefined;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let closed = false;
    let first = true;
    let failed = 0;
    let opened = false;
    let connecting = false;
    let pong: ReturnType<typeof setTimeout> | undefined;
    const fail = () => {
      failed += 1;
      setFailures(failed);
    };

    const connect = async () => {
      if (connecting) return;
      connecting = true;
      clearTimeout(retry);
      try {
        if (!first) await latest.current.onReconnect?.();
        first = false;
        const ticket = await liveTicket();
        socket = new WebSocket(`${origin.replace(/^http/, "ws")}/api/live?ticket=${encodeURIComponent(ticket)}`);
      } catch {
        fail();
        connecting = false;
        if (!closed) retry = setTimeout(connect, POLL_MS);
        return;
      }
      connecting = false;
      opened = false;
      const own = socket;
      socket.onopen = () => {
        opened = true;
        failed = 0;
        setFailures(0);
        setConnected(true);
        if (latest.current.onOffice) socket?.send("subscribe:office");
        void Promise.resolve(latest.current.onOpen?.()).catch(() => undefined);
      };
      socket.onmessage = (message) => {
        if (message.data === "pong") return clearTimeout(pong);
        const handle = (payload: LivePayload) => {
          // A thread sends its events bundled (ADR 0025, Nachtrag 3); each part is handled as if it came alone.
          if (payload.type === "batch") for (const part of payload.messages ?? []) handle(part);
          if (payload.type === "event" && payload.event) latest.current.onEvent(payload.event);
          if (payload.type === "office" && payload.snapshot) latest.current.onOffice?.(payload.snapshot);
          if (payload.type === "delta" && (payload.text || payload.reset)) {
            latest.current.onDelta?.({ agentId: payload.agentId, threadId: payload.threadId, seatId: payload.seatId, step: payload.step, text: payload.text ?? "", ...(payload.reset ? { reset: true } : {}) });
          }
        };
        handle(JSON.parse(String(message.data)) as LivePayload);
      };
      socket.onclose = () => {
        // A socket that was replaced closes late; the one in use is not its business.
        if (socket !== own) return;
        setConnected(false);
        clearInterval(heartbeat);
        clearTimeout(pong);
        if (!opened) fail();
        if (!closed) retry = setTimeout(connect, failed >= FAILURES_BEFORE_POLLING ? POLL_MS : 3000);
      };
      clearInterval(heartbeat);
      heartbeat = setInterval(() => socket?.readyState === WebSocket.OPEN && socket.send("ping"), 30_000);
    };

    const wake = () => {
      if (closed || document.visibilityState === "hidden") return;
      if (socket?.readyState !== WebSocket.OPEN) {
        if (socket?.readyState !== WebSocket.CONNECTING) void connect();
        return;
      }
      void Promise.resolve(latest.current.onReconnect?.()).catch(() => undefined);
      const asked = socket;
      clearTimeout(pong);
      pong = setTimeout(() => {
        if (closed || socket !== asked) return;
        socket = undefined;
        asked.close();
        setConnected(false);
        void connect();
      }, PONG_MS);
      asked.send("ping");
    };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);

    void connect();
    return () => {
      closed = true;
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
      clearTimeout(pong);
      clearInterval(heartbeat);
      clearTimeout(retry);
      socket?.close();
    };
  }, [origin]);

  return { connected, polling: !connected && failures >= FAILURES_BEFORE_POLLING };
}
