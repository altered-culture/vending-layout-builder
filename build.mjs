// Bundles the app into a single self-contained dist/index.html.
import { build } from "esbuild";
import { copyFile, mkdir, writeFile } from "node:fs/promises";

// Bookmarklet: minified IIFE turned into a javascript: URL, injected as __BOOKMARKLET__
const bm = await build({
  entryPoints: ["src/bookmarklet.js"],
  bundle: true,
  minify: true,
  write: false,
  format: "iife",
  target: ["es2020", "safari15"],
  legalComments: "none",
});
const bookmarklet = "javascript:" + encodeURIComponent(bm.outputFiles[0].text.trim());

const result = await build({
  entryPoints: ["src/main.jsx"],
  bundle: true,
  minify: true,
  write: false,
  outdir: "out",
  format: "iife",
  jsx: "automatic",
  target: ["es2020", "safari15"],
  define: { "process.env.NODE_ENV": '"production"', __BOOKMARKLET__: JSON.stringify(bookmarklet) },
  legalComments: "none",
});
const js = result.outputFiles.find((f) => f.path.endsWith(".js")).text;
const css = result.outputFiles.find((f) => f.path.endsWith(".css")).text;
const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Vending Layout Builder</title>
<meta name="theme-color" content="#1f5fae">
<style>${css}</style></head>
<body><div id="root"></div><script>${js.replace(/<\/script/gi, "<\\/script")}</script></body></html>
`;
await mkdir("dist", { recursive: true });
await writeFile("dist/index.html", html);
// Spreadsheet library, loaded on demand by src/excel.js
await mkdir("dist/vendor", { recursive: true });
await copyFile("node_modules/exceljs/dist/exceljs.min.js", "dist/vendor/exceljs.min.js");
// PDF reader (legacy build: works on older iPads / Safari), loaded on demand by src/dashboardPdf.js
await copyFile("node_modules/pdfjs-dist/legacy/build/pdf.min.mjs", "dist/vendor/pdf.min.mjs");
await copyFile("node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs", "dist/vendor/pdf.worker.min.mjs");
console.log(`dist/index.html  ${(html.length / 1024).toFixed(0)} KB · bookmarklet ${(bookmarklet.length / 1024).toFixed(1)} KB`);
