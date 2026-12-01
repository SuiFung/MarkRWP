import { t } from "./i18n"

export function formatDocumentStats(source: string): string {
  const text = source
    .replace(/^---\s*\n[\s\S]*?\n---\s*(?:\n|$)/, " ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/```[^\n]*|~~~[^\n]*|https?:\/\/\S+/g, " ")
  const words = text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]|[\p{L}\p{N}]+(?:['’.-][\p{L}\p{N}]+)*/gu)?.length ?? 0
  const readingTime = words > 0 && words < 200
    ? "<1"
    : String(Math.ceil(words / 200))

  return t(words === 1 ? "{0} word · {1} min read" : "{0} words · {1} min read", [words.toLocaleString("en-US"), readingTime])
}
