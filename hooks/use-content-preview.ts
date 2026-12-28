import katexCssText from "data-text:~lib/katex-bundle.css"
import React,{ useEffect } from "react"
import { noteClasses, parseFrontmatter, renderFrontmatterHTML } from "~lib/frontmatter"
import type { DirectoryEntry } from "~lib/directory-catalog"
import { findTarget, installObsidianPreview, revealTarget } from "~lib/obsidian-preview"
import { applyHeadingNumbers } from "~lib/heading-numbering"
import { parkHtmlEmbedFrames,renderHtmlEmbeds } from "~lib/html-embed"
import { headingIdFromHash,normalizeHeadingLinks,resolveActiveOutlineHeading,type Heading } from "~lib/headings"
import type { InterfaceLanguage } from "~lib/i18n"
import { addDefaultDetailsSummaries,getDetailsOpenStates,md,mountQuestionCard,restoreDetailsOpenStates,sanitizeRenderedMarkdown,type QuestionCard } from "~lib/markdown"
import {
  resolveModeTransition,
  setMarkdownMode,
  type MarkdownMode
} from "~lib/markdown-mode"
import { installImageViewers, renderMermaidBlocks } from "~lib/mermaid"
import {
  type ReadabilitySection
} from "~lib/readability"
import { READABILITY_CHECK_ENABLED } from "~lib/readability-service"
import { showReloadChanges } from "~lib/reload-changes"
import { highlightCodeBlocks } from "~lib/shiki"
import {
  resolveDocumentLinkHref,
  resolveImageSrc
} from "~lib/url"

function injectKatexStyles() {
  if (document.getElementById("markside-katex-styles")) return
  const styleEl = document.createElement("style")
  styleEl.id = "markside-katex-styles"
  styleEl.textContent = katexCssText
  document.head.appendChild(styleEl)
}

interface UseContentPreviewOptions {
  vaultDirectory: DirectoryEntry | null
  interfaceLanguage: InterfaceLanguage
  mode: MarkdownMode
  isMdFile: boolean
  cancelPreviewUpdate: () => void
  pendingDraftSyncRef: React.MutableRefObject<boolean>
  draftRef: React.MutableRefObject<string>
  content: string | null
  setContent: React.Dispatch<React.SetStateAction<string | null>>
  setDraft: React.Dispatch<React.SetStateAction<string>>
  setMode: React.Dispatch<React.SetStateAction<MarkdownMode>>
  contentRef: React.RefObject<HTMLDivElement>
  cancelPreviewEnhancement: () => void
  setHeadings: React.Dispatch<React.SetStateAction<Heading[]>>
  setReadabilityMounts: React.Dispatch<React.SetStateAction<{ heading: HTMLElement; mount: HTMLSpanElement; section: ReadabilitySection; }[]>>
  setQuestionCards: React.Dispatch<React.SetStateAction<QuestionCard[]>>
  renderedFileUrlRef: React.MutableRefObject<string | null>
  fileUrl: string
  imageReloadVersion: number
  previewEnhancementRef: React.MutableRefObject<number | null>
  setReviewRenderVersion: React.Dispatch<React.SetStateAction<number>>
  changesVisible: boolean
  reloadComparison: { before: string; after: string; } | null
  isSplitView: boolean
  previewEnhancementSchedulerRef: React.MutableRefObject<{ schedule(callback: () => void): void; cancel(): void; } | null>
  readabilitySections: ReadabilitySection[]
  readabilityMounts: { heading: HTMLElement; mount: HTMLSpanElement; section: ReadabilitySection; }[]
  previewScrollRef: React.RefObject<HTMLDivElement>
  numberHeadings: boolean
  previewVisible: boolean
  setActiveHeadingId: React.Dispatch<React.SetStateAction<string | null>>
  headings: Heading[]
}

