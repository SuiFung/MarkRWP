import React,{ useEffect,useRef,useState } from "react"
import type { RawEditorHandle } from "~components/raw-editor"
import {
  clampSplitPercent,
  getSplitMinWidth,
  MIN_SPLIT_PANE_WIDTH,
  setSplitPercent,
} from "~lib/markdown-mode"

type SidebarState = { leftOpen: boolean; outlineOpen: boolean }

interface UseContentSplitPaneOptions {
  initialSplitPercent: number
  initialSidebarState: { stateBeforeSplit: SidebarState | null; wasSplitView: boolean }
  isSplitView: boolean
  leftOpen: boolean
  setLeftOpen: React.Dispatch<React.SetStateAction<boolean>>
  outlineOpen: boolean
  setOutlineOpen: React.Dispatch<React.SetStateAction<boolean>>
}

// The Split divider's position, shared by documents and the New Draft tab.
export function useSplitPercent(initialSplitPercent: number) {
  const [previewPercent, setPreviewPercent] = useState(initialSplitPercent)
  const previewPercentRef = useRef(initialSplitPercent)
  const splitContainerRef = useRef<HTMLDivElement>(null)

  const updateSplitFromClientX = (clientX: number) => {
    const container = splitContainerRef.current
    if (!container) return
    const rect = container.getBoundingClientRect()
    const desired = ((rect.right - clientX) / rect.width) * 100
    previewPercentRef.current = clampSplitPercent(desired, rect.width)
    setPreviewPercent(previewPercentRef.current)
  }

  // Dragging updates on every pointer move, so the split is stored once it settles.
  const storeSplitPercent = () => {
    void setSplitPercent(previewPercentRef.current).catch(() => undefined)
  }

  const adjustSplitBy = (delta: number) => {
    const width =
      splitContainerRef.current?.getBoundingClientRect().width ??
      MIN_SPLIT_PANE_WIDTH * 2
    previewPercentRef.current = clampSplitPercent(previewPercentRef.current + delta, width)
    setPreviewPercent(previewPercentRef.current)
    storeSplitPercent()
  }

  return {
    previewPercent,
    splitContainerRef,
    splitMinWidth: getSplitMinWidth(previewPercent),
    updateSplitFromClientX,
    storeSplitPercent,
    adjustSplitBy,
  }
}

type ScrollAnchor = [source: number, preview: number]

function mapScrollOffset(offset: number, anchors: ScrollAnchor[], from: 0 | 1) {
  const to = from === 0 ? 1 : 0
  const next = anchors.findIndex(anchor => anchor[from] >= offset)
  const end = next === -1 ? anchors.length - 1 : next
  if (end === 0) return anchors[0][to]
  const before = anchors[end - 1]
  const after = anchors[end]
  const progress = (offset - before[from]) / (after[from] - before[from])
  return before[to] + progress * (after[to] - before[to])
}

export function connectSplitScroll(
  source: HTMLElement,
  preview: HTMLElement,
  getSourceLineOffsets: RawEditorHandle["getSourceLineOffsets"],
  canSync: () => boolean,
) {
  const lastTop = new Map([[source, source.scrollTop], [preview, preview.scrollTop]])
  let previewMarkers: { line: number; offset: number }[] | null = null
  let measuredWidth = 0
  let measuredHeight = 0
  const invalidateMarkers = () => { previewMarkers = null }
  const observer = new MutationObserver(invalidateMarkers)
  observer.observe(preview, { subtree: true, childList: true, attributes: true, attributeFilter: ["open", "class", "data-source-line"] })
  preview.addEventListener("load", invalidateMarkers, true)

  // Map blocks at the top of the shared visible area, below the editor toolbar.
  const viewportTop = (pane: HTMLElement) => pane.getBoundingClientRect().top + pane.clientTop
  const measureAnchors = (): ScrollAnchor[] => {
    const shift = viewportTop(source) - viewportTop(preview)
    const sourceInset = Math.max(0, -shift)
    const previewInset = Math.max(0, shift)
    const sourceHeight = source.scrollHeight
    const previewHeight = preview.scrollHeight
    if (!previewMarkers || measuredWidth !== preview.clientWidth || measuredHeight !== previewHeight) {
      measuredWidth = preview.clientWidth
      measuredHeight = previewHeight
      const previewTop = viewportTop(preview) - preview.scrollTop
      previewMarkers = Array.from(preview.querySelectorAll<HTMLElement>("[data-source-line]")).flatMap(marker => {
        if (marker.closest("[data-reload-removed], .is-expanded") || marker.getClientRects().length === 0) return []
        return [{ line: Number(marker.dataset.sourceLine), offset: marker.getBoundingClientRect().top - previewTop }]
      })
    }
    const sourceOffsets = getSourceLineOffsets(previewMarkers.map(marker => marker.line))
    const anchors: ScrollAnchor[] = [[0, 0]]
    previewMarkers.forEach(({ offset }, index) => {
      const lineTop = sourceOffsets[index]
      if (lineTop === undefined) return
      const sourceOffset = lineTop - sourceInset
      const previewOffset = offset - previewInset
      // Nested blocks can share a line or a position. Keep the first anchor at each position.
      const previous = anchors[anchors.length - 1]
      if (sourceOffset <= previous[0] || previewOffset <= previous[1]) return
      if (lineTop >= sourceHeight || offset >= previewHeight) return
      anchors.push([sourceOffset, previewOffset])
    })
    if (anchors.length > 1) anchors.push([sourceHeight - sourceInset, previewHeight - previewInset])
    return anchors
  }

  const sync = (from: HTMLElement, to: HTMLElement) => {
    const fromRange = from.scrollHeight - from.clientHeight
    const toRange = to.scrollHeight - to.clientHeight
    if (!canSync() || fromRange <= 0 || toRange <= 0) return
    const offset = from.scrollTop
    let top = 0
    if (offset >= fromRange - 1) top = toRange
    else if (offset > 0) {
      const anchors = measureAnchors()
      const mapped = anchors.length > 1
        ? mapScrollOffset(offset, anchors, from === source ? 0 : 1)
        : offset / fromRange * toRange
      top = Math.round(Math.max(0, Math.min(toRange, mapped)))
    }
    if (Math.abs(top - to.scrollTop) < 1) return
    to.scrollTop = top
    // Remember the actual value so the scroll event from this write does not
    // move the pane the user is scrolling.
    lastTop.set(to, to.scrollTop)
  }

  const follow = (from: HTMLElement, to: HTMLElement) => {
    if (from.scrollTop === lastTop.get(from)) return
    lastTop.set(from, from.scrollTop)
    sync(from, to)
  }

  // CodeMirror adjusts scrollTop after measuring newly visible wrapped lines.
  // During an outline jump that correction must not move the preview back.
  let jumpFrame = 0
  const fromSource = () => {
    if (!jumpFrame) follow(source, preview)
  }
  const fromPreview = () => follow(preview, source)
  source.addEventListener("scroll", fromSource, { passive: true })
  preview.addEventListener("scroll", fromPreview, { passive: true })

  return {
    syncOutlineJump() {
      if (jumpFrame) cancelAnimationFrame(jumpFrame)
      lastTop.set(preview, preview.scrollTop)
      sync(preview, source)
      jumpFrame = requestAnimationFrame(() => {
        jumpFrame = requestAnimationFrame(() => {
          jumpFrame = 0
          sync(preview, source)
          lastTop.set(source, source.scrollTop)
        })
      })
    },
    syncFromSource: () => sync(source, preview),
    syncFromPreview: () => sync(preview, source),
    disconnect() {
      if (jumpFrame) cancelAnimationFrame(jumpFrame)
      observer.disconnect()
      preview.removeEventListener("load", invalidateMarkers, true)
      source.removeEventListener("scroll", fromSource)
      preview.removeEventListener("scroll", fromPreview)
    },
  }
}

