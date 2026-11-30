import { useRef, useState } from "react"
import * as Dialog from "@radix-ui/react-dialog"
import { Smile } from "lucide-react"
import emojiGroups from "unicode-emoji-json/data-by-group.json"

import { t } from "~lib/i18n"

const categories = [
  ["Common", []],
  ["People", ["smileys_emotion", "people_body"]],
  ["Nature", ["animals_nature"]],
  ["Food", ["food_drink"]],
  ["Activities", ["activities"]],
  ["Travel", ["travel_places"]],
  ["Objects", ["objects"]],
  ["Symbols", ["symbols"]],
  ["Flags", ["flags"]],
] as const

const emojis = emojiGroups.flatMap((group) => group.emojis)
const common = "😀 😃 😄 😁 😆 😂 🙂 🙃 😉 😊 😍 😎 🤔 🤗 🙈 👍 👎 👏 🙌 🙏 🤝 💪 ✅ ❌ ⚠️ ℹ️ 🔴 🟠 🟡 🟢 🔵 🟣 ❤️ 💙 💚 ⭐ ✨ 🔥 💡 💬 📌 📝 📄 📎 📚 🎉 🚀 🛠️ 🔗 🔍 📷 💻 ⏰ 📊 🧪 🌱".split(" ")
const commonEmojis = common.flatMap((emoji) => {
  const match = emojis.find((entry) => entry.emoji === emoji)
  return match ? [match] : []
})

interface Props {
  buttonClassName: string
  insert: (emoji: string) => void
}

export function EditorEmojiPicker({ buttonClassName, insert }: Props) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState("")
  const [category, setCategory] = useState<number>(0)
  const inserted = useRef(false)
  const [label, groupIds] = categories[category]
  const query = search.trim().toLowerCase()
  const results = query
    ? emojis.filter(({ emoji, name }) => emoji === query || name.toLowerCase().includes(query))
    : category === 0 ? commonEmojis : emojiGroups.filter((group) => groupIds.some((id) => group.slug === id)).flatMap((group) => group.emojis)

  return (
    <Dialog.Root modal={false} open={open} onOpenChange={(next) => {
      setOpen(next)
      if (next) {
        setSearch("")
        setCategory(0)
        inserted.current = false
      }
    }}>
      <Dialog.Trigger asChild>
        <button type="button" className={buttonClassName} aria-label={t("Insert emoji")} data-tooltip={t("Insert emoji")}>
          <Smile size={14} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </Dialog.Trigger>
      <Dialog.Content
        aria-describedby={undefined}
        onCloseAutoFocus={(event) => { if (inserted.current) event.preventDefault() }}
        className="absolute inset-x-0 top-full z-30 max-w-[30rem] rounded-lg border bg-background p-3 text-foreground shadow-lg">
        <Dialog.Title className="sr-only">{t("Choose an emoji")}</Dialog.Title>
        <input
          type="search"
          aria-label={t("Search emoji")}
          placeholder={t("Search emoji")}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className="w-full rounded-md border bg-background px-2.5 py-2 text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <div role="group" aria-label={t("Emoji categories")} className="my-2 grid grid-cols-3 gap-0.5 border-b pb-2">
          {categories.map(([name], index) => (
            <button
              key={name}
              type="button"
              aria-pressed={category === index && !query}
              className="rounded-md px-1 py-1.5 text-xs hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-accent"
              onClick={() => { setSearch(""); setCategory(index) }}>
              {t(name)}
            </button>
          ))}
        </div>
        <p className="px-1 pb-1.5 text-xs font-semibold">{query ? t("Search results") : t(label)}</p>
        <div role="group" aria-label={t("Emoji results")} className="grid max-h-[min(20rem,40dvh)] grid-cols-6 gap-0.5 overflow-y-auto sm:grid-cols-8">
          {results.map(({ emoji, name }) => (
            <button
              key={emoji}
              type="button"
              aria-label={t("Insert {0}", [name])}
              data-tooltip={name}
              className="h-10 min-w-0 rounded-md text-2xl leading-none hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => {
                inserted.current = true
                setOpen(false)
                insert(emoji)
              }}>
              {emoji}
            </button>
          ))}
        </div>
        {results.length === 0 && <p className="px-1 py-2 text-xs text-muted-foreground">{t("No emoji found")}</p>}
      </Dialog.Content>
    </Dialog.Root>
  )
}
