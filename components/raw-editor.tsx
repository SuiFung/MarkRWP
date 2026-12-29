import { getInterfaceLanguage, t } from "~lib/i18n"
// components/raw-editor.tsx
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react"
import * as DropdownMenu from "@radix-ui/react-dropdown-menu"
import {
  ArrowDown,
  ArrowUp,
  BadgeAlert,
  Bug,
  CircleCheck,
  CircleHelp,
  ClipboardList,
  FileText,
  X,
  Zap,
  Bold,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Image as ImageIcon,
  Info,
  Italic,
  Link,
  Lightbulb,
  List,
  ListChevronsUpDown,
  ListChecks,
  MessageSquareWarning,
  Minus,
  MoreHorizontal,
  OctagonAlert,
  Quote,
  Redo2,
  SquareCode,
  Strikethrough,
  Superscript,
  Table2,
  TriangleAlert,
  Undo2,
} from "lucide-react"
import { Compartment, EditorState, Transaction } from "@codemirror/state"
import { EditorView, keymap, placeholder as editorPlaceholder } from "@codemirror/view"
import { markdown } from "@codemirror/lang-markdown"
import { oneDark } from "@codemirror/theme-one-dark"
import { basicSetup } from "codemirror"
import { javascript } from "@codemirror/lang-javascript"
import { json } from "@codemirror/lang-json"
import { css } from "@codemirror/lang-css"
import { html } from "@codemirror/lang-html"
import { python } from "@codemirror/lang-python"
import { yamlLang, shellLang, sqlLang, defaultHighlighting, inlineCodeHighlighting, headingHighlighting, headingTheme, darkHeadingTheme, undo, redo, undoDepth, redoDepth } from "~lib/codemirror-bundle.mjs"
import { alertTitles, type AlertType } from "~lib/markdown-alerts"
import { noteClasses, parseFrontmatter } from "~lib/frontmatter"
import { type MarkdownInsert } from "~lib/markdown-toolbar"
import {
  applyMarkdownEdit,
  applyMarkdownHeading,
  clearRevealedEditorLine,
  handleMarkdownHeadingShortcut,
  markdownFormattingKeymap,
  revealEditorLine,
  revealedEditorLineExtension,
  shiftMarkdownHeadings,
  type HeadingShiftDirection,
} from "~lib/markdown-shortcuts"
import { EditorEmojiPicker } from "./editor-emoji-picker"

const textStyleActions = [
  ["bold", "Bold", Bold],
  ["italic", "Italic", Italic],
  ["strikethrough", "Strikethrough", Strikethrough],
] as const

const quoteAction = ["quote", "Quote", Quote] as const
const dividerAction = ["horizontal-rule", "Horizontal rule", Minus] as const

const overflowFormattingGroups = [
  [
    ["bullet-list", "Bulleted list", List],
    ["task-list", "Task list", ListChecks],
  ],
  [
    ["link", "Link", Link],
    ["image", "Image", ImageIcon],
    ["code", "Inline code", Code2],
    ["fenced-code", "Fenced code block", SquareCode],
  ],
  [
    ["table", "Table", Table2],
    ["footnote", "Footnote", Superscript],
  ],
] as const

const fullFormattingGroups = [
  [...overflowFormattingGroups[0], quoteAction],
  overflowFormattingGroups[1],
  [overflowFormattingGroups[2][0], dividerAction, overflowFormattingGroups[2][1]],
] as const

const headingActions = [
  [1, "Heading 1"],
  [2, "Heading 2"],
  [3, "Heading 3"],
  [4, "Heading 4"],
  [5, "Heading 5"],
  [6, "Heading 6"],
] as const

const shortcutLabels: Partial<Record<MarkdownInsert, string>> = {
  bold: "B",
  italic: "I",
  link: "K",
}

const editorMenuItemClass = "flex cursor-pointer select-none items-center gap-2 rounded-md px-2 py-1.5 text-[13px] outline-none focus:bg-accent focus:text-accent-foreground"
const editorMenuClass = "z-[99999] min-w-44 rounded-lg border bg-background p-1 text-foreground shadow-md"
const headingShiftItemClass = "flex cursor-pointer select-none items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none transition-colors focus:bg-accent focus:text-accent-foreground"
const toolbarSeparator = <span aria-hidden="true" className="mx-1.5 h-4 w-px shrink-0 bg-border" />

