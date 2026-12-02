"use client";

import { useCallback, useMemo, useState, type RefObject } from "react";
import { useRouter } from "next/navigation";
import { linksOf, type OfficeOutside, type ProjectLoad } from "../../links";
import type { Seat, ThreadProject } from "../../types";
import { layCampus } from "../../world/campus";
import type { Floorplan } from "../../world/floorplan";
import type { LinkAction } from "../hud/LinkMenu";
import type { ProjectTone } from "../projects/tones";
import type { LinkClick, OfficeYard } from "../world/campus/Campus";
import type { CameraApi } from "../world/CameraRig";

interface YardSources {
  plan: Floorplan;
  projects: readonly ThreadProject[];
  loads: Readonly<Record<string, ProjectLoad>>;
  tones: Readonly<Record<string, ProjectTone>>;
  seats: readonly Seat[];
  outside: OfficeOutside;
  camera: RefObject<CameraApi | null>;
  /** Opens a machine in the inspector. */
  onSeat: (seatId: string) => void;
}

/** The connections around the building, and the card a click on one of them opens. */
export function useOfficeYard({ plan, projects, loads, tones, seats, outside, camera, onSeat }: YardSources) {
  const router = useRouter();
  const [now] = useState(Date.now);
  const [click, setClick] = useState<LinkClick | null>(null);
  const links = useMemo(() => linksOf({ projects, loads, tones, seats, outside, now }), [projects, loads, tones, seats, outside, now]);
  const byId = useMemo(() => new Map(links.map((link) => [link.id, link])), [links]);
  // Where things stand follows only from which there are, so a changing state moves nothing.
  const shape = links.map(({ id, kind }) => `${kind}:${id}`).join("|");
  // `shape` stands for the ids and kinds of `links`.
  const campus = useMemo(() => layCampus(plan, links), [plan, shape]);
  const yard: OfficeYard = useMemo(() => ({ campus, links: byId, onOpen: setClick }), [campus, byId]);
  const link = click ? (byId.get(click.id) ?? null) : null;

  const act = useCallback(
    (action: LinkAction) => {
      if (!link) return;
      const item = campus.items.find((entry) => entry.id === link.id);
      if (action === "fly" && item) camera.current?.flyTo(item);
      else if (action === "inspect" && link.seatId) onSeat(link.seatId);
      else if (action === "manage") router.push(link.href);
      setClick(null);
    },
    [link, campus, camera, onSeat, router],
  );
  const close = useCallback(() => setClick(null), []);
  return { yard, menu: { click, link, onAction: act, onClose: close } };
}
