/**
 * Choices side by side in one track, the chosen one raised: the tabs of a window and the ways to show its content. For
 * ToggleGroup and ToggleGroupItem; the group keeps its keyboard and its states.
 */
export const segmentTrack = "gap-0.5 rounded-lg border border-border/60 bg-muted/60 p-0.5 shadow-none";

export const segmentItem =
  "h-7 gap-1.5 rounded-md border-0 px-2.5 text-muted-foreground transition-[background-color,color,box-shadow] hover:bg-background/60 hover:text-foreground data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:shadow-sm [&_svg]:size-3.5";

/** The number beside a choice. */
export const segmentCount = "font-mono text-[0.6875rem] leading-none text-muted-foreground tabular-nums";
