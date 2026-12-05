import { notFound, redirect } from "next/navigation";
import { findTaskByKey } from "@/src/features/projects";

/** /t/UGR-42 (ADR 0062): a ticket by its key, as GitHub autolinks and chat messages will point here; opens it on the board. */
export default async function TicketByKey({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const task = await findTaskByKey(decodeURIComponent(key));
  if (!task) notFound();
  const project = task.projectId ? `project=${encodeURIComponent(task.projectId)}&` : "";
  redirect(`/?${project}view=board&select=task:${task.id}`);
}
