import { Code, Columns2, Eye } from "lucide-react"

import { t } from "~lib/i18n"
import type { MarkdownMode } from "~lib/markdown-mode"

const modes = [
  ["preview", "Preview", Eye],
  ["split", "Split", Columns2],
  ["source", "Source", Code],
] as const

interface MarkdownModeSwitchProps {
  mode: MarkdownMode
  onSelect: (mode: MarkdownMode) => void
  className?: string
}

export function MarkdownModeSwitch({ mode, onSelect, className = "" }: MarkdownModeSwitchProps) {
  return (
    <div
      role="group"
      aria-label={t("Markdown display mode")}
      className={`flex h-8 shrink-0 items-center gap-0.5 rounded-md border p-0.5 ${className}`}>
      {modes.map(([nextMode, label, Icon]) => (
        <button
          key={nextMode}
          type="button"
          onClick={() => onSelect(nextMode)}
          data-tooltip={t(label)}
          aria-label={t("{0} mode", [t(label)])}
          aria-pressed={mode === nextMode}
          className="inline-flex h-full w-7 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-pressed:bg-accent aria-pressed:text-accent-foreground">
          <Icon size={12} aria-hidden="true" />
        </button>
      ))}
    </div>
  )
}
