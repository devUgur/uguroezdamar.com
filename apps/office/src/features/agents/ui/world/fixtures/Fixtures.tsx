"use client";

import { memo } from "react";
import type { OfficeSimulation } from "../../../world/simulation";
import type { WorldColors } from "../palette";
import { Board, type OfficeWallBoard } from "./Board";
import { Cat, CoffeeSteam, Fire } from "./cosy";
import { Laptop } from "./Laptop";
import { Rack } from "./Rack";

export interface FixturesProps {
  simulation: OfficeSimulation;
  colors: WorldColors;
  board: OfficeWallBoard;
}

/** Everything in the rooms that moves or changes. */
export const Fixtures = memo(function Fixtures({ simulation, colors, board }: FixturesProps) {
  return simulation.plan.fixtures.map((fixture) => {
    const shared = { fixture, simulation, colors };
    switch (fixture.kind) {
      case "laptop":
        return <Laptop key={fixture.id} {...shared} />;
      case "rack":
        return <Rack key={fixture.id} {...shared} />;
      case "coffee":
        return <CoffeeSteam key={fixture.id} {...shared} />;
      case "cat":
        return <Cat key={fixture.id} {...shared} />;
      case "fire":
        return <Fire key={fixture.id} {...shared} />;
      case "board":
        return <Board key={fixture.id} fixture={fixture} colors={colors} board={board} />;
    }
  });
});
