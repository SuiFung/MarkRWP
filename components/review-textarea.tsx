import { forwardRef, useRef, useState, type ComponentPropsWithoutRef } from "react"

type Props = Omit<ComponentPropsWithoutRef<"textarea">, "value" | "onChange"> & {
  value: string
  onCommit: (field: HTMLTextAreaElement) => void
}

// Keep the IME's marked text local. Saving a partial composition can feed
// unfinished Pinyin back into the field when the review store refreshes.
export const ReviewTextarea = forwardRef<HTMLTextAreaElement, Props>(function ReviewTextarea(
  { value, onCommit, onKeyDown, ...props }, ref,
) {
  const composing = useRef(false)
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <textarea
      {...props}
      ref={ref}
      value={draft ?? value}
      onCompositionStart={event => {
        composing.current = true
        setDraft(event.currentTarget.value)
      }}
      onChange={event => {
        const field = event.currentTarget
        if (composing.current) setDraft(field.value)
        else if (field.value !== value) onCommit(field)
      }}
      onCompositionEnd={event => {
        composing.current = false
        setDraft(null)
        if (event.currentTarget.value !== value) onCommit(event.currentTarget)
      }}
      onKeyDown={event => {
        if (composing.current || event.nativeEvent.isComposing || event.keyCode === 229) {
          event.stopPropagation()
          return
        }
        onKeyDown?.(event)
      }}
    />
  )
})
