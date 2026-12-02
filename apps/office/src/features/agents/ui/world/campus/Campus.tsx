"use client";

import { memo, useState } from "react";
import { useCursor } from "@react-three/drei";
import type { ThreeEvent } from "@react-three/fiber";
import type { OfficeLink } from "../../../links";
import type { Campus as CampusLayout, CampusItem } from "../../../world/campus";
import type { WorldColors } from "../palette";
import { Cable } from "./Cable";
import { LinkLabel } from "./LinkLabel";
import { Antenna, Binder, Cabinet, Cloud, stateColor, Workstation } from "./models";

/** A click on a connection, and where on the screen. */
export interface LinkClick {
  id: string;
  x: number;
  y: number;
}

/** Height of the cloud, and where the plate hangs above each kind. */
const CLOUD_HEIGHT = 2.6;
const LABEL_Y: Record<OfficeLink["kind"], number> = { repository: 1.85, server: 2.1, computer: 1.85, cloud: CLOUD_HEIGHT + 1, tool: CLOUD_HEIGHT + 1, device: 2.3 };

function Model({ link, colors }: { link: OfficeLink; colors: WorldColors }) {
  const { state } = link;
  switch (link.kind) {
    case "repository":
      return <Binder colors={colors} state={state} tone={link.tone ? colors.projects[link.tone] : colors.world.wood} />;
    case "server":
      return <Cabinet colors={colors} state={state} />;
    case "computer":
      return <Workstation colors={colors} state={state} />;
    case "cloud":
      return <Cloud colors={colors} state={state} height={CLOUD_HEIGHT} tint={colors.world.paper} />;
    case "tool":
      return <Cloud colors={colors} state={state} height={CLOUD_HEIGHT} tint={colors.world.sky} />;
    case "device":
      return <Antenna colors={colors} state={state} />;
  }
}

function Connection({ item, link, colors, onOpen }: { item: CampusItem; link: OfficeLink; colors: WorldColors; onOpen: (click: LinkClick) => void }) {
  const [hovered, setHovered] = useState(false);
  useCursor(hovered);
  const open = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation();
    if (event.delta < 6) onOpen({ id: link.id, x: event.nativeEvent.clientX, y: event.nativeEvent.clientY });
  };
  return (
    <>
      <Cable from={item} to={item.plug} color={colors.world.ink} pulse={link.state === "working" ? stateColor(colors, "working") : null} />
      <group
        position={[item.x, 0, item.z]}
        rotation={[0, item.yaw, 0]}
        scale={hovered ? 1.06 : 1}
        onClick={open}
        onPointerOver={(event) => {
          event.stopPropagation();
          setHovered(true);
        }}
        onPointerOut={() => setHovered(false)}
      >
        <Model link={link} colors={colors} />
        <LinkLabel link={link} colors={colors} y={LABEL_Y[link.kind]} hovered={hovered} />
      </group>
    </>
  );
}

/** The yards as the office hands them to the world: where everything stands, what it is, what a click does. */
export interface OfficeYard {
  campus: CampusLayout;
  links: ReadonlyMap<string, OfficeLink>;
  onOpen: (click: LinkClick) => void;
}

interface CampusProps extends OfficeYard {
  colors: WorldColors;
}

/** Everything the company is connected to, in the yards around the building. */
export const Campus = memo(function Campus({ campus, links, colors, onOpen }: CampusProps) {
  return campus.items.map((item) => {
    const link = links.get(item.id);
    return link ? <Connection key={item.id} item={item} link={link} colors={colors} onOpen={onOpen} /> : null;
  });
});
