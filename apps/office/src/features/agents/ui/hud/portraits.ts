import { AmbientLight, DirectionalLight, DoubleSide, MeshLambertMaterial, NoToneMapping, PerspectiveCamera, Scene, SkinnedMesh, WebGLRenderer } from "three";
import { roomOfRole } from "../../world/rooms";
import { buildPerson } from "../world/figure/body";
import { lookOf } from "../world/figure/looks";
import { createSkeleton } from "../world/figure/skeleton";
import { personColors, type WorldColors } from "../world/palette";

/** Sharp on the largest avatar (40 px) of a screen with three pixels per pixel. */
const SIZE = 128;

/** Between two pictures the page gets its turn. */
const breath = () => new Promise<void>((resolve) => setTimeout(resolve, 30));

/**
 * Pictures of the team: head and shoulders of the very figures that walk through the office, drawn once into small
 * images with a renderer of their own that is gone afterwards.
 */
export async function drawPortraits(team: readonly { id: string; role: string }[], colors: WorldColors, stopped: () => boolean): Promise<Record<string, string>> {
  const renderer = new WebGLRenderer({ alpha: true, antialias: true });
  const pictures: Record<string, string> = {};
  try {
    renderer.setSize(SIZE, SIZE, false);
    renderer.toneMapping = NoToneMapping;
    const scene = new Scene();
    const sun = new DirectionalLight(0xffffff, 1.7);
    sun.position.set(1.4, 2.6, 3);
    scene.add(new AmbientLight(0xffffff, 1.7), sun);
    const camera = new PerspectiveCamera(24, 1, 0.1, 10);
    camera.position.set(0.32, 1.3, 1.82);
    camera.lookAt(0, 1.2, 0);
    // One material for everybody: its shader is made once.
    const material = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });
    for (const { id, role } of team) {
      if (stopped()) break;
      const look = lookOf(id);
      const geometry = buildPerson(look, personColors(colors, look, roomOfRole(role)));
      const { bones, skeleton, root } = createSkeleton();
      bones.cup.scale.setScalar(0.0001);
      bones.book.scale.setScalar(0.0001);
      const mesh = new SkinnedMesh(geometry, material);
      mesh.add(root);
      mesh.bind(skeleton);
      mesh.frustumCulled = false;
      scene.add(mesh);
      renderer.render(scene, camera);
      // Read in the same task, while the drawing buffer is still there.
      pictures[id] = renderer.domElement.toDataURL("image/webp", 0.9);
      scene.remove(mesh);
      geometry.dispose();
      skeleton.dispose();
      await breath();
    }
    material.dispose();
    return pictures;
  } finally {
    renderer.dispose();
    renderer.forceContextLoss();
  }
}
