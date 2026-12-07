// WearWith — HackTheFashion Global'26 MVP server.
// All API keys stay on the server. The browser only ever talks to these routes.
// Keys are read from ./.env first (public-repo setup: cp .env.example .env),
// then fall back to ../.env (CLOTHSY_API_KEY) and
// ../../twilio/calldesk/.env (GEMINI_API_KEY, GEMINI_MODEL). Never logged.
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import multer from "multer";
import { Clothsy, ValidationError } from "clothsy-ai";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3100);
const MAX_IMAGE_BYTES = 4 * 1024 * 1024; // Clothsy upload limit
const DEMO_STAPLES = [
  { url: "https://images.unsplash.com/photo-1521572163474-6864f9cf17ab?w=800&q=80", name: "白色 T 恤", scene: "casual" },
  { url: "https://images.unsplash.com/photo-1542272604-787c3835535d?w=800&q=80", name: "牛仔裤", scene: "casual" },
  { url: "https://images.unsplash.com/photo-1595777457583-95e059d581b8?w=800&q=80", name: "连衣裙", scene: "evening" },
];

// ---------- env loading (simple KEY=VALUE parser, no extra dep) ----------
async function loadEnvFile(p) {
  try {
    const text = await readFile(p, "utf8");
    for (const line of text.split("\n")) {
      const m = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
    }
  } catch { /* file may not exist; keys are checked below */ }
}
await loadEnvFile(path.join(__dirname, ".env"));
await loadEnvFile(path.join(__dirname, "..", ".env"));
await loadEnvFile(path.join(__dirname, "..", "..", "twilio", "calldesk", ".env"));

const CLOTHSY_KEY = process.env.CLOTHSY_API_KEY || "";
const GEMINI_KEY = process.env.GEMINI_API_KEY || "";
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-2.0-flash";
if (!CLOTHSY_KEY) console.error("[wearwith] WARNING: CLOTHSY_API_KEY missing — try-on calls will fail.");
if (!GEMINI_KEY) console.error("[wearwith] WARNING: GEMINI_API_KEY missing — vision scoring will be unavailable.");

const clothsy = new Clothsy({ apiKey: CLOTHSY_KEY || "missing" });

// ---------- in-memory image store (uploads vanish on restart — MVP) ----------
const store = new Map(); // id -> { buffer, mime, kind, name, scene, clothsyImageId?, clothsyImageExpires? }
function putImage({ buffer, mime, kind, name, scene }) {
  const id = randomUUID();
  store.set(id, { buffer, mime, kind, name: name || kind, scene: scene || null, clothsyImageId: null });
  return id;
}
function publicImage(entry) {
  return { id: entry.id, kind: entry.kind, name: entry.name, scene: entry.scene, previewUrl: `/api/image/${entry.id}` };
}
function getImageOrThrow(id, what) {
  const e = store.get(id);
  if (!e) { const err = new Error(`${what} not found (id ${id}); re-upload it`); err.status = 400; throw err; }
  return e;
}

// ---------- Gemini vision scoring ----------
// Sends garment + staple photos to the Gemini vision model and asks for a strict
// JSON compatibility assessment. Returns null on any failure (matrix still works).
async function scoreWithGemini(garment, staples) {
  if (!GEMINI_KEY) return null;
  const parts = [{
    text: `You are a fashion stylist. The first image is a candidate garment a shopper is considering buying. The following ${staples.length} image(s) are staples already in their closet. Assess how well the candidate pairs with the existing wardrobe. Reply with ONLY a JSON object, no markdown, no code fences, no extra text. Keys (all values in Chinese where text): {"score": <0-100 overall closet compatibility>, "colorHarmony": <0-100>, "styleFit": <0-100>, "occasionsUnlocked": ["通勤","休闲","约会", ...], "estimatedWearsPerYear": <number, how many times per year the shopper would plausibly wear this garment given the wardrobe>, "perLook": [{"stapleIndex": 0, "scene": "通勤|休闲|约会", "lookScore": <0-100>, "note": "<one short Chinese sentence on this pairing>"}], "summary": "<one short Chinese sentence verdict>", "risk": "<'high-idle' if it pairs with at most 1 staple, otherwise 'ok'>"}. Score high when the garment matches many staples in color and style and unlocks new outfits; score low when it clashes or only works alone.`,
  }];
  const pushImg = (entry) => parts.push({ inlineData: { mimeType: entry.mime, data: entry.buffer.toString("base64") } });
  pushImg(garment);
  staples.forEach(pushImg);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60000);
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_MODEL)}:generateContent?key=${encodeURIComponent(GEMINI_KEY)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contents: [{ parts }], generationConfig: { temperature: 0.3, maxOutputTokens: 1200 } }),
        signal: controller.signal,
      },
    );
    if (!res.ok) { console.error("[gemini] HTTP", res.status, (await res.text()).slice(0, 200)); return null; }
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) { console.error("[gemini] no JSON in response:", text.slice(0, 200)); return null; }
    const parsed = JSON.parse(m[0]);
    if (typeof parsed.score !== "number") return null;
    return parsed;
  } catch (e) {
    console.error("[gemini] error:", e.message);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// ---------- Clothsy helpers ----------
async function clothsyImageId(entry) {
  if (entry.clothsyImageId) return entry.clothsyImageId;
  const up = await clothsy.images.upload(entry.buffer, {
    filename: `${entry.name}.jpg`,
    contentType: entry.mime === "image/png" ? "image/png" : "image/jpeg",
  });
  entry.clothsyImageId = up.id;
  return up.id;
}

async function fetchImageUrl(url) {
  const res = await fetch(url, { headers: { "User-Agent": "WearWith/0.1" }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`fetch ${url} -> HTTP ${res.status}`);
  const mime = (res.headers.get("content-type") || "").split(";")[0].trim();
  if (!mime.startsWith("image/")) throw new Error(`URL is not an image (content-type ${mime})`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_IMAGE_BYTES) throw new Error(`image too large (${(buf.length / 1e6).toFixed(1)} MB, max 4 MB)`);
  if (buf.length < 1024) throw new Error("image suspiciously small, refusing");
  return { buffer: buf, mime: mime === "image/png" ? "image/png" : "image/jpeg" };
}

// ---------- app ----------
const app = express();
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_BYTES },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === "image/jpeg" || file.mimetype === "image/png") cb(null, true);
    else cb(new Error("only JPEG/PNG images are accepted"));
  },
});

