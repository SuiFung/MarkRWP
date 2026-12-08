/**
 * Bundles the lazy diagram engines. fix-manifest.mjs copies the ESM files
 * into the extension, where each is loaded on demand.
 *
 * Run: node scripts/bundle-diagram-engines.mjs
 */
import { join, dirname } from "path"
import { fileURLToPath } from "url"
import { execFileSync } from "child_process"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")

for (const engine of ["vega-engine", "flowchart-layout-engine"]) {
  const outfile = `lib/${engine}-bundle.js`
  execFileSync(
    join(root, "node_modules/.bin/esbuild"),
    [`lib/${engine}.ts`, "--bundle", "--minify", "--format=esm", `--outfile=${outfile}`, "--log-level=warning"],
    { cwd: root, stdio: "inherit" }
  )
  console.log(`✔ ${engine} bundled → ${outfile}`)
}
