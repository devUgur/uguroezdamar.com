"use client";

import { useEffect, useMemo } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { RenderPipeline, type WebGPURenderer } from "three/webgpu";
import { float, mix, mrt, normalView, output, pass, vec4 } from "three/tsl";
import { ao } from "three/examples/jsm/tsl/display/GTAONode.js";
import { bloom } from "three/examples/jsm/tsl/display/BloomNode.js";
import { gaussianBlur } from "three/examples/jsm/tsl/display/GaussianBlurNode.js";
import { hasWebGPU } from "./renderer";

/** How dark the occlusion may get. */
const AO_STRENGTH = 0.8;

/**
 * Ambient occlusion where things touch and a soft glow around screens and lamps, written in TSL (ADR 0047). With a
 * priority above 0 this component draws the frame itself.
 */
function EffectPipeline({ renderer, dark }: { renderer: WebGPURenderer; dark: boolean }) {
  const scene = useThree((state) => state.scene);
  const camera = useThree((state) => state.camera);

  const pipeline = useMemo(() => {
    const prePass = pass(scene, camera);
    prePass.setMRT(mrt({ output: normalView }));
    const depth = prePass.getTextureNode("depth");
    const normal = prePass.getTextureNode();
    const occlusion = ao(depth, normal, camera);
    occlusion.resolutionScale = 0.5;
    occlusion.radius.value = 0.4;
    occlusion.thickness.value = 1;
    occlusion.samples.value = 8;

    const scenePass = pass(scene, camera, { samples: 4 });
    scenePass.setMRT(mrt({ output }));
    const color = scenePass.getTextureNode();
    // A blur at half the size instead of a denoiser per pixel: a third of the cost, and at this distance the same picture.
    const softened = gaussianBlur(occlusion.getTextureNode(), null, 3, { resolutionScale: 0.5 }).getTextureNode();
    const shade = mix(float(1), softened.r, AO_STRENGTH);
    const shaded = color.rgb.mul(shade);
    // By day nothing outshines the sun: the glow is for the night.
    const lit = dark ? shaded.add(bloom(color, 0.3, 0.5, 0.75).rgb) : shaded;
    return new RenderPipeline(renderer, vec4(lit, color.a));
  }, [renderer, scene, camera, dark]);

  useEffect(() => () => pipeline.dispose(), [pipeline]);
  useFrame(() => pipeline.render(), 1);
  return null;
}

export function Effects({ dark }: { dark: boolean }) {
  const renderer: unknown = useThree((state) => state.gl);
  return hasWebGPU(renderer) ? <EffectPipeline renderer={renderer} dark={dark} /> : null;
}
