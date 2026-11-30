"use client"

import * as React from "react"
import { cn } from "@ugur/core"
import { XIcon } from "lucide-react"
import { Dialog as DialogPrimitive } from "radix-ui"

import { Button } from "./Button"

interface StageDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The positioned element the dialog covers; nothing is shown before it exists. */
  container: HTMLElement | null
  title: React.ReactNode
  description: string
  /** Beside the title: tools of the dialog. */
  toolbar?: React.ReactNode
  className?: string
  children: React.ReactNode
}

/**
 * A dialog over one region instead of the whole page: what lies beneath stays mounted, and everything outside of the
 * region stays usable. Escape, the close button and a click beside it close it; it takes the focus and gives it back.
 */
function StageDialog({ open, onOpenChange, container, title, description, toolbar, className, children }: StageDialogProps) {
  const content = React.useRef<HTMLDivElement>(null)
  const before = React.useRef<Element | null>(null)
  if (!container) return null
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange} modal={false}>
      <DialogPrimitive.Portal container={container}>
        <button type="button" tabIndex={-1} aria-hidden data-slot="stage-dialog-backdrop" onClick={() => onOpenChange(false)} className="pointer-events-auto absolute inset-0 animate-in cursor-default bg-background/25 backdrop-blur-xs duration-300 fade-in-0" />
        <DialogPrimitive.Content
          data-slot="stage-dialog-content"
          ref={content}
          onInteractOutside={(event) => event.preventDefault()}
          // The dialog itself, so no field of it opens a keyboard on the phone.
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            before.current = document.activeElement
            content.current?.focus({ preventScroll: true })
          }}
          // There is no trigger to go back to: whatever opened it gets the focus, unless one already moved on.
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            if (document.activeElement === document.body && before.current instanceof HTMLElement) before.current.focus({ preventScroll: true })
          }}
          className={cn(
            "pointer-events-auto absolute flex flex-col overflow-hidden rounded-xl border border-border/60 bg-background/55 text-foreground shadow-2xl outline-none backdrop-blur-2xl backdrop-saturate-150 duration-200 contrast-more:bg-background data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95",
            className
          )}
        >
          <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border/60 px-4 py-2.5">
            <div className="mr-auto flex min-w-0 items-baseline gap-2">
              <DialogPrimitive.Title className="truncate font-serif text-lg leading-none">{title}</DialogPrimitive.Title>
              <DialogPrimitive.Description className="sr-only">{description}</DialogPrimitive.Description>
            </div>
            {toolbar}
            <DialogPrimitive.Close asChild>
              <Button type="button" variant="ghost" size="icon-sm" aria-label="Schließen">
                <XIcon />
              </Button>
            </DialogPrimitive.Close>
          </header>
          <div className="flex min-h-0 flex-1 flex-col">{children}</div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

export { StageDialog }
