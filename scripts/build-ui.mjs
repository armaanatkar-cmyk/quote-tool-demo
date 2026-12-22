import { build } from "esbuild";
import { execFileSync } from "node:child_process";
const output = await build({
  entryPoints: ["ui/agent.tsx"],
  bundle: true,
  format: "esm",
  target: "es2022",
  outfile: "public/agent-ui.js",
  minify: true,
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  metafile: true,
});
// The real 3D workshop view is its own file, loaded only when someone opens the 3D tab.
const scene3d = await build({
  entryPoints: ["ui/scene3d.mjs"],
  bundle: true,
  format: "esm",
  target: "es2022",
  outfile: "public/scene3d.js",
  minify: true,
  metafile: true,
});
console.log(`3D view bundle: ${(Object.values(scene3d.metafile.outputs).reduce((n, f) => n + f.bytes, 0) / 1024).toFixed(1)} KB (uncompressed, loaded on demand)`);
const inquiries = await build({
  entryPoints: ["ui/inquiries.tsx"],
  bundle: true,
  format: "esm",
  target: "es2022",
  outfile: "public/inquiries-ui.js",
  minify: true,
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  metafile: true,
});
console.log(`Inquiries UI bundle: ${(Object.values(inquiries.metafile.outputs).reduce((n, f) => n + f.bytes, 0) / 1024).toFixed(1)} KB (uncompressed)`);
execFileSync(
  process.execPath,
  [
    "node_modules/@tailwindcss/cli/dist/index.mjs",
    "-i",
    "ui/tailwind.css",
    "-o",
    "public/orb.css",
    "--minify",
  ],
  { stdio: "inherit" },
);
const bytes = Object.values(output.metafile.outputs).reduce(
  (n, file) => n + file.bytes,
  0,
);
console.log(`Agent UI bundle: ${(bytes / 1024).toFixed(1)} KB (uncompressed)`);
