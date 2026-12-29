// Minimal stdio MCP smoke test: initialize -> tools/list -> tools/call
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const child = spawn(process.execPath, [path.join(root, "index.js")], {
  cwd: root,
  stdio: ["pipe", "pipe", "pipe"],
});

let buf = "";
const pending = new Map();
child.stdout.on("data", (chunk) => {
  buf += chunk.toString("utf8");
  let idx;
  while ((idx = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (!line) continue;
    const msg = JSON.parse(line);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  }
});
child.stderr.on("data", (d) => process.stderr.write(d));

let nextId = 1;
function request(method, params) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, resolve);
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    const t = setTimeout(() => reject(new Error(`timeout waiting for ${method}`)), 300000);
    t.unref();
  });
}
function notify(method, params) {
  child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n");
}

const init = await request("initialize", {
  protocolVersion: "2024-11-05",
  capabilities: {},
  clientInfo: { name: "smoke", version: "1.0.0" },
});
console.log("initialize:", JSON.stringify(init.result?.serverInfo));
notify("notifications/initialized", {});

const list = await request("tools/list", {});
console.log("tools:", list.result.tools.map((t) => t.name).join(", "));

const args = JSON.parse(process.argv[2] || "{}");
if (args && Object.keys(args).length > 0) {
  const call = await request("tools/call", { name: "generate_asset", arguments: args });
  console.log("isError:", !!call.result?.isError);
  for (const c of call.result?.content || []) console.log(c.text);
  process.exitCode = call.result?.isError ? 1 : 0;
}
child.kill();
child.stdin.end();
child.stdout.destroy();
process.exit(process.exitCode || 0);
