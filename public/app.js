// WearWith frontend — talks only to our own server routes; no API keys here.
const state = {
  person: null,          // {id, previewUrl, name}
  closet: [],            // [{id, previewUrl, name, scene}]
  garment: null,         // {id, previewUrl, name}
  lastMatrix: null,      // last /api/matrix response
  compare: [],           // up to 2 {name, resultUrl, score, cpw, currency, price}
};
const $ = (id) => document.getElementById(id);
const SCENES = ["casual", "work", "evening"];
const SCENE_LABEL = { work: "通勤", casual: "休闲", evening: "约会" };

function setStatus(msg, isErr = false) {
  const el = $("status");
  el.textContent = msg;
  el.className = isErr ? "err" : "";
}

async function api(path, opts) {
  const res = await fetch(path, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || data.error || `HTTP ${res.status}`);
  return data;
}

async function uploadFile(file, kind, extra = {}) {
  const fd = new FormData();
  fd.append("image", file);
  fd.append("kind", kind);
  if (extra.name) fd.append("name", extra.name);
  if (extra.scene) fd.append("scene", extra.scene);
  return api("/api/upload", { method: "POST", body: fd });
}

async function importUrl(url, kind, extra = {}) {
  return api("/api/import-url", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url, kind, ...extra }),
  });
}

function refreshRunButton() {
  $("runBtn").disabled = !(state.person && state.garment && state.closet.length >= 1 && $("consentBox").checked);
}

// ---- credits ----
api("/api/credits").then((c) => {
  $("credits").textContent = typeof c.remaining === "number" ? `Clothsy 额度：${c.remaining} 次` : "Clothsy 额度：—";
}).catch(() => { $("credits").textContent = "Clothsy 额度：读取失败"; });

// ---- demo seed ----
$("demoBtn").onclick = async () => {
  setStatus("正在加载演示数据…");
  try {
    const d = await api("/api/demo", { method: "POST" });
    state.person = d.person;
    state.garment = d.garment;
    state.closet = d.closet.map((c) => ({ ...c, scene: c.scene || "casual" }));
    $("personPreview").src = d.person.previewUrl; $("personPreview").style.display = "block";
    $("personName").textContent = d.person.name;
    $("garmentPreview").src = d.garment.previewUrl; $("garmentPreview").style.display = "block";
    $("garmentName").value = d.garment.name;
    renderCloset();
    refreshRunButton();
    setStatus("演示数据已加载：1 张全身照 + 1 件待购夹克 + 3 件基础单品，可以直接点「测试衣橱兼容度」。");
  } catch (e) { setStatus("演示数据加载失败：" + e.message, true); }
};

// ---- person ----
$("personInput").onchange = async (ev) => {
  const file = ev.target.files[0];
  if (!file) return;
  setStatus("正在上传照片…");
  try {
    const r = await uploadFile(file, "person", { name: file.name.replace(/\.[^.]+$/, "") });
    state.person = r;
    $("personPreview").src = r.previewUrl; $("personPreview").style.display = "block";
    $("personName").textContent = r.name;
    refreshRunButton();
    setStatus("");
  } catch (e) { setStatus("上传失败：" + e.message, true); }
};
$("consentBox").onchange = refreshRunButton;

// ---- closet ----
$("closetInput").onchange = async (ev) => {
  const files = [...ev.target.files].slice(0, 8 - state.closet.length);
  if (!files.length) { setStatus("衣橱已满 8 件，请先移除一件。", true); return; }
  setStatus(`正在上传 ${files.length} 件单品…`);
  try {
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const r = await uploadFile(f, "closet", { name: f.name.replace(/\.[^.]+$/, ""), scene: SCENES[(state.closet.length + i) % 3] });
      state.closet.push({ ...r, scene: r.scene || "casual" });
    }
    renderCloset();
    refreshRunButton();
    setStatus("");
  } catch (e) { setStatus("上传失败：" + e.message, true); }
  ev.target.value = "";
};

