import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { ensureElectron } from "./ensureElectron";

const executable = ensureElectron();

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

delete env.ITONOX_DEV_URL;

const child = spawn(executable, [resolve(import.meta.dirname, "..")], {
  env,
  stdio: "inherit",
});
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => child.kill(signal));
}
child.on("exit", (code) => {
  process.exitCode = code ?? 1;
});
child.on("error", (error) => {
  console.error(error);
  process.exitCode = 1;
});
