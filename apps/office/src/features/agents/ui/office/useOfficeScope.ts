"use client";

import { useCallback } from "react";
import type { OfficeScope, ThreadProject } from "../../types";
import { changeAddress, useAddressValue } from "./address";

/**
 * The office scope lives in the query (?project=<id>, none = the company). Switching uses the History API
 * (address.ts): the URL is shareable, back and forward work, and no request reaches the server,
 * so the room and its 3D scene simply stay. An unknown id reads as the company level, without a redirect.
 */
export function useOfficeScope(projects: ThreadProject[]): [OfficeScope, (next: OfficeScope) => void] {
  const requested = useAddressValue("project");
  const scope = requested && projects.some((project) => project.id === requested) ? requested : null;

  const setScope = useCallback((next: OfficeScope) => {
    changeAddress((query) => {
      if (next) query.set("project", next);
      else query.delete("project");
      // Agents belong to every scope; anything else selected may not exist in the next one.
      if (!query.get("select")?.startsWith("agent:")) query.delete("select");
      query.delete("agent");
      // The open conversation may belong to another project; the list offers those of this one.
      query.delete("thread");
    });
  }, []);

  return [scope, setScope];
}