const alertIcons: Record<AlertType, typeof Info> = {
  note: FileText, tip: Lightbulb, important: BadgeAlert, warning: TriangleAlert,
  caution: OctagonAlert, question: CircleHelp, abstract: ClipboardList, info: Info,
  todo: CircleCheck, success: Check, failure: X, danger: Zap, bug: Bug, example: List, quote: Quote,
}
const alertActions = (Object.keys(alertTitles) as AlertType[]).map(type =>
  [`alert-${type}`, alertTitles[type], alertIcons[type]] as const
)

const codeMirrorPhrases = [
  "Control character", "close", "Folded lines", "Unfolded lines", "to", "folded code",
  "unfold", "Fold line", "Unfold line", "Selection deleted", "Go to line", "go",
  "replaced match on line $", "replaced $ matches", "Find", "Replace", "next", "previous",
  "all", "match case", "regexp", "by word", "replace", "replace all", "current match",
  "on line", "Completions", "Diagnostics", "No diagnostics",
] as const

const markdownHeadingShortcuts = EditorView.domEventHandlers({
  keydown: handleMarkdownHeadingShortcut,
})

function getMarkdownCodeLanguage(info: string) {
  const language = info.trim().split(/\s+/, 1)[0].toLowerCase()
  switch (language) {
    case "js": case "javascript": case "jsx": case "mjs": case "cjs": return javascript({ jsx: true }).language
    case "ts": case "typescript": case "tsx": return javascript({ typescript: true, jsx: true }).language
    case "json": case "jsonc": return json().language
    case "css": case "scss": case "less": return css().language
    case "html": case "htm": case "svelte": case "vue": case "astro": case "svg": case "xml": return html().language
    case "py": case "python": return python().language
    case "yaml": case "yml": return yamlLang
    case "sh": case "bash": case "zsh": case "shell": return shellLang
    case "sql": return sqlLang
    default: return null
  }
}

const markdownLanguage = markdown({
  codeLanguages: getMarkdownCodeLanguage,
})

function getLanguage(fileName: string, isMarkdown: boolean) {
  if (isMarkdown) return markdownLanguage
  const ext = fileName.slice(fileName.lastIndexOf(".") + 1).toLowerCase()
  switch (ext) {
    case "js": case "jsx": case "mjs": case "cjs": return javascript({ jsx: true })
    case "ts": case "tsx":                          return javascript({ typescript: true, jsx: true })
    case "json": case "jsonc":                      return json()
    case "css": case "scss": case "less":           return css()
    case "html": case "htm": case "svelte": case "vue": case "astro": case "svg": case "xml": return html()
    case "py":                                      return python()
    case "yaml": case "yml":                        return yamlLang
    case "sh": case "bash": case "zsh":             return shellLang
    case "sql":                                     return sqlLang
    case "md": case "mdx": case "markdown":         return markdownLanguage
    default:                                        return []
  }
}

// ─── Themes ──────────────────────────────────────────────────────────────────

// Keep common gutter and token styling in both editor surfaces.
const baseTheme = EditorView.theme({
  ".cm-gutters": { paddingRight: "4px" },
  ".cm-lineNumbers .cm-gutterElement": { minWidth: "2.5rem" },
  ".cm-content span": { textDecoration: "none" },
})

const codeSourceTheme = EditorView.theme({
  ".cm-content": {
    padding: "0 1.25rem",
    lineHeight: "1.8",
    fontFamily: "ui-monospace, SFMono-Regular, 'SF Mono', Menlo, monospace",
    fontSize: "13.5px",
  },
})

const markdownSourceTheme = EditorView.theme({
  "&": { fontSize: "0.875rem" },
  ".cm-scroller": {
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
    lineHeight: "1.7",
    overscrollBehavior: "contain",
  },
  ".cm-content": { padding: "0.75rem 1.25rem 2.5rem 0.5rem" },
})

// Dark-mode override — strips oneDark's own background so the editor blends with
// the app's dark surface. Applied on top of oneDark; syntax colours are preserved.
const darkOverride = EditorView.theme(
  {
    "&": {
      backgroundColor: "transparent",
      "--cm-inline-code": "#7dd3fc",
    },
    ".cm-scroller": { backgroundColor: "transparent" },
    ".cm-gutters": {
      backgroundColor: "transparent !important",
      border: "none",
      color: "#4b5563",           // slate-600
    },
    ".cm-activeLineGutter": { backgroundColor: "transparent" },
    ".cm-activeLine": {
      backgroundColor: "rgba(255,255,255,0.04)",
      borderRadius: "var(--radius-inline)",
    },
  },
  { dark: true }
)

