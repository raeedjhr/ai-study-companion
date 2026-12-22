import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const root = process.cwd();
const apiDir = path.join(root, "src", "app", "api");
const hiddenApiDir = path.join(root, "src", "app", "_api_excluded");
const outDir = path.join(root, "out");
const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "/ai-study-companion";

let moved = false;

try {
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
