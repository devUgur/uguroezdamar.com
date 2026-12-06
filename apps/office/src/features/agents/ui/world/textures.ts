import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from "three";
import { hash } from "../../world/random";

function canvas(size: number, draw: (context: CanvasRenderingContext2D) => void): CanvasTexture {
  const element = document.createElement("canvas");
  element.width = element.height = size;
  const context = element.getContext("2d");
  if (context) draw(context);
  const texture = new CanvasTexture(element);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

function tiled(texture: CanvasTexture): CanvasTexture {
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

const made = new Map<string, CanvasTexture>();

/** Drawn once and kept: the textures are the same for every scene and theme. */
function once(name: string, create: () => CanvasTexture): CanvasTexture {
  const texture = made.get(name) ?? create();
  made.set(name, texture);
  return texture;
}

/** Floor boards in shades of grey; the room gives the color. */
export const planksTexture = (): CanvasTexture =>
  once("planks", () =>
    tiled(
      canvas(512, (context) => {
        const rows = 8;
        const height = 512 / rows;
        for (let row = 0; row < rows; row += 1) {
          const cut = hash(`cut${row}`) * 512;
          for (const [start, part] of [[0, 0], [cut, 1]] as const) {
            const tone = 222 + Math.round(hash(`${row}:${part}`) * 33);
            context.fillStyle = `rgb(${tone} ${tone - 3} ${tone - 8})`;
            context.fillRect(start, row * height, 512, height);
            // Grain.
            for (let line = 0; line < 7; line += 1) {
              context.fillStyle = `rgb(120 90 60 / ${0.03 + hash(`g${row}${part}${line}`) * 0.05})`;
              context.fillRect(start, row * height + hash(`y${row}${part}${line}`) * height, 512, 1 + hash(`h${row}${part}${line}`) * 2);
            }
          }
          context.fillStyle = "rgb(90 62 38 / 0.4)";
          context.fillRect(0, row * height, 512, 2);
          context.fillRect(cut, row * height, 2, height);
        }
      }),
    ),
  );

/** Square tiles with joints. */
export const tilesTexture = (): CanvasTexture =>
  once("tiles", () =>
    tiled(
      canvas(256, (context) => {
        for (let x = 0; x < 2; x += 1) {
          for (let y = 0; y < 2; y += 1) {
            const tone = (x + y) % 2 ? 252 : 236;
            context.fillStyle = `rgb(${tone} ${tone} ${tone - 4})`;
            context.fillRect(x * 128, y * 128, 128, 128);
          }
        }
        context.strokeStyle = "rgb(120 110 100 / 0.35)";
        context.lineWidth = 4;
        context.strokeRect(0, 0, 128, 128);
        context.strokeRect(128, 128, 128, 128);
        context.strokeRect(128, 0, 128, 128);
        context.strokeRect(0, 128, 128, 128);
      }),
    ),
  );

/** White in the middle, nothing at the edge: pools of light, shadows under feet. */
export const spotTexture = (): CanvasTexture =>
  once("spot", () =>
    canvas(128, (context) => {
      const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64);
      gradient.addColorStop(0, "rgb(255 255 255 / 1)");
      gradient.addColorStop(0.45, "rgb(255 255 255 / 0.5)");
      gradient.addColorStop(1, "rgb(255 255 255 / 0)");
      context.fillStyle = gradient;
      context.fillRect(0, 0, 128, 128);
    }),
  );

/** A soft rectangle: the shade furniture leaves on the floor around it. */
export const shadeTexture = (): CanvasTexture =>
  once("shade", () =>
    canvas(128, (context) => {
      context.filter = "blur(9px)";
      context.fillStyle = "white";
      context.fillRect(24, 24, 80, 80);
    }),
  );

/** Dark at one side, nothing at the other: the shade at the foot of a wall. */
export const edgeTexture = (): CanvasTexture =>
  once("edge", () =>
    canvas(64, (context) => {
      const gradient = context.createLinearGradient(0, 0, 0, 64);
      gradient.addColorStop(0, "rgb(255 255 255 / 0)");
      gradient.addColorStop(1, "rgb(255 255 255 / 1)");
      context.fillStyle = gradient;
      context.fillRect(0, 0, 64, 64);
    }),
  );
