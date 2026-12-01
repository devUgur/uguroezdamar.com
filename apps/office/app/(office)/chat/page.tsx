import { redirect } from "next/navigation";

/** The chats are a menu of the office; this address is from before. */
export default async function ChatIndexPage({ searchParams }: { searchParams: Promise<{ project?: string | string[] }> }) {
  const { project } = await searchParams;
  redirect(typeof project === "string" ? `/?project=${encodeURIComponent(project)}&view=chats` : "/?view=chats");
}