export function useSplitScroll({ enabled, sourceVisible, editorRef, previewRef, renderedContent, sourceContent }: {
  enabled: boolean
  sourceVisible: boolean
  editorRef: React.RefObject<RawEditorHandle>
  previewRef: React.RefObject<HTMLDivElement>
  renderedContent: string | null
  sourceContent: string
}) {
  const sourceWasVisible = useRef(false)
  const connectionRef = useRef<ReturnType<typeof connectSplitScroll> | null>(null)
  const sourceMatchesPreview = useRef(false)
  sourceMatchesPreview.current = renderedContent === sourceContent

  useEffect(() => {
    const wasSourceVisible = sourceWasVisible.current
    sourceWasVisible.current = sourceVisible
    const editor = editorRef.current
    const source = editor?.getScrollElement()
    const preview = previewRef.current
    if (!enabled || !editor || !source || !preview) return

    // At scrollTop zero neither pane can scroll backwards to align the first line.
    const alignStart = () => {
      const gap = source.getBoundingClientRect().top - preview.getBoundingClientRect().top
      preview.style.setProperty("--split-source-top", `${gap + (editor.getSourceLineOffsets([1])[0] ?? 0)}px`)
    }
    alignStart()
    const resize = new ResizeObserver(alignStart)
    resize.observe(source)
    const connection = connectSplitScroll(source, preview, editor.getSourceLineOffsets, () => sourceMatchesPreview.current)
    connectionRef.current = connection
    // Wait for the first Preview render before reading either scroll range.
    const frame = requestAnimationFrame(wasSourceVisible ? connection.syncFromSource : connection.syncFromPreview)
    return () => {
      cancelAnimationFrame(frame)
      resize.disconnect()
      preview.style.removeProperty("--split-source-top")
      connection.disconnect()
      connectionRef.current = null
    }
  }, [enabled, sourceVisible, editorRef, previewRef])

  useEffect(() => {
    if (!enabled) return
    // Editing can change the rendered height without moving the source scroller.
    const frame = requestAnimationFrame(() => {
      const source = editorRef.current?.getScrollElement()
      if (source?.contains(document.activeElement)) connectionRef.current?.syncFromSource()
    })
    return () => cancelAnimationFrame(frame)
  }, [enabled, editorRef, renderedContent])

  return () => connectionRef.current?.syncOutlineJump()
}

export function useContentSplitPane({
  initialSplitPercent,
  initialSidebarState,
  isSplitView,
  leftOpen,
  setLeftOpen,
  outlineOpen,
  setOutlineOpen,
}: UseContentSplitPaneOptions) {
  const split = useSplitPercent(initialSplitPercent)
  const sidebarStateBeforeSplitRef = useRef(initialSidebarState.stateBeforeSplit)
  const wasSplitViewRef = useRef(initialSidebarState.wasSplitView)

  // Split view needs the width, so both sidebars close on entry and reopen on exit.
  useEffect(() => {
    if (isSplitView === wasSplitViewRef.current) return
    wasSplitViewRef.current = isSplitView

    if (isSplitView) {
      sidebarStateBeforeSplitRef.current = { leftOpen, outlineOpen }
      setLeftOpen(false)
      setOutlineOpen(false)
      return
    }

    const previousState = sidebarStateBeforeSplitRef.current
    sidebarStateBeforeSplitRef.current = null
    if (!previousState) return
    setLeftOpen(previousState.leftOpen)
    setOutlineOpen(previousState.outlineOpen)
  }, [isSplitView])

  return split
}
