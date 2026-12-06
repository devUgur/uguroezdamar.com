"use client";

import { useState } from "react";
import { ToggleGroup, ToggleGroupItem } from "@ugur/ui";
import { DayChart } from "@/src/ui/charts/DayChart";
import { Block, Box, listBox, Nothing } from "@/src/ui/parts";
import { colorsOf, groupKey, seriesOf } from "../../series";
import type { UsageSummary } from "../../types";
import { GroupRow } from "./GroupRow";

const DIMENSIONS = {
  byAgent: { label: "Mitarbeiter", parts: "Modelle" },
  byModel: { label: "Modell", parts: "Mitarbeiter" },
  byProject: { label: "Projekt", parts: "Mitarbeiter" },
  byProvider: { label: "Anbieter", parts: "Modelle" },
} as const;

type Dimension = keyof typeof DIMENSIONS;

/** The cost of the period, seen by employee, model, project or provider: chart and list always show the same. */
export function SpendExplorer({ summary }: { summary: UsageSummary }) {
  const [dimension, setDimension] = useState<Dimension>("byAgent");
  const groups = summary[dimension];
  const colors = colorsOf(groups);
  const total = summary.totals.costUsd;
  const label = DIMENSIONS[dimension].label;
  return (
    <Block
      title="Kosten"
      hint="Je UTC-Tag, berechnet aus Tokens und Listenpreisen."
      aside={
        <ToggleGroup type="single" size="sm" variant="outline" value={dimension} onValueChange={(next) => next && setDimension(next as Dimension)} aria-label="Aufschlüsseln nach">
          {(Object.keys(DIMENSIONS) as Dimension[]).map((key) => (
            <ToggleGroupItem key={key} value={key}>
              {DIMENSIONS[key].label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      }
    >
      {groups.length ? (
        <>
          {total > 0 ? (
            <Box>
              <DayChart label={`Kosten je Tag nach ${label}`} days={summary.days} series={seriesOf(groups, summary.days)} unit="usd" />
            </Box>
          ) : null}
          <ul className={listBox}>
            {groups.map((group) => (
              <li key={`${dimension}:${groupKey(group)}`}>
                <GroupRow group={group} color={colors.get(groupKey(group)) ?? "chart-rest"} totalUsd={total} partsLabel={DIMENSIONS[dimension].parts} />
              </li>
            ))}
          </ul>
        </>
      ) : (
        <Nothing>Keine Aufrufe im Zeitraum.</Nothing>
      )}
    </Block>
  );
}
