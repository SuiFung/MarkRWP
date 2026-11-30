"use client"

import * as React from "react"
import * as TooltipPrimitive from "@radix-ui/react-tooltip"

import { TOOLTIP_HOVER_DELAY_MS } from "~lib/control-tooltip"
import { cn } from "~lib/utils"

const HoverableContentContext = React.createContext(false)

function TooltipProvider({ children, disableHoverableContent = false }: {
  children: React.ReactNode
  disableHoverableContent?: boolean
}) {
  return <HoverableContentContext.Provider value={disableHoverableContent}>{children}</HoverableContentContext.Provider>
}

function Tooltip(props: React.ComponentPropsWithoutRef<typeof TooltipPrimitive.Root>) {
  const disableHoverableContent = React.useContext(HoverableContentContext)
  // A separate provider per trigger keeps Radix from skipping the delay when
  // the pointer moves straight from one open tooltip to another control.
  return (
    <TooltipPrimitive.Provider delayDuration={TOOLTIP_HOVER_DELAY_MS} skipDelayDuration={0} disableHoverableContent={disableHoverableContent}>
      <TooltipPrimitive.Root {...props} />
    </TooltipPrimitive.Provider>
  )
}

const TooltipTrigger = TooltipPrimitive.Trigger

const TooltipContent = React.forwardRef<
  React.ElementRef<typeof TooltipPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TooltipPrimitive.Content>
>(({ className, sideOffset = 4, ...props }, ref) => {
  const passive = React.useContext(HoverableContentContext)
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        ref={ref}
        sideOffset={sideOffset}
        data-markside-passive-tooltip={passive ? "" : undefined}
        className={cn(
          "z-[9999] overflow-hidden rounded-md border bg-background px-3 py-1.5 text-sm text-foreground shadow-md animate-in fade-in-0 zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 origin-[--radix-tooltip-content-transform-origin]",
          className
        )}
        {...props}
      />
    </TooltipPrimitive.Portal>
  )
})
TooltipContent.displayName = TooltipPrimitive.Content.displayName

export { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider }
