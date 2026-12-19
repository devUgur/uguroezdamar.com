import { NextResponse } from "next/server";
import { AgentsApiError, agentsApi } from "@/src/adapters/agents-api";
import { getCurrentSession } from "@/src/adapters/session";

/**
 * The notification's buttons (PL6, ADR 0073): the service worker answers an open question with the recommendation or
 * decides an approval. Same origin
 * only, with the office session; the API checks that the question is open and the answer one of its options.
 */
export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return NextResponse.json({ error: "Fremde Herkunft." }, { status: 403 });
  const session = await getCurrentSession();
  if (!session) return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });
  if (!session.canManage) return NextResponse.json({ error: "Das darf nur der Owner." }, { status: 403 });
  const input = (await request.json().catch(() => ({}))) as { cardId?: unknown; answer?: unknown };
  if (typeof input.cardId !== "string" || typeof input.answer !== "string") return NextResponse.json({ error: "cardId und answer fehlen." }, { status: 400 });
  try {
    return NextResponse.json(await agentsApi("/api/inbox/answer", session.email, { method: "POST", body: { cardId: input.cardId, answer: input.answer } }));
  } catch (error) {
    const status = error instanceof AgentsApiError ? error.status : 500;
    return NextResponse.json({ error: error instanceof Error ? error.message : "Fehler" }, { status });
  }
}