// Light-mode chrome — colours drawn from Tailwind slate palette to match the app.
const lightTheme = EditorView.theme(
  {
    "&": {
      backgroundColor: "transparent",
      "--cm-inline-code": "#0369a1",
    },
    ".cm-scroller": { backgroundColor: "transparent" },
    // Gutters: no border, muted slate numbers (sizing is in baseTheme)
    ".cm-gutters": {
      backgroundColor: "hsl(var(--background))",
      border: "none",
      color: "#94a3b8",       // slate-400
    },
    ".cm-activeLineGutter": {
      backgroundColor: "transparent",
      color: "#334155",       // slate-700
    },
    // Subtle warm tint on the active line
    ".cm-activeLine": {
      backgroundColor: "rgba(15,23,42,0.04)",
      borderRadius: "var(--radius-inline)",
    },
    // Sky-blue selection (macOS-native feel)
    "&.cm-focused .cm-selectionBackground, .cm-selectionBackground": {
      backgroundColor: "#bae6fd", // sky-200
    },
    // Crisp dark cursor
    "&.cm-focused .cm-cursor": {
      borderLeftColor: "#0f172a", // slate-900
      borderLeftWidth: "2px",
    },
  },
  { dark: false }
)

function isMdFileName(fileName: string) {
  const ext = fileName.slice(fileName.lastIndexOf(".") + 1).toLowerCase()
  return ext === "md" || ext === "mdx" || ext === "markdown"
}

interface Props {
  autoFocus?: boolean
  treatAsMarkdown?: boolean
  fullWidth: boolean
  onToggleFullWidth: () => void
  content: string
  dark: boolean
  fileName: string
  onChange: (value: string, sourceLine: number) => void
  placeholder?: string
}

export interface RawEditorHandle {
  revealLine: (line: number) => void
  getScrollElement: () => HTMLElement | undefined
  getSourceLineOffsets: (lines: number[]) => Array<number | undefined>
}

