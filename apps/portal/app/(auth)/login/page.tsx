import type { Metadata } from "next";
import { AuthFrame, LoginForm } from "@/src/features/auth";

export const metadata: Metadata = { title: "Portal – Anmelden" };

export default async function AdminLoginPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const { next } = await searchParams;
  return (
    <AuthFrame title="Portal" eyebrow="Anmeldung">
      <LoginForm next={typeof next === "string" ? next : undefined} />
    </AuthFrame>
  );
}
