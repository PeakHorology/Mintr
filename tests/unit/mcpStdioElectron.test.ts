import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "../..");
const electron = path.join(root, "node_modules/electron/dist/electron.exe");

// Electron gives a windowed Windows app an input that has already ended, so the connector used to
// quit before an assistant could say hello. Only the real program shows it, not plain Node.
describe.runIf(process.platform === "win32" && existsSync(electron))("the assistant connector in the Windows app", () => {
  it("answers over its input, and quits when the assistant hangs up", async () => {
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const connector = spawn(electron, [root, "--mcp"], { env });
    try {
      let output = "";
      const answered = new Promise<Record<string, unknown>>((resolve, reject) => {
        connector.stdout.on("data", (chunk) => {
          output += chunk;
          const line = output.split(/\r?\n/).slice(0, -1).find((text) => text.trim());
          if (line) resolve(JSON.parse(line));
        });
        connector.on("exit", (code) => reject(new Error(`The connector quit early with ${code}.`)));
      });
      connector.stdin.on("error", () => undefined);
      connector.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} })}\n`);
      expect(await answered).toMatchObject({ id: 1, result: { capabilities: { tools: {} } } });

      const exited = new Promise((resolve) => connector.on("exit", resolve));
      connector.stdin.end();
      expect(await exited).toBe(0);
    } finally {
      connector.kill();
    }
  }, 20_000);
});
