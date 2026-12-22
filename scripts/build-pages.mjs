import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const root = process.cwd();
const apiDir = path.join(root, "src", "app", "api");
const hiddenApiDir = path.join(root, "src", "app", "_api_excluded");
const outDir = path.join(root, "out");
const publicDir = path.join(root, "public");
const pdfWorkerSrc = path.join(root, "node_modules", "pdfjs-dist", "build", "pdf.worker.min.mjs");
const pdfWorkerDest = path.join(publicDir, "pdf.worker.min.mjs");
const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "/ai-study-companion";

let moved = false;

try {
  // Ensure local PDF.js worker exists in public/ for offline/static GitHub Pages PDF parsing
  if (fs.existsSync(pdfWorkerSrc)) {
    fs.mkdirSync(publicDir, { recursive: true });
    fs.copyFileSync(pdfWorkerSrc, pdfWorkerDest);
    console.log("Copied pdf.worker.min.mjs to public/ for browser-side PDF parsing.");
  }

  if (fs.existsSync(apiDir)) {
    fs.renameSync(apiDir, hiddenApiDir);
    moved = true;
    console.log("Temporarily moved src/app/api out of static export path.");
  }

  console.log(`Building static GitHub Pages bundle with basePath="${basePath}"...`);
  execSync("npx next build", {
    stdio: "inherit",
    env: {
      ...process.env,
      NEXT_PUBLIC_STATIC_MODE: "true",
      NEXT_PUBLIC_BASE_PATH: basePath,
    },
  });

  if (fs.existsSync(outDir)) {
    fs.writeFileSync(path.join(outDir, ".nojekyll"), "", "utf-8");
    console.log("Created out/.nojekyll for GitHub Pages.");
  }
} finally {
  if (moved && fs.existsSync(hiddenApiDir)) {
    fs.renameSync(hiddenApiDir, apiDir);
    console.log("Restored src/app/api.");
  }
}
