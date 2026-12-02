"use client";

import { useCallback, useMemo, useState, type RefObject } from "react";
import { useRouter } from "next/navigation";
import { linksOf, type OfficeOutside, type ProjectLoad } from "../../links";
import type { Seat, ThreadProject } from "../../types";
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
  seats: readonly Seat[];
  camera: RefObject<CameraApi | null>;
  /** Opens a workplace in the inspector. */
  onInspect: (seatId: string) => void;
}

/** Repositories, services, model providers and workplaces in their rooms, and the card a click on one of them opens. */
export function useOfficeEquipment({ plan, projects, loads, tones, outside, seats, camera, onInspect }: EquipmentSources) {
  const router = useRouter();
  const [now] = useState(Date.now);
  const [click, setClick] = useState<LinkClick | null>(null);
  const links = useMemo(() => linksOf({ projects, loads, tones, outside, seats, now }), [projects, loads, tones, outside, seats, now]);
  const equipment: OfficeEquipment = useMemo(() => ({ ...links, onOpen: setClick }), [links]);
  const link = useMemo(() => (click ? ([...links.repositories, ...links.services, ...links.models, ...Object.values(links.machines)].find((entry) => entry.id === click.id) ?? null) : null), [click, links]);

  const act = useCallback(
    (action: LinkAction) => {
      if (!link) return;
      if (action === "inspect") onInspect(link.id.slice("machine:".length));
      else if (action === "fly" && link.kind === "machine") {
        const owner = Object.entries(links.machines).find(([, entry]) => entry === link)?.[0];
        const place = plan.fixtures.find((fixture) => fixture.kind === "laptop" && fixture.ownerId === owner);
        if (place) camera.current?.flyTo(place);
      } else if (action === "fly") {
        const [kind, list] = link.kind === "repository" ? (["binder", links.repositories] as const) : link.kind === "model" ? (["core", links.models] as const) : (["socket", links.services] as const);
        const slot = list.indexOf(link);
        const place = plan.fixtures.find((fixture) => fixture.kind === kind && fixture.slot === slot);
        if (place) camera.current?.flyTo(place);
      } else router.push(link.href);
      setClick(null);
    },
    [link, links, plan, camera, router, onInspect],
  );
  const close = useCallback(() => setClick(null), []);
  return { equipment, menu: { click, link, onAction: act, onClose: close } };
}
