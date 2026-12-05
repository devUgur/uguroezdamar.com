"use client"

import * as React from "react"
import { cn } from "@ugur/core"
import { XIcon } from "lucide-react"
import { Dialog as DialogPrimitive } from "radix-ui"

import { useIsMobile } from "../hooks/use-mobile"
import { Button } from "./Button"
import { Drawer, DrawerClose, DrawerContent, DrawerDescription, DrawerTitle } from "./drawer"

interface StageDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The positioned element the dialog lies over; nothing is shown before it exists. */
  container: HTMLElement | null
  title: React.ReactNode
  description: string
  /** Beside the title: tools of the dialog. */
  toolbar?: React.ReactNode
  /** Where the dialog lies in its region. */
  className?: string
  /** Where it lies on a phone, where it is a drawer from below: its insets, with the drawer's data-[vaul-drawer-direction=bottom] prefix. */
  drawerClassName?: string
  children: React.ReactNode
}

const surface = "pointer-events-auto absolute flex flex-col overflow-hidden border border-border/60 text-foreground shadow-2xl outline-none"
/** Frosted where the world beside it goes on moving. */
const glass = "bg-background/80 backdrop-blur-md contrast-more:bg-background"
/**
 * The drawer is solid: it covers its region all but entirely, and a frosted surface that a finger moves has its blur
 * drawn anew in every frame, over whatever moves beneath; on a phone that is what makes it stutter.
 */
const solid = "bg-background"

/** The phone's frame: from below the bar to just above the edge, and down to put it away. */
const drawerFrame =
  "@container data-[vaul-drawer-direction=bottom]:inset-x-2 data-[vaul-drawer-direction=bottom]:top-16 data-[vaul-drawer-direction=bottom]:bottom-2 data-[vaul-drawer-direction=bottom]:mt-0 data-[vaul-drawer-direction=bottom]:max-h-none data-[vaul-drawer-direction=bottom]:rounded-2xl data-[vaul-drawer-direction=bottom]:border"

/**
 * A dialog over one region instead of the whole page: what lies beneath stays mounted, and everything outside of the
 * region stays usable. Only its own surface is frosted, and lightly, because what lies beneath may move (on a phone it is solid); StageBackdrop darkens what lies around it. Escape, the close
 * button and a click beside it close it; it takes the focus and gives it back. On a phone it is a drawer from below
 * that one drags down to close.
 */
function StageDialog({ open, onOpenChange, container, title, description, toolbar, className, drawerClassName, children }: StageDialogProps) {
  const content = React.useRef<HTMLDivElement>(null)
  const before = React.useRef<Element | null>(null)
  const phone = useIsMobile()
  if (!container) return null

  // The dialog itself, so no field of it opens a keyboard on the phone.
  const onOpenAutoFocus = (event: Event) => {
    event.preventDefault()
    before.current = document.activeElement
    content.current?.focus({ preventScroll: true })
  }
  // There is no trigger to go back to: whatever opened it gets the focus, unless one already moved on.
  const onCloseAutoFocus = (event: Event) => {
    event.preventDefault()
    if (document.activeElement === document.body && before.current instanceof HTMLElement) before.current.focus({ preventScroll: true })
  }
  const body = <div className="flex min-h-0 flex-1 flex-col">{children}</div>

  if (phone) {
    return (
      <Drawer open={open} onOpenChange={onOpenChange} modal={false} container={container}>
        <DrawerContent
          ref={content}
          data-slot="stage-dialog-content"
          onInteractOutside={(event) => event.preventDefault()}
          onOpenAutoFocus={onOpenAutoFocus}
          onCloseAutoFocus={onCloseAutoFocus}
          className={cn(surface, solid, drawerFrame, drawerClassName)}
        >
          <Header title={<DrawerTitle className={titleClass}>{title}</DrawerTitle>} description={<DrawerDescription className="sr-only">{description}</DrawerDescription>} toolbar={toolbar} close={<DrawerClose asChild>{closeButton}</DrawerClose>} narrow />
          {/* Dragged by its grip and header, not by its text: vaul captures the pointer on every press, and a captured pointer selects nothing; with a mouse its style makes the drawer unselectable. */}
          <div className="flex min-h-0 flex-1 select-text flex-col" onPointerDown={(event) => event.stopPropagation()}>
            {children}
          </div>
        </DrawerContent>
      </Drawer>
    )
  }

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange} modal={false}>
      <DialogPrimitive.Portal container={container}>
        <DialogPrimitive.Content
          data-slot="stage-dialog-content"
          ref={content}
          onInteractOutside={(event) => event.preventDefault()}
          onOpenAutoFocus={onOpenAutoFocus}
          onCloseAutoFocus={onCloseAutoFocus}
          className={cn(
            surface,
            glass,
            "rounded-2xl",
            "data-[state=open]:animate-in data-[state=open]:duration-300 data-[state=open]:ease-out data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=open]:slide-in-from-bottom-4",
            "data-[state=closed]:pointer-events-none data-[state=closed]:animate-out data-[state=closed]:duration-200 data-[state=closed]:ease-in data-[state=closed]:fill-mode-forwards data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=closed]:slide-out-to-bottom-4",
            "motion-reduce:data-[state=closed]:animate-none motion-reduce:data-[state=open]:animate-none",
            className
          )}
        >
          <Header title={<DialogPrimitive.Title className={titleClass}>{title}</DialogPrimitive.Title>} description={<DialogPrimitive.Description className="sr-only">{description}</DialogPrimitive.Description>} toolbar={toolbar} close={<DialogPrimitive.Close asChild>{closeButton}</DialogPrimitive.Close>} />
          {body}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

const titleClass = "truncate font-serif text-lg leading-none"

const closeButton = (
  <Button type="button" variant="ghost" size="icon-sm" aria-label="Schließen">
    <XIcon />
  </Button>
)

/** Title, tools and close: the same in the dialog and in the drawer, each with its own primitives. */
function Header({ title, description, toolbar, close, narrow = false }: { title: React.ReactNode; description: React.ReactNode; toolbar?: React.ReactNode; close: React.ReactNode; narrow?: boolean }) {
  return (
    <header
      className={cn(
        "shrink-0 items-center gap-x-3 gap-y-2 border-b border-border/60 px-4 py-2.5",
        // Narrow: one line; the title gives way, the tools and the close button keep their size.
        narrow ? "grid grid-cols-[minmax(0,1fr)_auto_auto] gap-x-2 pt-1" : "flex flex-wrap"
      )}
    >
      {/* In the grid no auto margin: it would size the title to its full length and lay it over the tools. */}
      <div className={cn("flex min-w-0 items-baseline gap-2", !narrow && "mr-auto")}>
        {title}
        {description}
      </div>
      {narrow ? <div className="flex justify-end">{toolbar}</div> : toolbar}
      {close}
    </header>
  )
}

/** Darkens the region around its dialogs, without blur. It stays in place, so one dialog can follow another under it. */
function StageBackdrop({ open, onClose, className }: { open: boolean; onClose: () => void; className?: string }) {
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-hidden
      data-slot="stage-backdrop"
      onClick={onClose}
      className={cn("absolute inset-0 cursor-default bg-black/15 transition-opacity duration-300 motion-reduce:transition-none dark:bg-black/30", open ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0", className)}
    />
  )
}

export { StageBackdrop, StageDialog }
