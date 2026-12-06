"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useCursor } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { CanvasTexture, CatmullRomCurve3, type Mesh, type MeshBasicMaterial, SRGBColorSpace, Vector3 } from "three";
import type { OfficeLink } from "../../../links";
import type { Fixture } from "../../../world/floorplan";
import type { OfficeSimulation } from "../../../world/simulation";
import type { WorldColors } from "../palette";
import type { LinkClick } from "./equipment";
import { stateColor } from "./linkColor";
import { LinkLabel } from "./LinkLabel";

interface PlugProps {
  fixture: Fixture;
  simulation: OfficeSimulation;
  colors: WorldColors;
  /** The tool server or device in this socket; none: a free socket. */
  link?: OfficeLink;
  onOpen: (click: LinkClick) => void;
  /** A click on a free socket: where services are connected. */
  onFree?: () => void;
}

const TAG = { width: 0.2, height: 0.05, px: 1200 };
/** Where a pulled plug hangs, below its socket. */
const PULLED: [number, number, number] = [0.02, -0.42, 0.1];

/** The little flag on the cable: the name, as one labels cables in a real server room. */
function drawTag(name: string, colors: WorldColors): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = TAG.width * TAG.px;
  canvas.height = TAG.height * TAG.px;
  const context = canvas.getContext("2d");
  if (context) {
    context.fillStyle = colors.world.paper.getStyle();
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = colors.world.ink.getStyle();
    context.font = `600 34px Inter, sans-serif`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    let shown = name;
    while (shown.length > 1 && context.measureText(shown).width > canvas.width - 16) shown = `${shown.slice(0, -2).trimEnd()}…`;
    context.fillText(shown, canvas.width / 2, canvas.height / 2 + 2);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** From the plug down into the duct on the floor; `top` is where the cable leaves the plug, `drop` the socket's height. */
function cableOf(top: [number, number, number], drop: number): CatmullRomCurve3 {
  const [x, y, z] = top;
  return new CatmullRomCurve3([new Vector3(x, y, z), new Vector3(x * 0.6, y - 0.1, z + 0.09), new Vector3(0, -drop + 0.4, 0.13), new Vector3(0, -drop + 0.07, 0.06)]);
}

/** Waves in front of a plug without cable: a device that reaches the office over the air. */
function Waves({ colors, busy }: { colors: WorldColors; busy: boolean }) {
  const rings = useRef<Mesh[]>([]);
  useFrame(({ clock }) => {
    rings.current.forEach((ring, index) => {
      const age = (clock.elapsedTime * (busy ? 0.9 : 0.4) + index / 2) % 1;
      ring.scale.setScalar(1 + age * 2.2);
      (ring.material as MeshBasicMaterial).opacity = (1 - age) * 0.8;
    });
  });
  return (
    <group position={[0, 0.1, 0.1]}>
      {[0, 1].map((index) => (
        <mesh key={index} ref={(mesh) => void (mesh && (rings.current[index] = mesh))}>
          <torusGeometry args={[0.05, 0.004, 4, 24, Math.PI]} />
          <meshBasicMaterial color={colors.rooms.server} transparent />
        </mesh>
      ))}
    </group>
  );
}

/**
 * A connection over MCP in the patch panel. A tool server is a plug in its color with a cable into the duct, a pulse of
 * data running up it while the agents work and a flag with its name; one switched off hangs pulled out below its socket.
 * A device has no cable: it reaches the office over the air. The light beside the socket shows the state.
 */
export function Plug({ fixture, simulation, colors, link, onOpen, onFree }: PlugProps) {
  const [hovered, setHovered] = useState(false);
  useCursor(hovered && Boolean(link || onFree));
  const pulled = link?.state === "offline";
  const wireless = link?.kind === "device";
  const tag = useMemo(() => (link ? drawTag(link.name, colors) : null), [link, colors]);
  useEffect(() => () => tag?.dispose(), [tag]);
  const cable = useMemo(() => (link && !wireless ? cableOf(pulled ? [PULLED[0], PULLED[1] - 0.06, PULLED[2]] : [0, -0.06, 0.05], fixture.y) : null), [link, wireless, pulled, fixture.y]);
  const flag = useMemo(() => cable?.getPoint(0.3) ?? new Vector3(0, -0.16, 0.08), [cable]);
  const pulse = useRef<Mesh>(null);
  const led = useRef<MeshBasicMaterial>(null);
  const phase = useMemo(() => fixture.x * 3.1 + fixture.y, [fixture]);
  const tone = link?.tone ? colors.projects[link.tone] : colors.world.metal;

  useFrame(({ clock }) => {
    if (!link) return;
    const time = clock.elapsedTime + phase;
    const busy = link.state === "working" || simulation.load > 0;
    if (led.current) led.current.opacity = link.state === "attention" ? (Math.floor(time * 3) % 2 ? 1 : 0.15) : pulled ? 0.1 : 1;
    if (pulse.current && cable) {
      pulse.current.visible = !pulled && busy && link.state !== "attention";
      // Data comes up out of the duct into the office.
      cable.getPoint(1 - ((time * (0.35 + Math.min(1, simulation.load / 4) * 0.8)) % 1), pulse.current.position);
    }
  });

  if (!link) {
    return (
      <group position={[fixture.x, fixture.y, fixture.z]} rotation={[0, fixture.yaw, 0]}>
        <mesh
          onClick={(event) => {
            if (event.delta >= 6 || !onFree) return;
            event.stopPropagation();
            onFree();
          }}
          onPointerOver={(event) => {
            event.stopPropagation();
            setHovered(true);
          }}
          onPointerOut={() => setHovered(false)}
        >
          <boxGeometry args={[0.15, 0.15, 0.02]} />
          <meshBasicMaterial color={colors.rooms.server} transparent opacity={hovered ? 0.5 : 0} />
        </mesh>
      </group>
    );
  }

  return (
    <group
      position={[fixture.x, fixture.y, fixture.z]}
      rotation={[0, fixture.yaw, 0]}
      onClick={(event) => {
        if (event.delta >= 6) return;
        event.stopPropagation();
        onOpen({ id: link.id, x: event.nativeEvent.clientX, y: event.nativeEvent.clientY });
      }}
      onPointerOver={(event) => {
        event.stopPropagation();
        setHovered(true);
      }}
      onPointerOut={() => setHovered(false)}
    >
      <mesh position={[0.055, 0.062, 0.002]}>
        <sphereGeometry args={[0.012, 8, 6]} />
        <meshBasicMaterial ref={led} color={stateColor(colors, link.state)} transparent />
      </mesh>
      <group position={pulled ? PULLED : [0, 0, hovered ? 0.03 : 0]} rotation={[0, 0, pulled ? 0.25 : 0]}>
        <mesh position={[0, 0, 0.045]} castShadow>
          <boxGeometry args={[0.1, 0.12, 0.08]} />
          <meshLambertMaterial color={tone} />
        </mesh>
        {[-0.025, 0, 0.025].map((y) => (
          <mesh key={y} position={[0, y, 0.086]}>
            <boxGeometry args={[0.08, 0.008, 0.004]} />
            <meshLambertMaterial color={colors.world.metal} />
          </mesh>
        ))}
        {wireless ? (
          <>
            <mesh position={[0.035, 0.12, 0.05]}>
              <cylinderGeometry args={[0.006, 0.008, 0.12, 6]} />
              <meshLambertMaterial color={colors.world.metal} />
            </mesh>
            <Waves colors={colors} busy={link.state === "working"} />
          </>
        ) : null}
      </group>
      {cable ? (
        <>
          <mesh>
            <tubeGeometry args={[cable, 28, 0.011, 6, false]} />
            <meshLambertMaterial color={tone} />
          </mesh>
          <mesh ref={pulse}>
            <sphereGeometry args={[0.02, 8, 6]} />
            <meshBasicMaterial color={stateColor(colors, link.state)} />
          </mesh>
        </>
      ) : null}
      {tag ? (
        <mesh position={wireless ? [0, -0.1, 0.06] : [flag.x, flag.y, flag.z + 0.014]}>
          <planeGeometry args={[TAG.width, TAG.height]} />
          <meshBasicMaterial map={tag} />
        </mesh>
      ) : null}
      {hovered ? <LinkLabel link={link} colors={colors} y={0.3} hovered scale={0.45} /> : null}
    </group>
  );
}
