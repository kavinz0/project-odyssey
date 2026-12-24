#!/usr/bin/env node
// Starts the simulation API and the web application together. Ctrl-C stops both.
//   node scripts/dev.mjs            development servers
//   node scripts/dev.mjs --prod     production build of the web application (run `npm run build` first)
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const prod = process.argv.includes("--prod");
const web = process.env.PORT ?? "3000";
const api = process.env.API_PORT ?? "8000";
// Only this computer can open the application, unless HOST says otherwise (0.0.0.0 opens it to the local network).
const host = process.env.HOST ?? "127.0.0.1";

if (!existsSync(join(root, "frontend/node_modules"))) {
  console.error("Run `npm install` in frontend/ first.");
  process.exit(1);
}

// The web server drops idle connections to the API after 5 s, and uvicorn does the same by default. When both timers
// end together, a request is sent on a closed connection and fails. The API therefore waits longer.
const keep = ["--timeout-keep-alive", "75"];
const children = [
  ["api", "uv", ["run", "uvicorn", "odyssey_api.main:app", "--port", api, ...keep, ...(prod ? [] : ["--reload", "--reload-dir", "backend", "--reload-dir", "simulation"])], root],
  ["web", "npx", ["next", prod ? "start" : "dev", "--hostname", host, "--port", web], join(root, "frontend")],
].map(([name, cmd, args, cwd]) => {
  const p = spawn(cmd, args, { cwd, env: { ...process.env, ODYSSEY_API_URL: process.env.ODYSSEY_API_URL ?? `http://127.0.0.1:${api}` } });
  const print = (d) => String(d).split("\n").filter(Boolean).forEach((l) => console.log(`[${name}] ${l}`));
  p.stdout.on("data", print);
  p.stderr.on("data", print);
  p.on("error", (e) => {
    console.error(`[${name}] ${e.message}${e.code === "ENOENT" ? `. Install ${cmd} first.` : ""}`);
    stop(1);
  });
  p.on("exit", (code) => stop(code ?? 0));
  return p;
});

let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  children.forEach((c) => c.kill("SIGTERM"));
  setTimeout(() => process.exit(code), 400);
}
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
