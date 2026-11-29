/** Online presence for one registered local execution node. The transport never executes work. */
export interface NodeSessionPort {
  fetch(request: Request): Promise<Response>;
  revoke(): Promise<void>;
}

export function nodeSessionName(nodeId: string): string {
  return `node:${nodeId}`;
}
