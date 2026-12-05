// shadcn/ui spinner (new-york-v4), fetched with the shadcn CLI; imports point at this package.

import { cn } from "@ugur/core"
import { Loader2Icon } from "lucide-react"

function Spinner({ className, ...props }: React.ComponentProps<"svg">) {
  return (
    <Loader2Icon
      role="status"
      aria-label="Loading"
      className={cn("size-4 animate-spin", className)}
      {...props}
    />
  )
}

export { Spinner }
