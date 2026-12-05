"use client";

import { memo, useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { AdditiveBlending, BufferGeometry, type Color, Float32BufferAttribute, type InstancedMesh, Matrix4, MeshBasicMaterial, PlaneGeometry } from "three";
import type { Floorplan } from "../../world/floorplan";
import { distance, lerp, place, type Pose2, type Vec2 } from "../../world/geometry";
import { CIRCUMRADIUS, hexCorners } from "../../world/hex";
import { ROOMS, type RoomKind } from "../../world/rooms";
import type { OfficeSimulation } from "../../world/simulation";
import { floorColor, type WorldColors } from "./palette";
import { edgeTexture, planksTexture, shadeTexture, spotTexture, tilesTexture } from "./textures";

/** A rectangle on the floor. */
interface Quad {
  pose: Pose2;
  width: number;
  depth: number;
}

/** Many quads on the floor as one mesh. */
function quads(list: readonly Quad[], y: number): BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  for (const { pose, width, depth } of list) {
    const corner = (x: number, z: number) => place(pose, { x: (x * width) / 2, z: (z * depth) / 2 });
    for (const [x, z] of [[-1, -1], [-1, 1], [1, 1], [-1, -1], [1, 1], [1, -1]] as const) {
      const at = corner(x, z);
      positions.push(at.x, y, at.z);
      uvs.push((x + 1) / 2, (1 - z) / 2);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  return geometry;
}

/** What is left of a convex shape inside another (both as corners in order): Sutherland and Hodgman. */
function clip(shape: Vec2[], frame: Vec2[]): Vec2[] {
  return frame.reduce((left, a, index) => {
    const b = frame[(index + 1) % frame.length] ?? a;
    const side = (point: Vec2) => (b.x - a.x) * (point.z - a.z) - (b.z - a.z) * (point.x - a.x);
    return left.flatMap((point, at) => {
      const next = left[(at + 1) % left.length] ?? point;
      const [here, there] = [side(point), side(next)];
      const crossing = here * there < 0 ? [lerp(point, next, here / (here - there))] : [];
      return here >= 0 ? [point, ...crossing] : crossing;
    });
  }, shape);
}

/** Pools of light, cut off at the walls of their room. */
function glowGeometry(plan: Floorplan): BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  for (const { x, z, radius } of plan.glows) {
    const room = plan.rooms.reduce((nearest, candidate) => (distance(candidate.center, { x, z }) < distance(nearest.center, { x, z }) ? candidate : nearest));
    const shape = clip([{ x: x - radius, z: z - radius }, { x: x + radius, z: z - radius }, { x: x + radius, z: z + radius }, { x: x - radius, z: z + radius }], hexCorners(room.center));
    for (let index = 1; index < shape.length - 1; index += 1) {
      for (const point of [shape[0], shape[index + 1], shape[index]]) {
        if (!point) continue;
        positions.push(point.x, 0.03, point.z);
        uvs.push((point.x - x) / (2 * radius) + 0.5, (point.z - z) / (2 * radius) + 0.5);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  return geometry;
}

/** The floors of all rooms of one kind of covering; the boards of every room run its own way. */
function floorGeometry(plan: Floorplan, covering: "planks" | "tiles", color: (kind: RoomKind) => Color): BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const size = covering === "planks" ? 1.9 : 1.3;
  for (const room of plan.rooms.filter(({ kind }) => ROOMS[kind].floor === covering)) {
    const corners = hexCorners(room.center, CIRCUMRADIUS + 0.12);
    const tint = color(room.kind);
    const cos = Math.cos(room.pose.yaw) / size;
    const sin = Math.sin(room.pose.yaw) / size;
    corners.forEach((corner, index) => {
      const next = corners[(index + 1) % corners.length] ?? corner;
      for (const point of [room.center, next, corner]) {
        positions.push(point.x, 0, point.z);
        normals.push(0, 1, 0);
        uvs.push(point.x * cos - point.z * sin, point.x * sin + point.z * cos);
        colors.push(tint.r, tint.g, tint.b);
      }
    });
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  return geometry;
}

function useGeometry(geometry: BufferGeometry): BufferGeometry {
  useEffect(() => () => geometry.dispose(), [geometry]);
  return geometry;
}

interface GroundProps {
  plan: Floorplan;
  colors: WorldColors;
  onPlace: (x: number, z: number) => void;
}

/**
 * Meadow, floors, and the light and shade that lies on them. The shade of furniture and walls and the pools of lamp
 * light are painted once instead of computed every frame: they never move.
 */
export const Ground = memo(function Ground({ plan, colors, onPlace }: GroundProps) {
  const planks = useGeometry(useMemo(() => floorGeometry(plan, "planks", (kind) => floorColor(colors, "planks", kind)), [plan, colors]));
  const tiles = useGeometry(useMemo(() => floorGeometry(plan, "tiles", (kind) => floorColor(colors, "tiles", kind)), [plan, colors]));
  const shades = useGeometry(useMemo(() => quads(plan.obstacles.map((box) => ({ pose: box, width: box.width * 1.6 + 0.16, depth: box.depth * 1.6 + 0.16 })), 0.024), [plan]));
  const edges = useGeometry(useMemo(() => {
    const outer = plan.walls.map((wall): Quad => {
      const middle = lerp(wall.from, wall.to, 0.5);
      return { pose: { x: middle.x - wall.normal.x * 0.3, z: middle.z - wall.normal.z * 0.3, yaw: Math.atan2(wall.normal.x, wall.normal.z) }, width: distance(wall.from, wall.to), depth: 0.6 };
    });
    const inner = plan.doorways.flatMap((door) =>
      [0, Math.PI].flatMap((turn) => [-1, 1].map((side): Quad => ({ pose: place({ ...door, yaw: door.yaw + turn }, { x: (side * (CIRCUMRADIUS + 1.5)) / 4, z: -0.26 }), width: (CIRCUMRADIUS - 1.5) / 2, depth: 0.5 }))),
    );
    return quads([...outer, ...inner], 0.013);
  }, [plan]));
  const glows = useGeometry(useMemo(() => glowGeometry(plan), [plan]));
  const reach = Math.max(plan.bounds.maxX - plan.bounds.minX, plan.bounds.maxZ - plan.bounds.minZ) * 1.5;
  const center = { x: (plan.bounds.minX + plan.bounds.maxX) / 2, z: (plan.bounds.minZ + plan.bounds.maxZ) / 2 };
  const shadeColor = colors.world.ink;
  return (
    <>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[center.x, -0.52, center.z]} renderOrder={-2}>
        <planeGeometry args={[reach, reach]} />
        <meshBasicMaterial map={spotTexture()} color={colors.world.meadow} transparent depthWrite={false} />
      </mesh>
      <group
        onDoubleClick={(event) => {
          event.stopPropagation();
          onPlace(event.point.x, event.point.z);
        }}
      >
        <mesh geometry={planks} receiveShadow matrixAutoUpdate={false}>
          <meshLambertMaterial vertexColors map={planksTexture()} />
        </mesh>
        <mesh geometry={tiles} receiveShadow matrixAutoUpdate={false}>
          <meshLambertMaterial vertexColors map={tilesTexture()} />
        </mesh>
      </group>
      <mesh geometry={edges} matrixAutoUpdate={false} renderOrder={1}>
        <meshBasicMaterial map={edgeTexture()} color={shadeColor} transparent opacity={0.2} depthWrite={false} />
      </mesh>
      <mesh geometry={shades} matrixAutoUpdate={false} renderOrder={2}>
        <meshBasicMaterial map={shadeTexture()} color={shadeColor} transparent opacity={0.3} depthWrite={false} />
      </mesh>
      <mesh geometry={glows} matrixAutoUpdate={false} renderOrder={3}>
        <meshBasicMaterial map={spotTexture()} color={colors.world.warm} transparent opacity={colors.dark ? 0.4 : 0.1} depthWrite={false} blending={AdditiveBlending} />
      </mesh>
    </>
  );
});

/** A soft shadow under every figure, all in one draw call. */
export const FigureShadows = memo(function FigureShadows({ ids, simulation, color }: { ids: readonly string[]; simulation: OfficeSimulation; color: Color }) {
  const mesh = useRef<InstancedMesh>(null);
  const matrix = useMemo(() => new Matrix4(), []);
  const [geometry, material] = useMemo(() => [new PlaneGeometry(0.95, 0.95).rotateX(-Math.PI / 2), new MeshBasicMaterial({ map: spotTexture(), color, transparent: true, opacity: 0.5, depthWrite: false })] as const, [color]);
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );
  useFrame(() => {
    if (!mesh.current) return;
    ids.forEach((id, index) => {
      const view = simulation.view(id);
      if (view) mesh.current?.setMatrixAt(index, matrix.makeTranslation(view.position.x, 0.027, view.position.z));
    });
    mesh.current.instanceMatrix.needsUpdate = true;
  });
  return <instancedMesh ref={mesh} args={[geometry, material, ids.length]} frustumCulled={false} renderOrder={4} raycast={() => null} />;
});
