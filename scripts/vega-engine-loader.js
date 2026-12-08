// Copied into the build unprocessed: Parcel would rewrite this import() into its
// own module lookup. Web Preview also references this filename when it registers.
globalThis.marksideImportVegaEngine = () => import(chrome.runtime.getURL("vega-engine.js"))
globalThis.markrwpImportFlowchartEngine = () => import(chrome.runtime.getURL("flowchart-layout-engine.js"))
