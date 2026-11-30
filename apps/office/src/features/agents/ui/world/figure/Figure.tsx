"use client";

import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import { useCursor } from "@react-three/drei";
import type { Color, Group, MeshBasicMaterial } from "three";
import type { MaterialSlot, Part } from "../../../world/parts";
import { hash } from "../../../world/random";
import { roomOfRole } from "../../../world/rooms";
import type { Activity, OfficeSimulation } from "../../../world/simulation";
import { Baked } from "../Baked";
import type { FigureRegistry } from "../labels";
import { slotColor, type WorldColors } from "../palette";
import { BOOK, CUP, EYES, FOREARM_PARTS, headgearOfRole, headParts, HIP_HEIGHT, SHIN_PARTS, SPINE_TO_NECK, SPINE_TO_SHOULDER, THIGH, THIGH_PARTS, TORSO, UPPER_ARM, UPPER_ARM_PARTS } from "./body";
import { blendPose, poseFor, type Limb, type Pose } from "./poses";

interface FigureProps {
  agent: { id: string; role: string };
  simulation: OfficeSimulation;
  activity: Activity;
  colors: WorldColors;
  selected: boolean;
  registry: RefObject<FigureRegistry>;
  onSelect: (id: string) => void;
}

const SIDES = [-1, 1] as const;

function applyLimb(upper: Group | null, lower: Group | null, limb: Limb): void {
  upper?.rotation.set(limb.pitch, 0, limb.roll);
  lower?.rotation.set(limb.bend, 0, 0);
}

/** Parts of the body in the figure's colors; "wall" and "trim" stand for its shell and the rim of its face. */
function useBodyItems(role: string, colors: WorldColors) {
  return useMemo(() => {
    const room = roomOfRole(role);
    const color = (slot: MaterialSlot): Color => (slot === "wall" ? colors.world.shell : slot === "dark" ? colors.world.visor : slotColor(colors, slot, room));
    const item = (parts: Part[]) => [{ parts, color }];
    return {
      torso: item(TORSO),
      head: item(headParts(headgearOfRole(role))),
      upperArm: item(UPPER_ARM_PARTS),
      forearm: item(FOREARM_PARTS),
      thigh: item(THIGH_PARTS),
      shin: item(SHIN_PARTS),
      cup: item(CUP),
      book: item(BOOK),
    };
  }, [role, colors]);
}

/** One agent. Place and posture come from the simulation each frame; this component only moves the joints. */
export function Figure({ agent, simulation, activity, colors, selected, registry, onSelect }: FigureProps) {
  const items = useBodyItems(agent.role, colors);
  const root = useRef<Group>(null);
  const body = useRef<Group>(null);
  const spine = useRef<Group>(null);
  const head = useRef<Group>(null);
  const eyes = useRef<Group>(null);
  const cup = useRef<Group>(null);
  const book = useRef<Group>(null);
  const ring = useRef<MeshBasicMaterial>(null);
  const arms = [useRef<Group>(null), useRef<Group>(null)] as const;
  const forearms = [useRef<Group>(null), useRef<Group>(null)] as const;
  const thighs = [useRef<Group>(null), useRef<Group>(null)] as const;
  const shins = [useRef<Group>(null), useRef<Group>(null)] as const;
  const pose = useRef<Pose | null>(null);
  const offset = useMemo(() => hash(agent.id) * 60, [agent.id]);
  const [hovered, setHovered] = useState(false);
  useCursor(hovered);

  useEffect(() => {
    const figures = registry.current;
    if (!figures || !root.current) return;
    figures.set(agent.id, root.current);
    return () => void figures.delete(agent.id);
  }, [agent.id, registry]);

  useFrame(({ clock }, delta) => {
    const view = simulation.view(agent.id);
    if (!view || !root.current) return;
    const time = clock.elapsedTime + offset;
    const target = poseFor(view, time);
    pose.current ??= target;
    blendPose(pose.current, target, Math.min(delta, 0.1));
    const current = pose.current;

    root.current.position.set(view.position.x, 0, view.position.z);
    root.current.rotation.y = view.yaw;
    if (body.current) body.current.position.y = current.hip;
    spine.current?.rotation.set(current.spine, 0, current.sway);
    head.current?.rotation.set(current.headPitch, current.headYaw, 0);
    applyLimb(arms[0].current, forearms[0].current, current.armLeft);
    applyLimb(arms[1].current, forearms[1].current, current.armRight);
    applyLimb(thighs[0].current, shins[0].current, current.legLeft);
    applyLimb(thighs[1].current, shins[1].current, current.legRight);
    if (cup.current) {
      cup.current.visible = view.carriesCup;
      // The cup stays upright whatever the arm does.
      cup.current.rotation.x = -(current.armRight.pitch + current.armRight.bend + current.spine);
    }
    if (book.current) book.current.visible = view.posture === "read";
    if (eyes.current) eyes.current.scale.y = view.posture === "slump" ? 0.25 : time % 4.3 < 0.12 ? 0.1 : 1;
    if (ring.current) ring.current.opacity = selected ? 0.95 : 0.45;
  });

  const face = activity === "error" ? colors.app.destructive : activity === "waiting" ? colors.world.attention : colors.world.screen;
  const accent = colors.rooms[roomOfRole(agent.role)];
  return (
    <group
      ref={root}
      onClick={(event) => {
        event.stopPropagation();
        onSelect(agent.id);
      }}
      onPointerOver={(event) => {
        event.stopPropagation();
        setHovered(true);
      }}
      onPointerOut={() => setHovered(false)}
    >
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]} visible={selected || hovered}>
        <ringGeometry args={[0.42, 0.5, 48]} />
        <meshBasicMaterial ref={ring} color={accent} transparent depthWrite={false} toneMapped={false} />
      </mesh>
      <group ref={body} position={[0, HIP_HEIGHT, 0]}>
        <group ref={spine}>
          <Baked items={items.torso} />
          <group ref={head} position={[0, SPINE_TO_NECK, 0]}>
            <Baked items={items.head} />
            <group ref={eyes} position={[0, 0.23, 0.226]}>
              <EyeMesh color={face} />
            </group>
          </group>
          {SIDES.map((side, index) => (
            <group key={side} ref={arms[index]} position={[side * 0.25, SPINE_TO_SHOULDER, 0]}>
              <Baked items={items.upperArm} />
              <group ref={forearms[index]} position={[0, -UPPER_ARM, 0]}>
                <Baked items={items.forearm} />
                {side === 1 ? (
                  <group ref={cup} position={[0, -0.25, 0.06]}>
                    <Baked items={items.cup} />
                  </group>
                ) : (
                  <group ref={book} position={[0.16, -0.27, 0.05]} rotation={[1.2, 0, 0]} visible={false}>
                    <Baked items={items.book} />
                  </group>
                )}
              </group>
            </group>
          ))}
        </group>
        {SIDES.map((side, index) => (
          <group key={side} ref={thighs[index]} position={[side * 0.1, 0, 0]}>
            <Baked items={items.thigh} />
            <group ref={shins[index]} position={[0, -THIGH, 0]}>
              <Baked items={items.shin} />
            </group>
          </group>
        ))}
      </group>
    </group>
  );
}

function EyeMesh({ color }: { color: Color }) {
  const items = useMemo(() => [{ parts: EYES, color: () => color }], [color]);
  return <Baked items={items} castShadow={false} />;
}
