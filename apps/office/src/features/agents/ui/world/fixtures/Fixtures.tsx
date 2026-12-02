"use client";

import { memo } from "react";
import type { OfficeSimulation } from "../../../world/simulation";
import type { WorldColors } from "../palette";
import { Binder } from "./Binder";
import { Board, type OfficeWallBoard } from "./Board";
import { Cat, CoffeeSteam, Fire } from "./cosy";
import { Core } from "./Core";
import { DeskDevice } from "./DeskDevice";
import type { OfficeEquipment } from "./equipment";
import { ProjectWall, type OfficeProjectWall } from "./ProjectWall";
import { Rack } from "./Rack";
import { Sign, type OfficeSigns } from "./Sign";

export interface FixturesProps {
  simulation: OfficeSimulation;
  colors: WorldColors;
  board: OfficeWallBoard;
  projects: OfficeProjectWall;
  signs: OfficeSigns;
  /** Repositories in the archive, services in the server room, model providers in the model room. */
  equipment: OfficeEquipment;
  /** A click on a free rack. */
  onServers?: () => void;
}

/** Everything in the rooms that moves or changes. */
export const Fixtures = memo(function Fixtures({ simulation, colors, board, projects, signs, equipment, onServers }: FixturesProps) {
  return simulation.plan.fixtures.map((fixture) => {
    const shared = { fixture, simulation, colors };
    switch (fixture.kind) {
      case "laptop": {
        const device = fixture.ownerId ? signs.byOwner[fixture.ownerId]?.device : undefined;
        return <DeskDevice key={fixture.id} {...shared} device={device ?? "laptop"} />;
      }
      case "rack":
        return <Rack key={fixture.id} {...shared} link={fixture.slot === undefined ? undefined : equipment.services[fixture.slot]} onOpen={equipment.onOpen} onFree={onServers} />;
      case "core":
        return <Core key={fixture.id} {...shared} link={fixture.slot === undefined ? undefined : equipment.models[fixture.slot]} onOpen={equipment.onOpen} />;
      case "binder": {
        const link = fixture.slot === undefined ? undefined : equipment.repositories[fixture.slot];
        return link ? <Binder key={fixture.id} fixture={fixture} link={link} colors={colors} onOpen={equipment.onOpen} /> : null;
      }
      case "coffee":
        return <CoffeeSteam key={fixture.id} {...shared} />;
      case "cat":
        return <Cat key={fixture.id} {...shared} />;
      case "fire":
        return <Fire key={fixture.id} {...shared} />;
      case "sign": {
        const sign = fixture.ownerId ? signs.byOwner[fixture.ownerId] : undefined;
        return sign ? <Sign key={fixture.id} fixture={fixture} sign={sign} colors={colors} onOpen={signs.onOpen} /> : null;
      }
      case "projects":
        return <ProjectWall key={fixture.id} fixture={fixture} colors={colors} wall={projects} />;
      case "board":
        return <Board key={fixture.id} fixture={fixture} colors={colors} board={board} />;
    }
  });
});
