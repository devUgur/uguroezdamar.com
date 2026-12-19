import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";

import { cn } from "@ugur/core";

/**
 * On a touch screen every size answers to a finger: an invisible frame around the button widens what can be hit to
 * about 44px, without changing how the button looks or what it takes in the layout.
 */
const buttonVariants = cva(
  "relative pointer-coarse:after:absolute inline-flex items-center justify-center gap-2 rounded-md text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        primary: "bg-primary text-primary-foreground hover:bg-primary/90",
        secondary: "border border-border bg-secondary text-secondary-foreground hover:bg-secondary/80",
        outline: "border border-border bg-background hover:bg-accent hover:text-accent-foreground",
        ghost: "hover:bg-accent hover:text-accent-foreground",
        destructive: "bg-destructive text-destructive-foreground hover:bg-destructive/90",
        link: "underline-offset-4 hover:underline",
      },
      size: {
        default: "px-3 py-2 pointer-coarse:after:-inset-1",
        sm: "h-8 gap-1.5 px-2.5 whitespace-nowrap pointer-coarse:after:-inset-1.5",
        xs: "h-6 gap-1 px-2 text-xs whitespace-nowrap pointer-coarse:after:-inset-2.5 [&_svg:not([class*='size-'])]:size-3",
        icon: "size-9 shrink-0 pointer-coarse:after:-inset-1",
        "icon-sm": "size-8 shrink-0 pointer-coarse:after:-inset-1.5",
        "icon-xs": "size-6 shrink-0 pointer-coarse:after:-inset-2.5 [&_svg:not([class*='size-'])]:size-3.5",
      },
    },
    defaultVariants: { variant: "primary", size: "default" },
  },
);

/** The button of all apps. `asChild` gives its look to the child, a link for example. */
function Button({ variant, size, asChild = false, className, ...props }: React.ComponentProps<"button"> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "button";
  return <Comp data-slot="button" className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}

export { Button, buttonVariants };