function renderCloset() {
  $("closetCount").textContent = `已添加 ${state.closet.length} / 8`;
  $("closetGrid").innerHTML = "";
  state.closet.forEach((c, i) => {
    const div = document.createElement("div");
    div.className = "staple";
    div.innerHTML = `<img src="${c.previewUrl}" alt="">
      <div class="meta"><div>${escapeHtml(c.name)}</div>
      <select>${Object.entries(SCENE_LABEL).map(([v, l]) => `<option value="${v}" ${c.scene === v ? "selected" : ""}>${l}</option>`).join("")}</select>
      <button class="rm">移除</button></div>`;
    div.querySelector("select").onchange = (ev) => { state.closet[i].scene = ev.target.value; };
    div.querySelector(".rm").onclick = () => { state.closet.splice(i, 1); renderCloset(); refreshRunButton(); };
    $("closetGrid").appendChild(div);
  });
}

function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}

// ---- garment ----
$("garmentInput").onchange = async (ev) => {
  const file = ev.target.files[0];
  if (!file) return;
  setStatus("正在上传商品图…");
  try {
    const r = await uploadFile(file, "garment", { name: file.name.replace(/\.[^.]+$/, "") });
    state.garment = r;
    $("garmentPreview").src = r.previewUrl; $("garmentPreview").style.display = "block";
    $("garmentName").value = r.name;
    refreshRunButton();
    setStatus("");
  } catch (e) { setStatus("上传失败：" + e.message, true); }
};
$("garmentUrlBtn").onclick = async () => {
  const url = $("garmentUrl").value.trim();
  if (!url) { setStatus("请先粘贴一张图片链接。", true); return; }
  setStatus("正在导入图片链接…");
  try {
    const r = await importUrl(url, "garment", { name: "待购单品" });
    state.garment = r;
    $("garmentPreview").src = r.previewUrl; $("garmentPreview").style.display = "block";
    refreshRunButton();
    setStatus("");
  } catch (e) { setStatus("导入失败：" + e.message, true); }
};

// ---- run matrix ----
$("runBtn").onclick = async () => {
  const btn = $("runBtn");
  btn.disabled = true;
  setStatus("正在试穿…（约 15–25 秒：生成试穿图 + 视觉评分）");
  try {
    const price = Number($("garmentPrice").value);
    const data = await api("/api/matrix", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        personId: state.person.id,
        garmentId: state.garment.id,
        closetIds: state.closet.slice(0, 3).map((c) => c.id),
        price: Number.isFinite(price) && price > 0 ? price : undefined,
        garmentName: $("garmentName").value.trim() || state.garment.name,
      }),
    });
    state.lastMatrix = { ...data, name: $("garmentName").value.trim() || state.garment.name };
    renderResult(data);
    setStatus("完成。试穿图有效期 24 小时。");
    api("/api/credits").then((c) => { if (typeof c.remaining === "number") $("credits").textContent = `Clothsy 额度：${c.remaining} 次`; }).catch(() => {});
  } catch (e) {
    setStatus(e.message, true);
  } finally {
    btn.disabled = false;
    refreshRunButton();
  }
};

