"use client";

import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import { useCursor } from "@react-three/drei";
import { DoubleSide, type Group, MeshLambertMaterial, SkinnedMesh } from "three";
import { hash } from "../../../world/random";
import { roomOfRole } from "../../../world/rooms";
import type { OfficeSimulation } from "../../../world/simulation";
import type { FigureClick } from "../../hud/FigureMenu";
import type { FigureRegistry } from "../labels";
import { personColors, type WorldColors } from "../palette";
import { buildPerson } from "./body";
import { lookOf } from "./looks";
import { blendPose, createPose, poseFor, type Pose } from "./poses";
import { createSkeleton, type Bones } from "./skeleton";

interface FigureProps {
  id: string;
  role: string;
  simulation: OfficeSimulation;
  colors: WorldColors;
  selected: boolean;
  registry: RefObject<FigureRegistry>;
  onSelect: (id: string) => void;
  /** A right click on somebody, with its place on the screen. */
  onMenu: (click: FigureClick) => void;
  /** The pointer came onto this figure (true) or left it (false): the name tag follows. */
  onHover?: (id: string, over: boolean) => void;
}

const HIDDEN = 0.0001;

function applyPose(bones: Bones, pose: Pose): void {
  bones.hip.position.y = pose.hip;
  bones.hip.rotation.set(0, pose.turn * 0.5, pose.sway * 0.5);
  bones.spine.rotation.set(pose.lean, pose.turn, pose.sway);
  bones.head.rotation.set(pose.headPitch, pose.headYaw, pose.headTilt);
  bones.armRight.rotation.set(pose.rightPitch, 0, pose.rightRoll);
  bones.foreRight.rotation.x = pose.rightBend;
  bones.armLeft.rotation.set(pose.leftPitch, 0, pose.leftRoll);
  bones.foreLeft.rotation.x = pose.leftBend;
  bones.legRight.rotation.set(pose.legRight, 0, -pose.spread);
  bones.shinRight.rotation.x = pose.kneeRight;
  bones.footRight.rotation.x = pose.footRight;
  bones.legLeft.rotation.set(pose.legLeft, 0, pose.spread);
  bones.shinLeft.rotation.x = pose.kneeLeft;
  bones.footLeft.rotation.x = pose.footLeft;
  bones.eyes.scale.y = pose.eyes;
  bones.brows.position.y = 0.265 + pose.brows * 0.014;
  // A talking mouth opens; a sad one is the smile turned over.
  bones.mouth.scale.set(1 - pose.mouth * 0.25, pose.smile + pose.mouth * 1.1, 1);
}

/** The skinned mesh of one agent, rebuilt only when its look or the theme changes. */
function usePerson(id: string, role: string, colors: WorldColors) {
  const person = useMemo(() => {
    const look = lookOf(id);
    const geometry = buildPerson(look, personColors(colors, look, roomOfRole(role)));
    const { bones, skeleton, root } = createSkeleton();
    const material = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });
    const mesh = new SkinnedMesh(geometry, material);
    mesh.add(root);
    mesh.bind(skeleton);
    mesh.frustumCulled = false;
    return { mesh, bones, skeleton, material, geometry };
  }, [id, role, colors]);
  useEffect(
    () => () => {
      person.geometry.dispose();
      person.material.dispose();
      person.skeleton.dispose();
    },
    [person],
  );
  return person;
}

/** One agent. Place and posture come from the simulation each frame; this component only moves the joints. */
export const Figure = memo(function Figure({ id, role, simulation, colors, selected, registry, onSelect, onMenu, onHover }: FigureProps) {
  const { mesh, bones } = usePerson(id, role, colors);
  const root = useRef<Group>(null);
  const current = useRef<Pose | null>(null);
  const target = useMemo(createPose, []);
  const offset = useMemo(() => hash(id) * 60, [id]);
  const [hovered, setHovered] = useState(false);
  useCursor(hovered);

  useLayoutEffect(() => {
    const figures = registry.current;
    if (!figures || !root.current) return;
    figures.set(id, root.current);
    return () => void figures.delete(id);
  }, [id, registry]);

  useFrame(({ clock }, delta) => {
    const view = simulation.view(id);
    if (root.current) root.current.visible = view !== null;
    if (!view || !root.current) {
      current.current = null;
      return;
    }
    poseFor(target, view, clock.elapsedTime + offset);
    if (!current.current) current.current = { ...target };
    blendPose(current.current, target, Math.min(delta, 0.1));
    const pose = current.current;
    root.current.position.set(view.position.x, 0, view.position.z);
    root.current.rotation.y = view.yaw;
    applyPose(bones, pose);
    bones.cup.scale.setScalar(view.carriesCup ? 1 : HIDDEN);
    // The cup stays upright whatever the arm does; the book is tilted to the face.
    bones.cup.rotation.x = -(pose.leftPitch + pose.leftBend + pose.lean);
    const reading = view.posture === "read";
    bones.book.scale.setScalar(reading ? 1 : HIDDEN);
    bones.book.rotation.x = -(pose.rightPitch + pose.rightBend + pose.lean) + 0.9;
  });

  return (
    <group
      ref={root}
      onClick={(event) => {
        event.stopPropagation();
        // The end of a drag is no click.
        if (event.delta < 6) onSelect(id);
      }}
      onContextMenu={(event) => {
        event.stopPropagation();
        event.nativeEvent.preventDefault();
        if (event.delta < 6) onMenu({ id, x: event.nativeEvent.clientX, y: event.nativeEvent.clientY });
      }}
      onPointerOver={(event) => {
        event.stopPropagation();
        setHovered(true);
        onHover?.(id, true);
      }}
      onPointerOut={() => {
        setHovered(false);
        onHover?.(id, false);
      }}
    >
      {selected || hovered ? (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.032, 0]} raycast={() => null}>
          <ringGeometry args={[0.36, 0.43, 40]} />
          <meshBasicMaterial color={colors.rooms[roomOfRole(role)]} transparent opacity={selected ? 0.95 : 0.5} depthWrite={false} />
        </mesh>
      ) : null}
      {/* A plain box to click on: testing a pointer against a skinned mesh would compute every vertex. */}
      <mesh position={[0, 0.75, 0]} visible={false}>
        <boxGeometry args={[0.6, 1.5, 0.6]} />
      </mesh>
      <primitive object={mesh} raycast={() => null} />
    </group>
  );
});
