"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { onScopeRequest, scopeInAddress, settingsFor } from "@/src/lib/scope";
import type { ThreadProject } from "../../types";
import { useOfficeScope } from "../office/useOfficeScope";

/**
 * The scope holds in the settings too (structure plan 3.5). The office owns it; the pages of the settings are rendered
 * on the server and read it from their address (`?project=`, or the path of a project's file). This keeps the two
 * together: an address that names a project sets the scope on arrival, a page reached without one moves into the
 * scope, and picking another scope while the settings are open moves the page along.
 */
export function SettingsScope({ projects }: { projects: ThreadProject[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const query = useSearchParams();
  const search = query.toString();
  const [scope, setScope] = useOfficeScope(projects);
  const last = useRef<{ address: string; scope: string | null } | null>(null);

  // The settings ask for another scope through here (their own bar; features do not import each other).
  useEffect(() => onScopeRequest(setScope), [setScope]);

  useEffect(() => {
    if (!pathname.startsWith("/settings")) {
      last.current = null;
      return;
    }
    const address = search ? `${pathname}?${search}` : pathname;
    const named = scopeInAddress(pathname, new URLSearchParams(search));
    const known = named && projects.some((project) => project.id === named) ? named : null;
    // Same page, another scope: somebody picked one. Otherwise one arrived here, and the address speaks first.
    const picked = last.current?.address === address && last.current.scope !== scope;
    last.current = { address, scope };
    if (!picked && known && known !== scope) return setScope(known);
    // A project the office does not know: the page says so itself.
    if (named && !known) return;
    const target = settingsFor(pathname, search, scope);
    if (target !== address) router.replace(target, { scroll: false });
  }, [pathname, search, scope, projects, setScope, router]);

  return null;
}
