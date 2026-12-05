import type { CallSocket } from "./call";

/** The browser's socket behind the few things a conversation needs of it. */
export function openSocket(url: string): CallSocket {
  const socket = new WebSocket(url);
  socket.binaryType = "arraybuffer";
  const call: CallSocket = {
    get bufferedAmount() {
      return socket.bufferedAmount;
    },
    onopen: null,
    onmessage: null,
    onclose: null,
    onerror: null,
    send: (data) => socket.send(data),
    close: () => socket.close(),
  };
  socket.onopen = () => call.onopen?.();
  socket.onmessage = (event) => call.onmessage?.({ data: event.data });
  socket.onclose = () => call.onclose?.();
  socket.onerror = () => call.onerror?.();
  return call;
}
