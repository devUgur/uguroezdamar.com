"use client";

import { memo } from "react";
import type { OfficeSimulation } from "../../../world/simulation";
import type { WorldColors } from "../palette";
import { Board, type OfficeWallBoard } from "./Board";
import { Cat, CoffeeSteam, Fire } from "./cosy";
import { Laptop } from "./Laptop";
import { ProjectWall, type OfficeProjectWall } from "./ProjectWall";
import { Rack } from "./Rack";
import { Sign, type OfficeSigns } from "./Sign";

export interface FixturesProps {
  simulation: OfficeSimulation;
  colors: WorldColors;
  board: OfficeWallBoard;
  projects: OfficeProjectWall;
  signs: OfficeSigns;
  /** A click on a server rack. */
  onServers?: () => void;
}

/** Everything in the rooms that moves or changes. */
export const Fixtures = memo(function Fixtures({ simulation, colors, board, projects, signs, onServers }: FixturesProps) {
  return simulation.plan.fixtures.map((fixture) => {
    const shared = { fixture, simulation, colors };
    switch (fixture.kind) {
      case "laptop":
        return <Laptop key={fixture.id} {...shared} />;
      case "rack":
        return <Rack key={fixture.id} {...shared} onOpen={onServers} />;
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
