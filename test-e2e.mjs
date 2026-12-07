// WearWith end-to-end test. Budget: exactly ONE Clothsy try-on call.
// Usage: npm test   (spawns server.js on PORT=3101, runs, kills it)
// Asserts: uploads work, matrix returns a try-on result + Gemini score + CPW,
// 3 look cards, frontend serves, and credits drop by exactly 1.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BASE = "http://localhost:3101";
const PARENT = path.join(__dirname, "..");
// Demo photos live in ./demo/ (public repo); fall back to ../ (local dev layout).
const DEMO_DIR = existsSync(path.join(__dirname, "demo", "shopper.jpg"))
  ? path.join(__dirname, "demo")
  : PARENT;
const STAPLES = [
  { url: "https://images.unsplash.com/photo-1521572163474-6864f9cf17ab?w=800&q=80", name: "白色 T 恤", scene: "casual" },
  { url: "https://images.unsplash.com/photo-1542272604-787c3835535d?w=800&q=80", name: "牛仔裤", scene: "casual" },
  { url: "https://images.unsplash.com/photo-1595777457583-95e059d581b8?w=800&q=80", name: "连衣裙", scene: "evening" },
];

const failures = [];
function check(name, ok, detail = "") {
  console.log(`${ok ? "  PASS" : "  FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures.push(name);
}
async function api(p, opts) {
  const res = await fetch(BASE + p, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${p} -> HTTP ${res.status}: ${data.message || data.error || ""}`);
  return data;
}
async function uploadFile(filePath, kind, extra = {}) {
  const buf = await readFile(filePath);
  const fd = new FormData();
  fd.append("image", new File([buf], path.basename(filePath), { type: "image/jpeg" }));
  fd.append("kind", kind);
  for (const [k, v] of Object.entries(extra)) fd.append(k, v);
  return api("/api/upload", { method: "POST", body: fd });
}

const server = spawn("node", ["server.js"], {
  cwd: __dirname,
  env: { ...process.env, PORT: "3101" },
  stdio: ["ignore", "pipe", "pipe"],
});
server.stdout.on("data", (d) => process.stdout.write(`[server] ${d}`));
server.stderr.on("data", (d) => process.stdout.write(`[server:err] ${d}`));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let creditsBefore = null;

try {
  // wait for health
  let up = false;
  for (let i = 0; i < 30; i++) {
    try { const h = await (await fetch(BASE + "/api/health")).json(); if (h.ok) { up = true; break; } } catch { /* retry */ }
    await sleep(500);
  }
  check("server up (/api/health)", up);
  if (!up) throw new Error("server did not start");

  creditsBefore = (await api("/api/credits")).remaining;
  check("credits readable before test", typeof creditsBefore === "number", `remaining=${creditsBefore}`);

  const person = await uploadFile(path.join(DEMO_DIR, "shopper.jpg"), "person", { name: "演示模特" });
  check("upload person photo", Boolean(person.id), person.id);
  const garment = await uploadFile(path.join(DEMO_DIR, "garment.jpg"), "garment", { name: "棕色飞行员夹克" });
  check("upload garment photo", Boolean(garment.id), garment.id);

  const stapleIds = [];
  for (const s of STAPLES) {
    const r = await api("/api/import-url", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: s.url, kind: "closet", name: s.name, scene: s.scene }),
    });
    stapleIds.push(r.id);
  }
  check("import 3 closet staples by URL", stapleIds.length === 3);

  const t0 = Date.now();
  const matrix = await api("/api/matrix", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      personId: person.id,
      garmentId: garment.id,
      closetIds: stapleIds,
      price: 299,
      garmentName: "棕色飞行员夹克",
    }),
  });
  const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
  check("matrix: try-on success + resultUrl", matrix.tryonId && matrix.resultUrl?.startsWith("http"), `tryon ${matrix.tryonId}, ${elapsed}s`);
  check("matrix: Gemini score 0-100", typeof matrix.score === "number" && matrix.score >= 0 && matrix.score <= 100, `score=${matrix.score} (scoring=${matrix.scoring})`);
  check("matrix: CPW computed", typeof matrix.cpw === "number" && matrix.cpw > 0, `CPW ¥${matrix.cpw}`);
  check("matrix: 3 look cards", Array.isArray(matrix.looks) && matrix.looks.length === 3, matrix.looks?.map((l) => l.scene).join("/"));
  check("matrix: risk flag present", matrix.risk === "ok" || matrix.risk === "high-idle", matrix.risk);

  // verify the result image is real bytes
  const img = await fetch(matrix.resultUrl);
  const buf = Buffer.from(await img.arrayBuffer());
  check("result image downloads as JPEG", img.headers.get("content-type")?.includes("image") && buf.length > 10000, `${(buf.length / 1024).toFixed(0)} KB`);
  await writeFile(path.join(__dirname, "test-result.jpg"), buf);
  console.log(`  saved test-result.jpg (${(buf.length / 1024).toFixed(0)} KB) — open it to eyeball the try-on`);

  const home = await fetch(BASE + "/");
  const html = await home.text();
  check("frontend serves index.html", home.ok && html.includes("WearWith") && html.includes("app.js"));

  const creditsAfter = (await api("/api/credits")).remaining;
  check("credits dropped by exactly 1", creditsAfter === creditsBefore - 1, `${creditsBefore} -> ${creditsAfter}`);

  console.log("\n--- matrix summary ---");
  console.log(JSON.stringify({ score: matrix.score, cpw: matrix.cpw, wearsPerYear: matrix.estimatedWearsPerYear, occasions: matrix.occasionsUnlocked, risk: matrix.risk, summary: matrix.summary, looks: matrix.looks.map((l) => ({ scene: l.scene, lookScore: l.lookScore, note: l.note })) }, null, 2));
} catch (e) {
  console.error("TEST ERROR:", e.message);
  failures.push("exception: " + e.message);
} finally {
  server.kill("SIGTERM");
  await sleep(500);
  console.log(failures.length ? `\nRESULT: ${failures.length} FAILURE(S)` : "\nRESULT: ALL CHECKS PASSED (1 Clothsy credit used)");
  process.exit(failures.length ? 1 : 0);
}
