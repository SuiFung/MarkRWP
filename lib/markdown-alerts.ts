// Keep GitHub's Important and Caution distinct even though Obsidian treats
// them as aliases. The remaining aliases share their canonical title and icon.
export const alertTitles = {
  note: "Note",
  tip: "Tip",
  important: "Important",
  warning: "Warning",
  caution: "Caution",
  question: "Question",
  abstract: "Abstract",
  info: "Info",
  todo: "Todo",
  success: "Success",
  failure: "Failure",
  danger: "Danger",
  bug: "Bug",
  example: "Example",
  quote: "Quote",
} as const

export type AlertType = keyof typeof alertTitles

const aliases = new Map<string, AlertType>([
  ["summary", "abstract"], ["tldr", "abstract"],
  ["hint", "tip"], ["check", "success"], ["done", "success"],
  ["help", "question"], ["faq", "question"], ["attention", "warning"],
  ["fail", "failure"], ["missing", "failure"], ["error", "danger"], ["cite", "quote"],
])

export function resolveAlertType(marker: string): AlertType | undefined {
  const key = marker.toLowerCase()
  return Object.prototype.hasOwnProperty.call(alertTitles, key) ? key as AlertType : aliases.get(key)
}