export const RawEditor = forwardRef<RawEditorHandle, Props>(function RawEditor(
  { content, dark, fileName, onChange, fullWidth, onToggleFullWidth, autoFocus = false, placeholder, treatAsMarkdown = false },
  ref,
) {
  const containerRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const revealLineTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Ref so the updateListener closure always sees the latest onChange without re-init
  const onChangeRef = useRef(onChange)
  const themeCompartmentRef = useRef(new Compartment())
  const langCompartmentRef = useRef(new Compartment())
  const wrapCompartmentRef = useRef(new Compartment())
  const shortcutCompartmentRef = useRef(new Compartment())
  const interfaceCompartmentRef = useRef(new Compartment())
  const interfaceLanguage = getInterfaceLanguage()
  const isMarkdown = treatAsMarkdown || isMdFileName(fileName)
  const sourceClasses = isMarkdown ? noteClasses(parseFrontmatter(content).data.cssclasses).join(" ") : "pt-2"
  const [lineWrap, setLineWrap] = useState(() => isMarkdown)
  const [copied, setCopied] = useState(false)
  const [canUndo, setCanUndo] = useState(false)
  const [canRedo, setCanRedo] = useState(false)
  const [compactToolbar, setCompactToolbar] = useState(false)

  useEffect(() => {
    onChangeRef.current = onChange
  })

  useEffect(() => {
    const pane = containerRef.current?.parentElement
    if (!isMarkdown || !pane) return
    const update = () => setCompactToolbar(pane.clientWidth < 480)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(pane)
    return () => observer.disconnect()
  }, [isMarkdown])

  // Initialise editor once on mount
  useEffect(() => {
    if (!containerRef.current) return
    const compartment = themeCompartmentRef.current
    const view = new EditorView({
      state: EditorState.create({
        doc: content,
        extensions: [
          basicSetup,
          EditorView.contentAttributes.of({ lang: "" }),
          interfaceCompartmentRef.current.of([
            EditorState.phrases.of(Object.fromEntries(codeMirrorPhrases.map((phrase) => [phrase, t(phrase)]))),
            placeholder ? editorPlaceholder(placeholder) : [],
          ]),
          langCompartmentRef.current.of([
            getLanguage(fileName, isMarkdown),
            isMarkdown ? markdownSourceTheme : codeSourceTheme,
          ]),
          wrapCompartmentRef.current.of(lineWrap ? EditorView.lineWrapping : []),
          shortcutCompartmentRef.current.of(
            isMarkdown
              ? [keymap.of(markdownFormattingKeymap), markdownHeadingShortcuts]
              : [],
          ),
          baseTheme,
          revealedEditorLineExtension,
          compartment.of(dark
            ? [oneDark, darkOverride, inlineCodeHighlighting, headingHighlighting, darkHeadingTheme]
            : [lightTheme, defaultHighlighting, inlineCodeHighlighting, headingHighlighting, headingTheme]),
          EditorView.updateListener.of((update) => {
            const undoAvailable = undoDepth(update.state) > 0
            const redoAvailable = redoDepth(update.state) > 0
            if ((undoDepth(update.startState) > 0) !== undoAvailable) setCanUndo(undoAvailable)
            if ((redoDepth(update.startState) > 0) !== redoAvailable) setCanRedo(redoAvailable)
            // Only fire onChange for user-initiated edits (typing, paste, undo, etc.).
            // Programmatic dispatches (content sync on mode switch) have no userEvent
            // annotation and must NOT trigger onChange — that would spuriously mark the
            // draft as unsaved and kick off the autosave debounce.
            if (
              update.docChanged &&
              update.transactions.some(
                (tr) => tr.annotation(Transaction.userEvent) != null
              )
            ) {
              const value = update.state.doc.toString()
              const sourceLine = update.state.doc.lineAt(
                update.state.selection.main.head
              ).number
              onChangeRef.current(value, sourceLine)
            }
          }),
        ],
      }),
      parent: containerRef.current,
    })
    viewRef.current = view
    if (autoFocus) view.focus()
    return () => {
      if (revealLineTimeoutRef.current !== null) {
        clearTimeout(revealLineTimeoutRef.current)
      }
      view.destroy()
      viewRef.current = null
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps — intentional one-time init

  // Hot-swap theme when dark prop changes
  useEffect(() => {
    if (!viewRef.current) return
    viewRef.current.dispatch({
      effects: themeCompartmentRef.current.reconfigure(dark
        ? [oneDark, darkOverride, inlineCodeHighlighting, headingHighlighting, darkHeadingTheme]
        : [lightTheme, defaultHighlighting, inlineCodeHighlighting, headingHighlighting, headingTheme]),
    })
  }, [dark])

  useEffect(() => {
    if (!viewRef.current) return
    viewRef.current.dispatch({
      effects: interfaceCompartmentRef.current.reconfigure([
        EditorState.phrases.of(Object.fromEntries(codeMirrorPhrases.map((phrase) => [phrase, t(phrase)]))),
        placeholder ? editorPlaceholder(placeholder) : [],
      ]),
    })
  }, [interfaceLanguage, placeholder])

  // Hot-swap language when file changes
  useEffect(() => {
    if (!viewRef.current) return
    viewRef.current.dispatch({
      effects: [
        langCompartmentRef.current.reconfigure([
          getLanguage(fileName, isMarkdown),
          isMarkdown ? markdownSourceTheme : codeSourceTheme,
        ]),
        shortcutCompartmentRef.current.reconfigure(
          isMarkdown
            ? [keymap.of(markdownFormattingKeymap), markdownHeadingShortcuts]
            : [],
        ),
      ],
    })
  }, [fileName, isMarkdown])

  // Reset line wrap to auto-default when switching files
  useEffect(() => {
    setLineWrap(isMarkdown)
  }, [fileName, isMarkdown])

  // Hot-swap line wrapping when lineWrap state changes
  useEffect(() => {
    if (!viewRef.current) return
    viewRef.current.dispatch({
      effects: wrapCompartmentRef.current.reconfigure(lineWrap ? EditorView.lineWrapping : []),
    })
  }, [lineWrap])

  // Sync externally-changed content (e.g. file reload) into the editor.
  // Full-document replacement resets cursor to 0 — acceptable for reload scenarios.
  useEffect(() => {
    if (!viewRef.current) return
    const currentDoc = viewRef.current.state.doc.toString()
    if (currentDoc === content) return
    viewRef.current.dispatch({
      changes: { from: 0, to: currentDoc.length, insert: content },
    })
  }, [content])

  const handleCopy = () => {
    const text = viewRef.current?.state.doc.toString() ?? content
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    })
  }

  const insertMarkdown = (action: MarkdownInsert) => {
    const view = viewRef.current
    if (!view) return
    applyMarkdownEdit(view, action)
  }

  const insertEmoji = (emoji: string) => {
    const view = viewRef.current
    if (!view) return

    const { from, to } = view.state.selection.main
    view.dispatch({
      changes: { from, to, insert: emoji },
      selection: { anchor: from + emoji.length },
      annotations: Transaction.userEvent.of("input"),
      scrollIntoView: true,
    })
    view.focus()
  }

  const shiftHeadings = (direction: HeadingShiftDirection) => {
    const view = viewRef.current
    if (!view) return
    shiftMarkdownHeadings(view, direction)
  }

  useImperativeHandle(ref, () => ({
    getScrollElement: () => viewRef.current?.scrollDOM,
    getSourceLineOffsets(lines) {
      const view = viewRef.current
      if (!view) return []
      const { doc } = view.state
      const padding = view.documentPadding.top
      return lines.map(line => Number.isSafeInteger(line) && line > 0 && line <= doc.lines
        ? padding + view.lineBlockAt(doc.line(line).from).top
        : undefined)
    },
    revealLine(line: number) {
      const view = viewRef.current
      if (!view) return
      if (revealLineTimeoutRef.current !== null) {
        clearTimeout(revealLineTimeoutRef.current)
      }
      revealEditorLine(view, line)
      revealLineTimeoutRef.current = setTimeout(() => {
        revealLineTimeoutRef.current = null
        if (viewRef.current === view) clearRevealedEditorLine(view)
      }, 1800)
    },
  }), [])

  const toolbarButtonClass =
    "flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors enabled:hover:bg-accent enabled:hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-[0.35] data-[state=open]:bg-accent data-[state=open]:text-foreground"
  const runHistory = (command: typeof undo) => {
    const view = viewRef.current
    if (view && command(view)) view.focus()
  }
  const selectHeading = (level: number) => {
    if (viewRef.current) applyMarkdownHeading(viewRef.current, level)
  }
  const keepEditorFocus = (event: Event) => {
    if (document.activeElement === viewRef.current?.contentDOM) event.preventDefault()
  }
  const headingShiftItems = (
    <>
      <DropdownMenu.Item className={headingShiftItemClass} onSelect={() => shiftHeadings("promote")}>
        <ArrowUp size={14} strokeWidth={1.8} aria-hidden="true" />
        {t("Promote headings")}
      </DropdownMenu.Item>
      <DropdownMenu.Item className={headingShiftItemClass} onSelect={() => shiftHeadings("demote")}>
        <ArrowDown size={14} strokeWidth={1.8} aria-hidden="true" />
        {t("Demote headings")}
      </DropdownMenu.Item>
    </>
  )
  const formatButton = ([action, label, Icon]: typeof textStyleActions[number] | typeof fullFormattingGroups[number][number]) => {
    const shortcut = shortcutLabels[action]
    return (
      <button
        key={action}
        type="button"
        data-tooltip={shortcut ? `${t(label)} (⌘/Ctrl+${shortcut})` : t(label)}
        aria-label={t("Insert {0}", [t(label)])}
        className={toolbarButtonClass}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => insertMarkdown(action)}>
        <Icon size={14} strokeWidth={1.8} aria-hidden="true" />
      </button>
    )
  }
  const editorActions = (
    <div className="markdown-toolbar-editor-actions ml-auto flex shrink-0 items-center gap-1 pl-2 text-xs text-muted-foreground">
      <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger asChild>
          <button type="button" aria-label={t("Source options")} data-tooltip={t("Source options")} className={toolbarButtonClass}>
            <MoreHorizontal size={14} />
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="end"
            sideOffset={6}
            style={{ minWidth: "10rem", zIndex: 99999 }}
            className="rounded-md border bg-background p-1 text-foreground shadow-md">
            <DropdownMenu.CheckboxItem
              checked={lineWrap}
              onCheckedChange={setLineWrap}
              onSelect={(event) => event.preventDefault()}
              className="flex cursor-pointer select-none items-center justify-between gap-4 rounded-sm px-2 py-1.5 text-sm outline-none focus:bg-accent">
              {t("Word wrap")}<span
                aria-hidden="true"
                className={`flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${lineWrap ? "bg-green-600" : "bg-muted-foreground/30"}`}>
                <span className={`h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${lineWrap ? "translate-x-4" : "translate-x-0"}`} />
              </span>
            </DropdownMenu.CheckboxItem>
            <DropdownMenu.CheckboxItem
              checked={fullWidth}
              onCheckedChange={onToggleFullWidth}
              onSelect={(event) => event.preventDefault()}
              className="flex cursor-pointer select-none items-center justify-between gap-4 rounded-sm px-2 py-1.5 text-sm outline-none focus:bg-accent">
              {t("Full width")}<span
                aria-hidden="true"
                className={`flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${fullWidth ? "bg-green-600" : "bg-muted-foreground/30"}`}>
                <span className={`h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${fullWidth ? "translate-x-4" : "translate-x-0"}`} />
              </span>
            </DropdownMenu.CheckboxItem>
            <DropdownMenu.Item
              aria-label={t("Copy file contents")}
              onSelect={(event) => {
                event.preventDefault()
                handleCopy()
              }}
              className="flex cursor-pointer select-none items-center justify-between gap-4 rounded-sm px-2 py-1.5 text-sm outline-none focus:bg-accent">
              {copied ? t("Copied") : t("Copy")}
              {copied ? <Check size={14} /> : <Copy size={14} />}
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
  )

  return (
    <div className="raw-editor h-full flex flex-col">
      {isMarkdown ? (
        <div
          role="toolbar"
          aria-label={t("Markdown formatting")}
          className={`markdown-toolbar relative z-10 flex min-h-10 shrink-0 items-center gap-0.5 py-1.5 ${compactToolbar ? "flex-wrap px-1.5" : "px-3"}`}>
          {!compactToolbar && (
            <>
              <button
                type="button"
                aria-label={t("Undo")}
                data-tooltip={t("Undo") + " (⌘/Ctrl+Z)"}
                className={toolbarButtonClass}
                disabled={!canUndo}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => runHistory(undo)}>
                <Undo2 size={14} strokeWidth={1.8} aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label={t("Redo")}
                data-tooltip={t("Redo") + " (⌘/Ctrl+Shift+Z)"}
                className={toolbarButtonClass}
                disabled={!canRedo}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => runHistory(redo)}>
                <Redo2 size={14} strokeWidth={1.8} aria-hidden="true" />
              </button>
              {toolbarSeparator}
            </>
          )}
          <DropdownMenu.Root modal={false}>
            <DropdownMenu.Trigger asChild>
              <button
                type="button"
                data-tooltip={t("Heading")}
                aria-label={t("Heading")}
                className={toolbarButtonClass + " !w-auto gap-0.5 px-1.5 text-sm font-semibold"}>
                H <ChevronDown size={14} strokeWidth={1.8} aria-hidden="true" />
              </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content align="start" sideOffset={4} className={editorMenuClass} onCloseAutoFocus={keepEditorFocus}>
                {headingActions.map(([level, label]) => (
                  <DropdownMenu.Item key={level} className={editorMenuItemClass} onSelect={() => selectHeading(level)}>
                    <strong aria-hidden="true" className="w-6 text-xs font-semibold text-muted-foreground">H{level}</strong>
                    {t(label)}
                  </DropdownMenu.Item>
                ))}
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
          {toolbarSeparator}
          {textStyleActions.map(formatButton)}
          <span data-toolbar-narrow-only>
            {[quoteAction, dividerAction].map(formatButton)}
          </span>
          <span data-toolbar-additional className="contents">
            {fullFormattingGroups.map((group) => (
              <span key={group[0][0]} className="contents">
                {toolbarSeparator}
                {group.map(formatButton)}
              </span>
            ))}
          </span>
          {toolbarSeparator}
          <DropdownMenu.Root modal={false}>
            <DropdownMenu.Trigger asChild>
              <button type="button" data-tooltip={t("Callout")} aria-label={t("Callout")} className={toolbarButtonClass}>
                <MessageSquareWarning size={14} strokeWidth={1.8} aria-hidden="true" />
              </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content align="start" sideOffset={4} className={`${editorMenuClass} max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-y-auto`} onCloseAutoFocus={keepEditorFocus}>
                {alertActions.map(([action, label, Icon]) => (
                  <DropdownMenu.Item key={action} className={editorMenuItemClass} onSelect={() => insertMarkdown(action)}>
                    <Icon size={14} strokeWidth={1.8} aria-hidden="true" />
                    {t(label)}
                  </DropdownMenu.Item>
                ))}
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
          <EditorEmojiPicker buttonClassName={toolbarButtonClass} insert={insertEmoji} />
          <DropdownMenu.Root modal={false}>
            <DropdownMenu.Trigger asChild>
              <button
                type="button"
                data-tooltip={t("Heading actions")}
                data-toolbar-additional
                aria-label={t("Heading actions")}
                className={toolbarButtonClass}>
                <ListChevronsUpDown size={14} strokeWidth={1.8} aria-hidden="true" />
              </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content
                align="start"
                sideOffset={4}
                className="z-[99999] min-w-44 rounded-md border bg-background p-1 text-foreground shadow-md"
                onCloseAutoFocus={keepEditorFocus}>
                {headingShiftItems}
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
          <DropdownMenu.Root modal={false}>
            <DropdownMenu.Trigger asChild>
              <button
                type="button"
                data-tooltip={t("More formatting")}
                aria-label={t("More formatting")}
                className={"markdown-toolbar-more " + toolbarButtonClass}>
                <MoreHorizontal size={14} strokeWidth={1.8} aria-hidden="true" />
              </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content align="start" sideOffset={4} className={editorMenuClass} onCloseAutoFocus={keepEditorFocus}>
                {compactToolbar && (
                  <DropdownMenu.Group>
                    <DropdownMenu.Item disabled={!canUndo} onSelect={() => runHistory(undo)} className={editorMenuItemClass + " data-[disabled]:opacity-[0.35]"}>
                      <Undo2 size={14} aria-hidden="true" />
                      {t("Undo")}
                    </DropdownMenu.Item>
                    <DropdownMenu.Item disabled={!canRedo} onSelect={() => runHistory(redo)} className={editorMenuItemClass + " data-[disabled]:opacity-[0.35]"}>
                      <Redo2 size={14} aria-hidden="true" />
                      {t("Redo")}
                    </DropdownMenu.Item>
                  </DropdownMenu.Group>
                )}
                {overflowFormattingGroups.map((group, index) => (
                  <DropdownMenu.Group key={group[0][0]}>
                    {(compactToolbar || index > 0) && <DropdownMenu.Separator className="my-1 border-t" />}
                    {group.map(([action, label, Icon]) => (
                      <DropdownMenu.Item key={action} className={editorMenuItemClass} onSelect={() => insertMarkdown(action)}>
                        <Icon size={14} strokeWidth={1.8} aria-hidden="true" />
                        {t(label)}
                      </DropdownMenu.Item>
                    ))}
                  </DropdownMenu.Group>
                ))}
                <DropdownMenu.Separator className="my-1 border-t" />
                <DropdownMenu.Sub>
                  <DropdownMenu.SubTrigger className={`${editorMenuItemClass} data-[state=open]:bg-accent`}>
                    <ListChevronsUpDown size={14} strokeWidth={1.8} aria-hidden="true" />
                    {t("Heading actions")}
                    <ChevronRight size={14} className="ml-auto shrink-0" aria-hidden="true" />
                  </DropdownMenu.SubTrigger>
                  <DropdownMenu.Portal>
                    <DropdownMenu.SubContent sideOffset={4} alignOffset={-4} className={editorMenuClass}>
                      {headingShiftItems}
                    </DropdownMenu.SubContent>
                  </DropdownMenu.Portal>
                </DropdownMenu.Sub>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
          {editorActions}
        </div>
      ) : (
        <div
          role="toolbar"
          aria-label={t("Editor actions")}
          className="flex min-h-9 shrink-0 items-center px-3 py-1">
          <div className="flex h-7 min-w-0 items-center text-xs text-muted-foreground">
            <span className="truncate" title={decodeURIComponent(fileName)}>
              {decodeURIComponent(fileName)}
            </span>
          </div>
          {editorActions}
        </div>
      )}
      <div
        ref={containerRef}
        aria-label={isMarkdown ? t("Markdown editor") : t("Code editor")}
        className={`flex-1 min-h-0 text-sm [&_.cm-editor]:h-full [&_.cm-editor]:outline-none [&_.cm-editor]:!bg-transparent [&_.cm-scroller]:overflow-auto [&_.cm-scroller]:!bg-transparent ${sourceClasses}`}
      />
    </div>
  )
})
