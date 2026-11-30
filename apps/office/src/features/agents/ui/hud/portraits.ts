import { AmbientLight, DirectionalLight, DoubleSide, MeshLambertMaterial, NoToneMapping, PerspectiveCamera, Scene, SkinnedMesh, WebGLRenderer } from "three";
import { roomOfRole } from "../../world/rooms";
import { buildPerson } from "../world/figure/body";
import { lookOf } from "../world/figure/looks";
import { createSkeleton } from "../world/figure/skeleton";
import { personColors, type WorldColors } from "../world/palette";

/** Sharp on the largest avatar (40 px) of a screen with three pixels per pixel. */
const SIZE = 128;

/**
 * Pictures of the team: head and shoulders of the very figures that walk through the office, drawn once into small
 * images with a renderer of their own that is gone afterwards.
 */
export function drawPortraits(team: readonly { id: string; role: string }[], colors: WorldColors): Record<string, string> {
  const renderer = new WebGLRenderer({ alpha: true, antialias: true });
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

    return Object.fromEntries(
      team.map(({ id, role }) => {
        const look = lookOf(id);
        const geometry = buildPerson(look, personColors(colors, look, roomOfRole(role)));
        const material = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });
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
        const picture = renderer.domElement.toDataURL("image/png");
        scene.remove(mesh);
        geometry.dispose();
        material.dispose();
        skeleton.dispose();
        return [id, picture];
      }),
    );
  } finally {
    renderer.dispose();
    renderer.forceContextLoss();
  }
}
