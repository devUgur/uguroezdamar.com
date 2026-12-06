import type { OfficeLink } from "../../../links";

/** A click on a connection in the rooms, and where on the screen. */
export interface LinkClick {
  id: string;
  x: number;
  y: number;
}

/** The connections the rooms show, in the order of their places (Fixture.slot), and what a click on one does. */
export interface OfficeEquipment {
  /** One binder each in the archive. */
  repositories: readonly OfficeLink[];
  /** One socket each in the patch panel of the server room: tool servers first, then devices. */
  services: readonly OfficeLink[];
  /** One core each in the model room, the most used first. */
  models: readonly OfficeLink[];
  /** The workplaces by the desk's owner: a click on the computer or the nameplate opens it. */
  machines: Readonly<Record<string, OfficeLink>>;
  onOpen: (click: LinkClick) => void;
}
