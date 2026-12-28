import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, type ComponentPropsWithoutRef } from "react"

type Props = Omit<ComponentPropsWithoutRef<"textarea">, "value" | "onChange"> & {
  value: string
  onCommit: (field: HTMLTextAreaElement) => void
}

export const ReviewTextarea = forwardRef<HTMLTextAreaElement, Props>(function ReviewTextarea(
  { value, onCommit, onKeyDown, ...props }, ref,
) {
  const composing = useRef(false)
  const input = useRef<HTMLTextAreaElement>(null)
  useImperativeHandle(ref, () => input.current!, [])

  // Let the browser own the marked text and caret. Replaying the previous
  // review value between compositionend and its update moves the caret to EOF.
  useLayoutEffect(() => {
    const field = input.current
    if (field && !composing.current && field.value !== value) field.value = value
  }, [value])

  return (
    <textarea
      {...props}
      ref={input}
      defaultValue={value}
      onCompositionStart={() => {
        composing.current = true
      }}
      onChange={event => {
        const field = event.currentTarget
        if (!composing.current && field.value !== value) onCommit(field)
      }}
      onCompositionEnd={event => {
        composing.current = false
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
