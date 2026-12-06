// shadcn/ui skeleton (new-york-v4), fetched with the shadcn CLI; imports point at this package.

import { cn } from "@ugur/core"

function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      className={cn("animate-pulse rounded-md bg-accent", className)}
      {...props}
    />
  )
}

export { Skeleton }
