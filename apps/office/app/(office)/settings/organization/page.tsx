import type { Metadata } from "next";
import { getOrganization, OrganizationPage } from "@/src/features/organization";

export const metadata: Metadata = { title: "Team" };

export default async function Organization() {
  return <OrganizationPage {...await getOrganization()} />;
}
