import { useEffect, useRef } from "react"
import { installImageViewers } from "~lib/mermaid"

export function ContentImage({ src, alt }: { src: string; alt: string }) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const host = ref.current
    if (!host) return
    const image = document.createElement("img")
    image.src = src
    image.alt = alt
    host.replaceChildren(image)
    return installImageViewers(host)
  }, [src, alt])

  return <div ref={ref} className="image-file-view h-full w-full" />
}
