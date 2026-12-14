import { copyFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const packageWasm = resolve(projectRoot, "node_modules/@mediapipe/tasks-vision/wasm");
const publicWasm = resolve(projectRoot, "public/mediapipe/wasm");

await mkdir(publicWasm, { recursive: true });

for (const file of ["vision_wasm_internal.js", "vision_wasm_internal.wasm"]) {
  await copyFile(resolve(packageWasm, file), resolve(publicWasm, file));
}

console.info("Copied the local MediaPipe vision runtime to public/mediapipe/wasm.");