app.get("/api/health", (_req, res) => res.json({ ok: true, clothsyKey: Boolean(CLOTHSY_KEY), geminiKey: Boolean(GEMINI_KEY) }));

app.get("/api/credits", async (_req, res) => {
  try {
    const remaining = await clothsy.account.credits();
    res.json({ remaining });
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});

app.get("/api/image/:id", (req, res) => {
  const e = store.get(req.params.id);
  if (!e) return res.status(404).json({ error: "image not found" });
  res.type(e.mime).send(e.buffer);
});

// Upload one image: fields kind=person|closet|garment, name?, scene? (for staples)
app.post("/api/upload", upload.single("image"), (req, res) => {
  try {
    const kind = req.body.kind;
    if (!["person", "closet", "garment"].includes(kind)) return res.status(400).json({ error: "kind must be person, closet or garment" });
    if (!req.file) return res.status(400).json({ error: "no image file received" });
    const id = putImage({ buffer: req.file.buffer, mime: req.file.mimetype, kind, name: req.body.name, scene: req.body.scene });
    res.json(publicImage({ ...store.get(id), id }));
  } catch (e) {
    res.status(e.status || 400).json({ error: e.message });
  }
});

// Import an image from a public URL (garment import / staples by URL). Server-side fetch.
app.post("/api/import-url", async (req, res) => {
  try {
    const { url, kind, name, scene } = req.body || {};
    if (!url || typeof url !== "string" || !/^https?:\/\//.test(url)) return res.status(400).json({ error: "a valid http(s) image URL is required" });
    if (!["person", "closet", "garment"].includes(kind)) return res.status(400).json({ error: "kind must be person, closet or garment" });
    const { buffer, mime } = await fetchImageUrl(url);
    const id = putImage({ buffer, mime, kind, name, scene });
    res.json(publicImage({ ...store.get(id), id }));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Demo photos live in ./demo/ (public repo) with a fallback to ../ (local dev layout).
async function readDemoImage(name) {
  try {
    return await readFile(path.join(__dirname, "demo", name));
  } catch {
    return await readFile(path.join(__dirname, "..", name));
  }
}

// One-click demo seed: loads the local test photos + 3 staple URLs into the store.
app.post("/api/demo", async (_req, res) => {
  try {
    const personBuf = await readDemoImage("shopper.jpg");
    const garmentBuf = await readDemoImage("garment.jpg");
    const personId = putImage({ buffer: personBuf, mime: "image/jpeg", kind: "person", name: "演示模特" });
    const garmentId = putImage({ buffer: garmentBuf, mime: "image/jpeg", kind: "garment", name: "棕色飞行员夹克" });
    const closetIds = [];
    for (const s of DEMO_STAPLES) {
      const { buffer, mime } = await fetchImageUrl(s.url);
      closetIds.push(putImage({ buffer, mime, kind: "closet", name: s.name, scene: s.scene }));
    }
    res.json({
      person: publicImage({ ...store.get(personId), id: personId }),
      garment: publicImage({ ...store.get(garmentId), id: garmentId }),
      closet: closetIds.map((id) => publicImage({ ...store.get(id), id })),
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// The matrix: 1 Clothsy try-on (result reused across the 3 look cards — the API
// takes a single garment per call, so look differentiation comes from the paired
// staple + per-look vision score) + Gemini compatibility scoring.
app.post("/api/matrix", async (req, res) => {
  try {
    const { personId, garmentId, closetIds = [], price, currency = "¥", garmentName } = req.body || {};
    const person = getImageOrThrow(personId, "person photo");
    const garment = getImageOrThrow(garmentId, "garment photo");
    const staples = closetIds.slice(0, 3).map((id) => getImageOrThrow(id, "closet staple"));
    if (staples.length === 0) return res.status(400).json({ error: "add at least 1 closet staple to test compatibility" });

    // 1) Clothsy try-on (1 credit on success; 422s are not charged).
    const personImageId = await clothsyImageId(person);
    const garmentImageId = await clothsyImageId(garment);
    let tryon;
    try {
      tryon = await clothsy.tryons.run(
        {
          person: { imageId: personImageId },
          garment: { imageId: garmentImageId },
          title: `WearWith: ${garmentName || garment.name}`,
          consent: true,
          idempotencyKey: `wearwith-${randomUUID()}`,
        },
        { timeoutMs: 180000 },
      );
    } catch (e) {
      if (e instanceof ValidationError && e.code === "PERSON_PHOTO_REJECTED") {
        return res.status(422).json({ error: "person_photo_rejected", message: "人物照片被拒绝：请用清晰、正面、全身的人物照（光线充足、不要裁切、不要侧身）。未扣 credit。" });
      }
      if (e instanceof ValidationError && (e.code === "GARMENT_REJECTED" || e.code === "IMAGE_REJECTED")) {
        return res.status(422).json({ error: "garment_rejected", message: "服装图片被拒绝：请用清晰的单品图（平铺或挂拍、背景干净）。未扣 credit。" });
      }
      if (e.code === "INSUFFICIENT_CREDITS" || e.status === 402) {
        return res.status(402).json({ error: "insufficient_credits", message: "Clothsy 额度不足，请联系管理员充值。" });
      }
      throw e;
    }
    if (tryon.status !== "success" || !tryon.resultUrl) {
      return res.status(502).json({ error: "tryon_failed", message: tryon.message || "试穿生成失败，请重试。" });
    }

    // 2) Gemini vision scoring (garment vs staples). Failure degrades gracefully.
    const scored = await scoreWithGemini(garment, staples);
    const priceNum = Number(price);
    const hasPrice = Number.isFinite(priceNum) && priceNum > 0;
    const wearsPerYear = scored?.estimatedWearsPerYear;
    const cpw = hasPrice && Number.isFinite(wearsPerYear) && wearsPerYear > 0
      ? Number((priceNum / (wearsPerYear * 2)).toFixed(2)) // 2-year horizon
      : null;

    const scenes = ["通勤", "休闲", "约会"];
    const looks = staples.map((staple, i) => {
      const per = scored?.perLook?.find((p) => p.stapleIndex === i) || scored?.perLook?.[i];
      return {
        scene: staple.scene === "work" ? "通勤" : staple.scene === "evening" ? "约会" : scenes[i] || "休闲",
        staple: publicImage({ ...staple, id: closetIds[i] }),
        lookScore: per?.lookScore ?? null,
        note: per?.note || null,
      };
    });

    let creditsLeft = null;
    try { creditsLeft = await clothsy.account.credits(); } catch { /* non-fatal */ }

    res.json({
      tryonId: tryon.id,
      resultUrl: tryon.resultUrl,
      score: scored?.score ?? null,
      scoring: scored ? "gemini" : "unavailable",
      colorHarmony: scored?.colorHarmony ?? null,
      styleFit: scored?.styleFit ?? null,
      occasionsUnlocked: scored?.occasionsUnlocked ?? [],
      estimatedWearsPerYear: wearsPerYear ?? null,
      cpw,
      currency,
      price: hasPrice ? priceNum : null,
      risk: scored?.risk === "high-idle" || (scored && scored.score < 45) ? "high-idle" : "ok",
      summary: scored?.summary ?? null,
      looks,
    });
  } catch (e) {
    console.error("[matrix]", e);
    res.status(e.status || 500).json({ error: e.message || "matrix failed" });
  }
});

app.listen(PORT, () => {
  console.log(`WearWith MVP listening on http://localhost:${PORT}`);
  console.log(`Clothsy key: ${CLOTHSY_KEY ? "loaded" : "MISSING"} | Gemini key: ${GEMINI_KEY ? "loaded" : "MISSING"} | model: ${GEMINI_MODEL}`);
});