export function useContentPreview({
  vaultDirectory,
  interfaceLanguage,
  mode,
  isMdFile,
  cancelPreviewUpdate,
  pendingDraftSyncRef,
  draftRef,
  content,
  setContent,
  setDraft,
  setMode,
  contentRef,
  cancelPreviewEnhancement,
  setHeadings,
  setReadabilityMounts,
  setQuestionCards,
  renderedFileUrlRef,
  fileUrl,
  imageReloadVersion,
  previewEnhancementRef,
  setReviewRenderVersion,
  changesVisible,
  reloadComparison,
  isSplitView,
  previewEnhancementSchedulerRef,
  readabilitySections,
  readabilityMounts,
  previewScrollRef,
  numberHeadings,
  previewVisible,
  setActiveHeadingId,
  headings,
}: UseContentPreviewOptions) {
  const previousRenderRef = React.useRef<{
    content: string
    fileUrl: string
    interfaceLanguage: InterfaceLanguage
    changesVisible: boolean
    reloadComparison: UseContentPreviewOptions["reloadComparison"]
    imageReloadVersion: number
  } | null>(null)
  const selectMode = (nextMode: MarkdownMode) => {
    if (nextMode === mode) return
    cancelPreviewUpdate()
    pendingDraftSyncRef.current = false
    const next = resolveModeTransition({
      currentMode: mode,
      nextMode,
      content,
      draft: draftRef.current,
    })
    if (next.content !== content) setContent(next.content)
    if (next.draft !== draftRef.current) {
      setDraft(next.draft)
      draftRef.current = next.draft
    }
    setMode(next.mode)
    void setMarkdownMode(next.mode).catch(() => undefined)
  }

  useEffect(() => {
    if (!contentRef.current) return
    cancelPreviewEnhancement()
    // Only Markdown is rendered; other files would otherwise run as raw HTML in
    // the hidden Preview, where an HTML file's <style> restyles Markside itself.
    if (content === null || !isMdFile) {
      contentRef.current.replaceChildren()
      previousRenderRef.current = null
      setHeadings([])
      setReadabilityMounts([])
      setQuestionCards([])
      return
    }
    const previous = previousRenderRef.current
    const onlyLanguageChanged = previous && previous.interfaceLanguage !== interfaceLanguage &&
      previous.content === content && previous.fileUrl === fileUrl &&
      previous.changesVisible === changesVisible && previous.reloadComparison === reloadComparison &&
      previous.imageReloadVersion === imageReloadVersion
    const detailsOpenStates = onlyLanguageChanged ? getDetailsOpenStates(contentRef.current) : null
    previousRenderRef.current = { content, fileUrl, interfaceLanguage, changesVisible, reloadComparison, imageReloadVersion }
    const isNewFile = renderedFileUrlRef.current !== fileUrl
    const { data, body } = parseFrontmatter(content)
    const fmHTML = renderFrontmatterHTML(data)
    const bodyStart = content.length - body.length
    const sourceLineOffset =
      content.slice(0, bodyStart).split("\n").length - 1
    if (!changesVisible) parkHtmlEmbedFrames(contentRef.current)
    contentRef.current.innerHTML = sanitizeRenderedMarkdown(fmHTML + md.render(body, { sourceLineOffset }))
    addDefaultDetailsSummaries(contentRef.current)
    if (detailsOpenStates) restoreDetailsOpenStates(contentRef.current, detailsOpenStates)
    if (contentRef.current.querySelector(".katex")) injectKatexStyles()

    // Re-resolve image src attributes against the rendered file's directory.
    // The browser resolves relative paths against the address bar URL, which may
    // differ from the file being rendered when navigating via the sidebar.
    contentRef.current.querySelectorAll<HTMLImageElement>("img").forEach(img => {
      const src = img.getAttribute("src")
      if (src) img.src = resolveImageSrc(src, fileUrl, imageReloadVersion)
    })
    normalizeHeadingLinks(contentRef.current)
    contentRef.current.querySelectorAll<HTMLAnchorElement>("a[href]").forEach(anchor => {
      const href = anchor.getAttribute("href")
      if (href) anchor.href = resolveDocumentLinkHref(href, fileUrl)
    })

    const renderedContent = contentRef.current
    // Embeds load now rather than with the deferred enhancements, so a frame
    // kept across a Split update returns before the next paint.
    if (!changesVisible) void renderHtmlEmbeds(renderedContent, fileUrl, imageReloadVersion)
    const scheduleEnhancement = () => {
      previewEnhancementRef.current = window.requestIdleCallback(
        () => {
          previewEnhancementRef.current = null
          void Promise.all([
            highlightCodeBlocks(renderedContent),
            renderMermaidBlocks(renderedContent),
          ]).then(() => setReviewRenderVersion((version) => version + 1))
        },
        { timeout: 250 }
      )
    }
    if (changesVisible) {
      const beforeRoot = document.createElement("div")
      const previous = parseFrontmatter(reloadComparison!.before)
      beforeRoot.innerHTML = sanitizeRenderedMarkdown(renderFrontmatterHTML(previous.data) + md.render(previous.body))
      addDefaultDetailsSummaries(beforeRoot)
      if (beforeRoot.querySelector(".katex")) injectKatexStyles()
      showReloadChanges(renderedContent, beforeRoot)
    } else if (isSplitView) {
      previewEnhancementSchedulerRef.current?.schedule(scheduleEnhancement)
    } else {
      scheduleEnhancement()
    }

    const els = contentRef.current.querySelectorAll("h1,h2,h3,h4,h5,h6")
    setHeadings(
      Array.from(els).filter((el) => !el.closest("[data-reload-removed]")).map((el) => ({
        id: el.id,
        text: (() => {
          const clean = el.cloneNode(true) as Element
          clean.querySelectorAll(".header-anchor, [data-reload-removed], [data-readability-ui]").forEach((node) => node.remove())
          return clean.textContent?.trim() ?? ""
        })(),
        level: parseInt(el.tagName[1])
      }))
    )
    const available = READABILITY_CHECK_ENABLED ? [...readabilitySections] : []
    const mounts: typeof readabilityMounts = []
    for (const heading of Array.from(els) as HTMLElement[]) {
      if (heading.closest("[data-reload-removed]")) continue
      const line = Number(heading.dataset.sourceLine)
      const index = available.findIndex((section) => section.sourceLine === line && Number(heading.tagName[1]) === section.level)
      if (index < 0) continue
      const section = available.splice(index, 1)[0]
      const label = document.createElement("span")
      label.className = "readability-heading-label"
      label.append(...Array.from(heading.childNodes))
      const mount = document.createElement("span")
      mount.dataset.readabilityUi = ""
      heading.append(label, mount)
      mounts.push({ heading, mount, section })
    }
    setReadabilityMounts(mounts)
    setQuestionCards(Array.from(contentRef.current.querySelectorAll<HTMLElement>(".markdown-alert-question"))
      .filter((card) => !card.closest("[data-reload-removed]"))
      .map(mountQuestionCard)
      .filter((card): card is QuestionCard => card !== null))

    const disposeImages = installImageViewers(renderedContent)
    const disposeNotes = installObsidianPreview(renderedContent, fileUrl, content, vaultDirectory, imageReloadVersion, noteClasses(data.cssclasses), body => {
      if (body.querySelector(".katex")) injectKatexStyles()
      void highlightCodeBlocks(body)
      void renderMermaidBlocks(body)
      return installImageViewers(body)
    })
    if (isNewFile) {
      renderedFileUrlRef.current = fileUrl
      renderedContent.closest(".overflow-y-auto")?.scrollTo(0, 0)
      const hash = headingIdFromHash(window.location.hash)
      if (hash) {
        setTimeout(() => {
          if (renderedFileUrlRef.current !== fileUrl) return
          const target = findTarget(renderedContent, hash)
          if (target) revealTarget(target)
        }, 50)
      }
    }
    return () => {
      disposeNotes()
      disposeImages()
    }
  }, [content, fileUrl, isMdFile, changesVisible, reloadComparison, imageReloadVersion, interfaceLanguage, vaultDirectory])

  useEffect(() => {
    if (contentRef.current) applyHeadingNumbers(contentRef.current, numberHeadings)
  }, [content, fileUrl, isMdFile, numberHeadings, changesVisible, reloadComparison, interfaceLanguage, vaultDirectory])

  useEffect(() => {
    const scroller = previewScrollRef.current
    const rendered = contentRef.current
    if (!previewVisible || !scroller || !rendered) {
      setActiveHeadingId(null)
      return
    }

    const syncActiveHeading = () => {
      const threshold = scroller.getBoundingClientRect().top + 80
      const positions = Array.from(
        rendered.querySelectorAll<HTMLElement>("h1,h2,h3,h4"),
      ).map((heading) => ({
        id: heading.id,
        top: heading.getBoundingClientRect().top,
      }))
      const nextId = resolveActiveOutlineHeading(positions, threshold)
      setActiveHeadingId((currentId) => currentId === nextId ? currentId : nextId)
    }

    syncActiveHeading()
    scroller.addEventListener("scroll", syncActiveHeading, { passive: true })
    window.addEventListener("resize", syncActiveHeading)
    const observer = new ResizeObserver(syncActiveHeading)
    observer.observe(rendered)
    return () => {
      scroller.removeEventListener("scroll", syncActiveHeading)
      window.removeEventListener("resize", syncActiveHeading)
      observer.disconnect()
    }
  }, [headings, previewVisible, numberHeadings])

  return { selectMode }
}
