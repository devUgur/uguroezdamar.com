import { NeutralToneMapping, NoToneMapping, WebGPURenderer } from "three/webgpu";

interface RendererInput {
  canvas: HTMLCanvasElement | OffscreenCanvas;
  antialias?: boolean;
}

/**
 * The renderer of the world: WebGPU where the browser has it, the same renderer on WebGL 2 everywhere else. Three.js
 * picks the backend in init(); materials and scene are the same for both.
 */
export async function createRenderer({ canvas }: RendererInput): Promise<WebGPURenderer> {
  const renderer = new WebGPURenderer({ canvas: canvas as HTMLCanvasElement, antialias: true });
  await renderer.init();
  return renderer;
}

/**
 * Keeps the hues of the tokens, unlike the filmic curve React Three Fiber sets by default. The neutral curve tames the
 * sun; it also swallows the darkest tones, so the night goes without it.
 */
export function setLook(renderer: { toneMapping: number }, dark: boolean): void {
  renderer.toneMapping = dark ? NoToneMapping : NeutralToneMapping;
}

/** Ambient occlusion and bloom need the speed of WebGPU; on WebGL 2 the scene is drawn plainly. */
export function hasWebGPU(renderer: unknown): renderer is WebGPURenderer {
  return renderer instanceof WebGPURenderer && "isWebGPUBackend" in renderer.backend;
}
