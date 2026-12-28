import { SKIP } from "../hooks/use-file-tree"
import type { DirectoryEntry } from "./directory-catalog"
import { resolveWikilinkCandidates, wikilinkFileNames } from "./url"
import { imageFile } from "./obsidian-syntax"

export const noteFile = /\.(?:md|mdx|markdown)$/i
export type VaultFile = { path: string; url: string; handle: FileSystemFileHandle }

export function splitTarget(target: string) {
  const hash = target.indexOf("#")
  return hash < 0 ? { path: target.trim(), fragment: "" } :
    { path: target.slice(0, hash).trim(), fragment: target.slice(hash + 1).trim() }
}

function encodePath(path: string) {
  return path.split("/").map(encodeURIComponent).join("/")
}

// Enumerate only a user-granted root, on demand, without reading file bodies.
async function indexVault(entry: DirectoryEntry, signal: AbortSignal) {
  const files: VaultFile[] = []
  const visit = async (dir: FileSystemDirectoryHandle, prefix: string) => {
    for await (const child of dir.values()) {
      if (signal.aborted) return
      if (SKIP.has(child.name) || child.name.startsWith(".")) continue
      const path = prefix + child.name
      if (child.kind === "directory") {
        await visit(child as FileSystemDirectoryHandle, path + "/").catch(() => {})
      } else if (noteFile.test(path) || imageFile.test(path) || /\.pdf$/i.test(path)) {
        files.push({ path, url: entry.rootUrl + encodePath(path), handle: child as FileSystemFileHandle })
      }
    }
  }
  await visit(entry.handle, "")
  return files
}

export function matchingFiles<T extends { path: string }>(files: T[], path: string) {
  const names = wikilinkFileNames(path).map(s => s.normalize().toLowerCase())
  const exact = files.filter(f => names.includes(f.path.normalize().toLowerCase()))
  if (path.includes("/") && exact.length) return exact
  return files.filter(f => names.some(name => ("/" + f.path.normalize().toLowerCase()).endsWith("/" + name)))
}

export function createVault(entry: DirectoryEntry | null, signal: AbortSignal) {
  let index: Promise<VaultFile[]> | undefined
  const files = () => index ??= entry ? indexVault(entry, signal).catch(() => []) : Promise.resolve([])
  const cache = new Map<string, Promise<string | null>>()
  const read = (url: string) => {
    if (!url.startsWith("file:///") || !noteFile.test(url) || signal.aborted) return Promise.resolve(null)
    if (!cache.has(url)) cache.set(url, chrome.runtime.sendMessage({ type: "fetch-file", url })
      .then(response => typeof response?.text === "string" ? response.text : null)
      .catch(() => null))
    return cache.get(url)!
  }

  async function resolve(base: string, path: string): Promise<string[]> {
    if (!base.startsWith("file:///") || !path || /[:\\\x00-\x1f]/.test(path) || path.startsWith("/")) return []
    const local = resolveWikilinkCandidates(base, encodePath(path)).map(url => new URL(url).href)
    const media = imageFile.test(path) || /\.pdf$/i.test(path)
    if (media) {
      if (!entry || !base.startsWith(entry.rootUrl)) return local
      // Prefer a relative path even if there are duplicate attachments elsewhere.
      if (local[0].startsWith(entry.rootUrl)) {
        try {
          const parts = local[0].slice(entry.rootUrl.length).split("/").map(decodeURIComponent)
          let dir = entry.handle
          for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part)
          await dir.getFileHandle(parts.at(-1)!)
          return local
        } catch { /* Fall back to the vault index. */ }
      }
    } else {
      for (const url of local) {
        if (url === base || await read(url) !== null) return [url]
      }
    }
    const matches = matchingFiles(await files(), path).map(f => f.url)
    return matches.length ? matches : media ? local : []
  }
  // A note must not silently import text from outside the active folder.
  const canEmbed = (base: string, path: string) => {
    const root = entry?.rootUrl ?? new URL(".", base).href
    return new URL(encodePath(path), base).href.startsWith(root)
  }
  return { files, resolve, read, canEmbed }
}

export type Vault = ReturnType<typeof createVault>
