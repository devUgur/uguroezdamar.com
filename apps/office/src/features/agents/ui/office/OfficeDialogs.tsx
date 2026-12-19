import type { ComponentProps } from "react";
import type { OfficeScope } from "../../types";
import { BoardDialog } from "../board/BoardDialog";
import { ChatsDialog } from "../chat/ChatsDialog";
import { ProjectsDialog } from "../projects/ProjectsDialog";

type Board = ComponentProps<typeof BoardDialog>;
type Chats = ComponentProps<typeof ChatsDialog>;
type Projects = ComponentProps<typeof ProjectsDialog>;

interface OfficeDialogsProps {
  /** One control per window (useDesk): which is open, minimized or in front. */
  controls: { board: Board["control"]; chats: Chats["control"]; projects: Projects["control"] };
  /** The stage the windows lie on. */
  container: Board["container"];
  title: string;
  scope: OfficeScope;
  board: Omit<Board, "control" | "container" | "title">;
  chats: Omit<Chats, "control" | "container" | "title" | "scope">;
  projects: Omit<Projects, "control" | "container" | "scope">;
}

/** The three windows of the office: board, conversations and projects. They share the stage, the title and the scope. */
export function OfficeDialogs({ controls, container, title, scope, board, chats, projects }: OfficeDialogsProps) {
  return (
    <>
      <BoardDialog control={controls.board} container={container} title={title} {...board} />
      <ChatsDialog control={controls.chats} container={container} title={title} scope={scope} {...chats} />
      <ProjectsDialog control={controls.projects} container={container} scope={scope} {...projects} />
    </>
  );
}
