"use client";

import { useCallback, useMemo, useState, type RefObject } from "react";
import { useRouter } from "next/navigation";
import { linksOf, type OfficeOutside, type ProjectLoad } from "../../links";
import type { ThreadProject } from "../../types";
import type { Floorplan } from "../../world/floorplan";
import type { LinkAction } from "../hud/LinkMenu";
import type { ProjectTone } from "../projects/tones";
import type { CameraApi } from "../world/CameraRig";
import type { LinkClick, OfficeEquipment } from "../world/fixtures/equipment";

interface EquipmentSources {
  plan: Floorplan;
  projects: readonly ThreadProject[];
  loads: Readonly<Record<string, ProjectLoad>>;
  tones: Readonly<Record<string, ProjectTone>>;
  outside: OfficeOutside;
  camera: RefObject<CameraApi | null>;
}

/** Repositories and services in their rooms, and the card a click on one of them opens. */
export function useOfficeEquipment({ plan, projects, loads, tones, outside, camera }: EquipmentSources) {
  const router = useRouter();
  const [now] = useState(Date.now);
  const [click, setClick] = useState<LinkClick | null>(null);
  const links = useMemo(() => linksOf({ projects, loads, tones, outside, now }), [projects, loads, tones, outside, now]);
  const equipment: OfficeEquipment = useMemo(() => ({ ...links, onOpen: setClick }), [links]);
  const link = useMemo(() => (click ? ([...links.repositories, ...links.services, ...links.models].find((entry) => entry.id === click.id) ?? null) : null), [click, links]);

  const act = useCallback(
    (action: LinkAction) => {
      if (!link) return;
      if (action === "fly") {
        const [kind, list] = link.kind === "repository" ? (["binder", links.repositories] as const) : link.kind === "model" ? (["core", links.models] as const) : (["rack", links.services] as const);
        const slot = list.indexOf(link);
        const place = plan.fixtures.find((fixture) => fixture.kind === kind && fixture.slot === slot);
        if (place) camera.current?.flyTo(place);
      } else router.push(link.href);
      setClick(null);
    },
    [link, links, plan, camera, router],
  );
  const close = useCallback(() => setClick(null), []);
  return { equipment, menu: { click, link, onAction: act, onClose: close } };
}
