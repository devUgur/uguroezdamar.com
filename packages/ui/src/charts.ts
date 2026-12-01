/** Charts stand apart from the main entry: they bring recharts, which only the pages that draw should load. */
export {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "./primitives/chart";
export { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