function renderResult(d) {
  $("resultSection").style.display = "block";
  $("scoreNum").textContent = d.score ?? "–";
  $("scoreLabel").textContent = d.score == null ? "（评分暂不可用）" : d.score >= 75 ? "很百搭" : d.score >= 55 ? "比较百搭" : "不太百搭";
  $("cpwNum").textContent = d.cpw != null ? `${d.currency}${d.cpw} / 次` : "–";
  $("wearsNum").textContent = d.estimatedWearsPerYear ?? "–";
  $("occNum").textContent = d.occasionsUnlocked?.length ? d.occasionsUnlocked.join("、") : "–";
  $("riskBanner").innerHTML = d.risk === "high-idle"
    ? `<div class="banner warn">⚠ 高闲置风险：这件衣服和你衣橱里的单品很难搭出新造型，买回家大概率压箱底。</div>`
    : `<div class="banner ok">✓ 衣橱兼容良好：能和现有单品搭出多套造型，不容易闲置。</div>`;
  $("summaryText").textContent = d.summary || "";
  const looksEl = $("looks");
  looksEl.innerHTML = "";
  d.looks.forEach((look) => {
    const div = document.createElement("div");
    div.className = "look";
    div.innerHTML = `
      <img class="tryon" src="${d.resultUrl}" alt="试穿效果">
      <div class="body">
        <div class="scene">${escapeHtml(look.scene)} · 搭配</div>
        <div class="pair"><img src="${look.staple.previewUrl}" alt=""><span>＋ ${escapeHtml(look.staple.name)}</span><span class="ls" style="margin-left:auto">${look.lookScore ?? "–"} 分</span></div>
        <div class="note">${escapeHtml(look.note || "—")}</div>
      </div>`;
    looksEl.appendChild(div);
  });
  $("resultSection").scrollIntoView({ behavior: "smooth" });
}

// ---- comparison board ----
$("addCompareBtn").onclick = () => {
  const m = state.lastMatrix;
  if (!m) return;
  if (state.compare.length >= 2) { setStatus("对比板已满 2 件，请先清空。", true); return; }
  state.compare.push({ name: m.name, resultUrl: m.resultUrl, score: m.score, cpw: m.cpw, currency: m.currency, price: m.price });
  renderCompare();
  setStatus("已加入对比板。");
};
$("clearCompareBtn").onclick = () => { state.compare = []; $("pollArea").innerHTML = ""; renderCompare(); };
$("pollBtn").onclick = () => {
  const [a, b] = state.compare;
  const link = `${location.origin}/poll/${a.name}-${b.name}`.replace(/\s+/g, "-");
  $("pollArea").innerHTML = `<div class="poll">
    <h3>好友投票卡（演示）</h3>
    <p class="hint">链接为演示占位，正式版需部署后端后生成真实投票页。</p>
    <div class="opts">
      <div class="opt">A · ${escapeHtml(a.name)} — ${a.score ?? "–"} 分 / ${a.cpw != null ? a.currency + a.cpw + " / 次" : "–"}</div>
      <div class="opt">B · ${escapeHtml(b.name)} — ${b.score ?? "–"} 分 / ${b.cpw != null ? b.currency + b.cpw + " / 次" : "–"}</div>
    </div>
    <p style="margin:12px 0 6px"><input type="text" readonly value="${escapeHtml(link)}" onclick="this.select()"></p>
    <button class="btn ghost small" onclick="navigator.clipboard.writeText('${escapeHtml(link)}').then(()=>alert('已复制投票链接'))">复制链接</button>
  </div>`;
};

function renderCompare() {
  const grid = $("compareGrid");
  grid.innerHTML = "";
  const best = state.compare.length === 2
    ? (state.compare[0].score ?? 0) >= (state.compare[1].score ?? 0) ? 0 : 1 : -1;
  state.compare.forEach((c, i) => {
    const div = document.createElement("div");
    div.className = "compare-slot" + (i === best ? " winner" : "");
    div.innerHTML = `<img src="${c.resultUrl}" alt="">
      <div class="nums"><b>${escapeHtml(c.name)}</b>${i === best ? " ★ 更推荐" : ""}<br>
      兼容分 <b>${c.score ?? "–"}</b> · 单次成本 <b>${c.cpw != null ? c.currency + c.cpw : "–"}</b></div>`;
    grid.appendChild(div);
  });
  for (let i = state.compare.length; i < 2; i++) {
    const div = document.createElement("div");
    div.className = "compare-slot";
    div.innerHTML = `<p class="hint">空位 ${i + 1}：先测一件单品，再点「加入对比板」。</p>`;
    grid.appendChild(div);
  }
  $("pollBtn").disabled = state.compare.length < 2;
}
renderCompare();
