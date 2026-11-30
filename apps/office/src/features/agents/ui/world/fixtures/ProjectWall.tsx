"use client";

import { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from "three";
import type { Fixture } from "../../../world/floorplan";
import type { ProjectTone } from "../../projects/tones";
import type { WorldColors } from "../palette";
import { FACE, WallFace } from "./WallFace";
import { VISIBLE_ROWS, wallScroll } from "./wallScroll";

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

const COLUMNS = 2;
const WIDTH = FACE.width * FACE.px;
const HEIGHT = FACE.height * FACE.px;
const PAD = 48;
const SPACE = 20;
/** The list in pixels of the face. */
const TOP = PAD + 74;
const CARD = { width: (WIDTH - PAD * 2 - SPACE) / COLUMNS, height: 52 };
const STEP = CARD.height + SPACE;
const LIST = { width: FACE.width, height: (VISIBLE_ROWS * STEP) / FACE.px, y: (HEIGHT / 2 - TOP - (VISIBLE_ROWS * STEP) / 2) / FACE.px };

function fitted(context: CanvasRenderingContext2D, text: string, width: number): string {
  let shown = text;
  while (shown.length > 1 && context.measureText(shown).width > width) shown = `${shown.slice(0, -2).trimEnd()}…`;
  return shown;
}

function picture(height: number, colors: WorldColors, draw: (context: CanvasRenderingContext2D) => void): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (context) {
    context.fillStyle = colors.app.background.getStyle();
    context.fillRect(0, 0, canvas.width, canvas.height);
    draw(context);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** What stands still: the title and how many there are. */
function drawFace(count: number, colors: WorldColors): CanvasTexture {
  return picture(HEIGHT, colors, (context) => {
    context.fillStyle = colors.app.foreground.getStyle();
    context.font = `58px "Playfair Display", serif`;
    context.fillText("Projekte", PAD, PAD + 40);
    context.fillStyle = colors.app["muted-foreground"].getStyle();
    context.font = `36px "JetBrains Mono", monospace`;
    const total = String(count);
    context.fillText(total, WIDTH - PAD - context.measureText(total).width, PAD + 36);
  });
}

/** All projects as one strip; its end meets its beginning, so it can go round. */
function drawList({ projects, activeId }: OfficeProjectWall, rows: number, colors: WorldColors): CanvasTexture {
  const { app, projects: tones } = colors;
  const texture = picture(rows * STEP, colors, (context) => {
    const line = (y: number) => y + CARD.height / 2 + 12;
    projects.forEach((project, index) => {
      const x = PAD + (index % COLUMNS) * (CARD.width + SPACE);
      const y = Math.floor(index / COLUMNS) * STEP + SPACE / 2;
      const present = activeId && activeId !== project.id ? 0.4 : 1;
      context.fillStyle = tones[project.tone].getStyle();
      context.globalAlpha = present * (project.id === activeId ? 0.34 : 0.14);
      context.fillRect(x, y, CARD.width, CARD.height);
      context.globalAlpha = present;
      context.fillRect(x, y, 10, CARD.height);
      context.fillStyle = app["muted-foreground"].getStyle();
      context.font = `32px "JetBrains Mono", monospace`;
      const count = project.running ? `${project.running}/${project.open}` : project.open ? String(project.open) : "–";
      const taken = context.measureText(count).width;
      context.fillText(count, x + CARD.width - 18 - taken, line(y));
      context.fillStyle = app.foreground.getStyle();
      context.font = `600 34px Inter, sans-serif`;
      context.fillText(fitted(context, project.name, CARD.width - taken - 70), x + 28, line(y));
      context.globalAlpha = 1;
    });
    if (!projects.length) {
      context.fillStyle = app["muted-foreground"].getStyle();
      context.font = `34px Inter, sans-serif`;
      context.fillText("Repository verbinden", PAD, line(SPACE / 2));
    }
  });
  texture.wrapT = RepeatWrapping;
  texture.repeat.set(1, VISIBLE_ROWS / rows);
  return texture;
}

/** The wall of the dev floor with every repository; what does not fit comes by on its own. A click opens them all. */
export function ProjectWall({ fixture, colors, wall }: { fixture: Fixture; colors: WorldColors; wall: OfficeProjectWall }) {
  const rows = Math.max(VISIBLE_ROWS, Math.ceil(wall.projects.length / COLUMNS));
  const chosen = wall.projects.findIndex((project) => project.id === wall.activeId);
  const chosenRow = chosen < 0 ? null : Math.floor(chosen / COLUMNS);
  const face = useMemo(() => drawFace(wall.projects.length, colors), [wall.projects.length, colors]);
  const list = useMemo(() => drawList(wall, rows, colors), [wall, rows, colors]);
  const still = useMemo(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  useEffect(() => () => face.dispose(), [face]);
  useEffect(() => () => list.dispose(), [list]);
  useFrame(({ clock }) => {
    const scrolled = wallScroll(still ? 0 : clock.elapsedTime, rows, chosenRow);
    list.offset.y = 1 - (scrolled + VISIBLE_ROWS) / rows;
  });
  return (
    <WallFace fixture={fixture} texture={face} colors={colors} onOpen={wall.onOpen}>
      <mesh position={[0, LIST.y, 0.003]}>
        <planeGeometry args={[LIST.width, LIST.height]} />
        <meshBasicMaterial map={list} />
      </mesh>
    </WallFace>
  );
}
