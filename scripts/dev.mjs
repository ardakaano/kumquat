import { spawn } from "node:child_process";

const mode = process.argv[2] ?? "dev";
const port = process.env.PORT ?? "3000";
const host = process.env.HOST ?? "127.0.0.1";
// On Windows npx is npx.cmd, which Node can only launch through the shell.
const isWindows = process.platform === "win32";
const procs = [];

function start(name, cmd, args) {
  const p = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"], env: process.env, shell: isWindows });
  const tag = `[${name}]`;
  const pipe = (stream, out) =>
    stream.on("data", (d) => {
      for (const line of d.toString().split("\n")) if (line.trim()) out.write(`${tag} ${line}\n`);
    });
  pipe(p.stdout, process.stdout);
  pipe(p.stderr, process.stderr);
  p.on("exit", (code) => {
    if (!shuttingDown) {
      console.error(`${tag} exited with code ${code}`);
      shutdown(code ?? 1);
    }
  });
  procs.push(p);
}

let shuttingDown = false;
function shutdown(code = 0) {
  shuttingDown = true;
  for (const p of procs) p.kill("SIGTERM");
  setTimeout(() => process.exit(code), 400);
}
process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

console.log(`Kumquat ${mode}: http://${host}:${port} (bound to ${host} only)`);
start("web", "npx", ["next", mode === "start" ? "start" : "dev", "-H", host, "-p", port]);
start("worker", "npx", ["tsx", "src/worker/index.ts"]);
