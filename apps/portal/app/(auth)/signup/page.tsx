import type { Metadata } from "next";
import { AuthFrame, InviteForm } from "@/src/features/auth";

export const metadata: Metadata = { title: "Portal – Einladung annehmen" };

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ token?: string | string[] }> }) {
  const { token } = await searchParams;
  return (
    <AuthFrame title="Einladung" eyebrow="Konto anlegen">
      <InviteForm token={typeof token === "string" ? token : ""} />
    </AuthFrame>
  );
}
