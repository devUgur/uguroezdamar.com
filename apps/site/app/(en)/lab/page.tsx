import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LabPage } from "@/src/features/lab";

// R4 phase 0: a local comparison page. It never exists in a production build.
export const metadata: Metadata = {
  title: "Lab",
  robots: { index: false, follow: false },
};

export default async function Page({ searchParams }: PageProps<"/lab">) {
  if (process.env.NODE_ENV === "production") notFound();
  const { type, accent } = await searchParams;
  return <LabPage type={typeof type === "string" ? type : undefined} accent={typeof accent === "string" ? accent : undefined} />;
}
