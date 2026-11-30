"use client";

import { useEffect, useMemo } from "react";
import { CanvasTexture, SRGBColorSpace } from "three";
import type { Fixture } from "../../../world/floorplan";
import type { ProjectTone } from "../../projects/tones";
import type { WorldColors } from "../palette";
import { FACE, WallFace } from "./WallFace";

/** A repository on the wall: its name, how much is open and how much runs. */
export interface WallProject {
  id: string;
  name: string;
  tone: ProjectTone;
  open: number;
  running: number;
}

export interface OfficeProjectWall {
  projects: WallProject[];
  /** The project of the current scope. */
  activeId: string | null;
  onOpen: () => void;
}

/** Two columns; what does not fit is counted in the last place. */
const PLACES = 8;
const ROWS = 4;
const PAD = 48;
const SPACE = 20;

function fitted(context: CanvasRenderingContext2D, text: string, width: number): string {
  let shown = text;
  while (shown.length > 1 && context.measureText(shown).width > width) shown = `${shown.slice(0, -2).trimEnd()}…`;
  return shown;
}

function drawWall({ projects, activeId }: OfficeProjectWall, { app, projects: tones }: WorldColors): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = FACE.width * FACE.px;
  canvas.height = FACE.height * FACE.px;
  const context = canvas.getContext("2d");
  if (context) {
    context.fillStyle = app.background.getStyle();
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = app.foreground.getStyle();
    context.font = `58px "Playfair Display", serif`;
    context.fillText("Projekte", PAD, PAD + 40);
    context.fillStyle = app["muted-foreground"].getStyle();
    context.font = `36px "JetBrains Mono", monospace`;
    const total = String(projects.length);
    context.fillText(total, canvas.width - PAD - context.measureText(total).width, PAD + 36);

    const top = PAD + 74;
    const width = (canvas.width - PAD * 2 - SPACE) / 2;
    const height = (canvas.height - top - PAD + SPACE) / ROWS - SPACE;
    const shown = projects.length > PLACES ? projects.slice(0, PLACES - 1) : projects;
    const place = (index: number) => ({ x: PAD + Math.floor(index / ROWS) * (width + SPACE), y: top + (index % ROWS) * (height + SPACE) });
    shown.forEach((project, index) => {
      const { x, y } = place(index);
      const present = activeId && activeId !== project.id ? 0.4 : 1;
      context.fillStyle = tones[project.tone].getStyle();
      context.globalAlpha = present * (project.id === activeId ? 0.34 : 0.14);
      context.fillRect(x, y, width, height);
      context.globalAlpha = present;
      context.fillRect(x, y, 10, height);
      context.fillStyle = app["muted-foreground"].getStyle();
      context.font = `32px "JetBrains Mono", monospace`;
      const count = project.running ? `${project.running}/${project.open}` : project.open ? String(project.open) : "–";
      const taken = context.measureText(count).width;
      context.fillText(count, x + width - 18 - taken, y + height / 2 + 12);
      context.fillStyle = app.foreground.getStyle();
      context.font = `600 34px Inter, sans-serif`;
      context.fillText(fitted(context, project.name, width - taken - 70), x + 28, y + height / 2 + 12);
      context.globalAlpha = 1;
    });
    if (!projects.length || shown.length < projects.length) {
      const { x, y } = place(shown.length);
      context.fillStyle = app["muted-foreground"].getStyle();
      context.font = `34px Inter, sans-serif`;
      context.fillText(projects.length ? `und ${projects.length - shown.length} weitere` : "Repository verbinden", x + 28, y + height / 2 + 12);
    }
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** The wall of the dev floor with every repository; a click opens them all. */
export function ProjectWall({ fixture, colors, wall }: { fixture: Fixture; colors: WorldColors; wall: OfficeProjectWall }) {
  const texture = useMemo(() => drawWall(wall, colors), [wall, colors]);
  useEffect(() => () => texture.dispose(), [texture]);
  return <WallFace fixture={fixture} texture={texture} colors={colors} onOpen={wall.onOpen} />;
}
