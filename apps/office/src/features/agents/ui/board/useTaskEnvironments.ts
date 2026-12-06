"use client";

import { useEffect, useState } from "react";
import { loadTaskEnvironments } from "../../actions";
import type { TaskEnvironments } from "../../types";

/** Where the ticket's work runs and its previews, loaded once for the whole ticket; `version` reloads it when the ticket changed. */
export function useTaskEnvironments(taskId: string, version: number): TaskEnvironments | null {
  const [deployed, setDeployed] = useState<TaskEnvironments | null>(null);
  useEffect(() => {
    let current = true;
    void loadTaskEnvironments(taskId).then((answer) => {
      if (current) setDeployed(answer);
    });
    return () => {
      current = false;
    };
  }, [taskId, version]);
  return deployed;
}
