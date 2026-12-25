import { renderBlueprintSVG, renderPresetIcon, renderStitchDiagram } from "./svg_diagrams.js";
import { mountStitchPlayer, stopActiveStitchPlayer } from "./stitch_animator.js";
import { renderAssemblyVisualSVG, renderPartLayerSVG, renderRowSymbolStrip, renderSymbolLegend } from "./visual_pattern.js";
import { mountViewer3D, stopViewer3D, highlightViewer3DRow } from "./viewer_3d.js";

const STORAGE_KEY_API = "lencraft_gemini_key";
const STORAGE_KEY_MODEL = "lencraft_gemini_model";
const STORAGE_KEY_PREFER_GEMINI = "lencraft_prefer_gemini";
const STORAGE_KEY_PROGRESS = "lencraft_row_progress";
const STORAGE_KEY_SAVED = "lencraft_saved_projects";

const state = {
  options: { yarn_profiles: [], presets: [], shapes: [] },
  stitches: [],
  stitchMap: {},
  craft: "crochet",
  assemblyMode: "no_sew",
  yarnId: "milk_cotton_50g",
  notation: "us",
  scaleFactor: 1.0,
  analysis: null,
  project: null,
  activePartIndex: 0,
  activeRowKey: null,
  activeRowLabel: null,
  visualMode: true,
  stitchCounter: 0,
  stitchTarget: 0,
  doneRows: loadDoneRows(),
  savedProjects: loadSavedProjects(),
  currentSavedId: null,
  cameraStream: null,
  lastImageDataUrl: null,
  angleImages: [],
  activeAngleIdx: 0,
  apiVerified: null, // null | "ok" | "error"
  apiVerifiedInfo: "",
  availableModels: [],
  hasEnvGeminiKey: false,
};

function loadDoneRows() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY_PROGRESS) || "{}");
  } catch {
    return {};
  }
}

function saveDoneRows() {
  localStorage.setItem(STORAGE_KEY_PROGRESS, JSON.stringify(state.doneRows));
  if (state.currentSavedId) {
    const item = state.savedProjects.find((x) => x.id === state.currentSavedId);
    if (item) {
      item.doneRows = { ...state.doneRows };
      item.activePartIndex = state.activePartIndex;
      item.activeRowLabel = state.activeRowLabel;
      item.stitchCounter = state.stitchCounter;
      item.updatedAt = new Date().toISOString();
      persistSavedProjects();
    }
  }
}

function loadSavedProjects() {
  try {
    const arr = JSON.parse(localStorage.getItem(STORAGE_KEY_SAVED) || "[]");
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function persistSavedProjects() {
  localStorage.setItem(STORAGE_KEY_SAVED, JSON.stringify(state.savedProjects));
  updateSavedCountBadge();
}

function updateSavedCountBadge() {
  const el = document.getElementById("saved-count-badge");
  if (el) el.textContent = String(state.savedProjects.length);
}

function getGeminiKey() {
  return localStorage.getItem(STORAGE_KEY_API) || "";
}

function getSelectedModel() {
  return localStorage.getItem(STORAGE_KEY_MODEL) || "auto";
}

function getPreferGemini() {
  const val = localStorage.getItem(STORAGE_KEY_PREFER_GEMINI);
  return val === null ? true : val === "true";
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// --- API HELPERS ---
async function apiGet(url) {
  if (window.__LENCRAFT_LOCAL_API__) {
    return window.__LENCRAFT_LOCAL_API__.get(url);
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function apiPost(url, body) {
  if (window.__LENCRAFT_LOCAL_API__) {
    return window.__LENCRAFT_LOCAL_API__.post(url, body);
  }
  let res;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch (err) {
    const msg = String(err?.message || err || "");
    if (msg.toLowerCase().includes("failed to fetch")) {
      throw new Error("Không kết nối được tới máy chủ ứng dụng (127.0.0.1:8080) hoặc kết nối bị ngắt giữa chừng. Hãy kiểm tra server còn chạy rồi F5 lại trang.");
    }
    throw err;
  }
  const data = await res.json();
  if (!res.ok) {
    const err = new Error(data.error || `HTTP ${res.status}`);
    err.data = data;
    throw err;
  }
  return data;
}

// --- INIT ---
async function init() {
  bindEvents();
  updateAiBadge();
  updateSavedCountBadge();

  const [opts, stitchResp, health] = await Promise.all([
    apiGet("/api/options"),
    apiGet("/api/stitches"),
    apiGet("/api/health"),
  ]);

  state.options = opts;
  state.stitches = stitchResp.stitches;
  state.stitchMap = Object.fromEntries(stitchResp.stitches.map((s) => [s.id, s]));

  if (health.has_env_gemini_key) {
    state.hasEnvGeminiKey = true;
    updateAiBadge();
  }

  renderYarnSelect();
  renderPresets();
  renderCatalogFilters();
  renderCatalogGrid();
  renderStitchLibrary();

  // Auto-load the Avocado preset on first paint so user sees a complete live example right away
  await runAnalyze({ preset_id: "avocado" });
}

function switchTab(tabName) {
  document.querySelectorAll(".nav-tab").forEach((b) => {
    const active = b.dataset.tab === tabName;
    b.classList.toggle("active", active);
    b.setAttribute("aria-selected", String(active));
  });
  document.querySelectorAll(".tab-panel").forEach((p) => {
    p.classList.toggle("active", p.id === `tab-${tabName}`);
  });
}

function bindEvents() {
  // Top navigation tabs
  document.querySelectorAll(".nav-tab").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  document.getElementById("btn-open-catalog")?.addEventListener("click", () => switchTab("catalog"));
  document.getElementById("cat-search")?.addEventListener("input", renderCatalogGrid);
  document.getElementById("cat-craft-filter")?.addEventListener("change", renderCatalogGrid);
  document.getElementById("cat-category-filter")?.addEventListener("change", renderCatalogGrid);
  document.getElementById("cat-level-filter")?.addEventListener("change", renderCatalogGrid);

  // File upload & Drag/Drop (supports 1-4 angles)
  const fileInput = document.getElementById("file-input");
  fileInput.addEventListener("change", (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length) handleImageFiles(files, false);
    e.target.value = "";
  });

  document.getElementById("add-angle-input").addEventListener("change", (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length) handleImageFiles(files, true);
    e.target.value = "";
  });

  document.getElementById("btn-analyze-multi").addEventListener("click", () => {
    if (state.angleImages.length) {
      runAnalyze({ images_base64: state.angleImages });
    }
  });

  const previewBox = document.getElementById("scan-preview-box");
  previewBox.addEventListener("dragover", (e) => {
    e.preventDefault();
    previewBox.classList.add("drag-over");
  });
  previewBox.addEventListener("dragleave", () => previewBox.classList.remove("drag-over"));
  previewBox.addEventListener("drop", (e) => {
    e.preventDefault();
    previewBox.classList.remove("drag-over");
    const files = Array.from(e.dataTransfer?.files || []);
    if (files.length) handleImageFiles(files, false);
  });

  // Camera
  document.getElementById("btn-camera-toggle").addEventListener("click", openCamera);
  document.getElementById("btn-camera-close").addEventListener("click", closeCamera);
  document.getElementById("btn-snap-photo").addEventListener("click", captureFromCamera);

  // Craft & Yarn config
  document.querySelectorAll("#craft-toggle .seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#craft-toggle .seg-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.craft = btn.dataset.value;
      regeneratePattern();
    });
  });

  document.querySelectorAll("#assembly-mode-toggle .seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#assembly-mode-toggle .seg-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.assemblyMode = btn.dataset.value;
      state.activePartIndex = state.assemblyMode === "no_sew" ? -1 : 0;
      regeneratePattern();
    });
  });

  document.getElementById("yarn-select").addEventListener("change", (e) => {
    state.yarnId = e.target.value;
    regeneratePattern();
  });

  document.getElementById("notation-select").addEventListener("change", (e) => {
    state.notation = e.target.value;
    regeneratePattern();
  });

  const scaleRange = document.getElementById("scale-range");
  scaleRange.addEventListener("input", (e) => {
    state.scaleFactor = parseFloat(e.target.value);
    document.getElementById("scale-label").textContent = `${state.scaleFactor.toFixed(1)}×`;
  });
  scaleRange.addEventListener("change", () => regeneratePattern());

  // Add part
  document.getElementById("btn-add-part").addEventListener("click", () => {
    if (!state.analysis) return;
    const idx = state.analysis.parts.length + 1;
    state.analysis.parts.push({
      id: `custom_${Date.now()}`,
      name: `Chi tiết ${idx}`,
      shape: "sphere",
      width_cm: 4.5,
      height_cm: 4.5,
      quantity: 1,
      color_name: "Màu tùy chọn",
      color_hex: "#E07A5F",
      open_top: false,
      stuffing: true,
      attach_note: "Khâu gắn lên thân chính ở vị trí mong muốn.",
    });
    renderPartsEditor();
    regeneratePattern();
  });

  // Live Stitch Counter
  document.getElementById("btn-stitch-plus").addEventListener("click", () => {
    state.stitchCounter += 1;
    updateCounterUI();
  });
  document.getElementById("btn-stitch-minus").addEventListener("click", () => {
    state.stitchCounter = Math.max(0, state.stitchCounter - 1);
    updateCounterUI();
  });
  document.getElementById("btn-stitch-reset").addEventListener("click", () => {
    state.stitchCounter = 0;
    updateCounterUI();
  });

  // Export, Save & Reset
  document.getElementById("btn-save-project").addEventListener("click", saveCurrentProject);
  document.getElementById("btn-open-saved").addEventListener("click", openSavedProjectsModal);
  document.getElementById("btn-close-saved-modal").addEventListener("click", () => closeModal("saved-projects-modal"));
  document.querySelector("#saved-projects-modal .modal-backdrop").addEventListener("click", () => closeModal("saved-projects-modal"));
  document.getElementById("import-saved-input").addEventListener("change", (e) => {
    const f = e.target.files?.[0];
    if (f) importSavedProjectJson(f);
    e.target.value = "";
  });

  document.getElementById("btn-export-md").addEventListener("click", exportMarkdown);
  document.getElementById("btn-reset-progress").addEventListener("click", () => {
    state.doneRows = {};
    state.activeRowKey = null;
    state.activeRowLabel = null;
    saveDoneRows();
    highlightViewer3DRow(null, null);
    renderPatternPanel();
  });

  // Stitch Library filters
  document.getElementById("lib-craft-filter").addEventListener("change", renderStitchLibrary);
  document.getElementById("lib-level-filter").addEventListener("change", renderStitchLibrary);

  // Modals
  document.getElementById("btn-close-stitch-modal").addEventListener("click", () => closeModal("stitch-modal"));
  document.querySelector("#stitch-modal .modal-backdrop").addEventListener("click", () => closeModal("stitch-modal"));

  document.getElementById("btn-open-settings").addEventListener("click", () => {
    document.getElementById("gemini-key-input").value = getGeminiKey();
    document.getElementById("prefer-gemini-checkbox").checked = getPreferGemini();
    renderModelSelect();
    const statusBox = document.getElementById("api-test-status");
    if (state.apiVerified === "ok") {
      statusBox.className = "api-test-status ok";
      statusBox.textContent = `✅ Đã xác thực: ${state.apiVerifiedInfo}`;
      statusBox.classList.remove("hidden");
    } else if (state.apiVerified === "error") {
      statusBox.className = "api-test-status err";
      statusBox.textContent = `❌ ${state.apiVerifiedInfo}`;
      statusBox.classList.remove("hidden");
    } else {
      statusBox.classList.add("hidden");
    }
    document.getElementById("settings-modal").classList.remove("hidden");
  });
  document.getElementById("btn-close-settings-modal").addEventListener("click", () => closeModal("settings-modal"));
  document.querySelector("#settings-modal .modal-backdrop").addEventListener("click", () => closeModal("settings-modal"));

  document.getElementById("btn-test-api").addEventListener("click", async () => {
    const key = document.getElementById("gemini-key-input").value.trim();
    const model = document.getElementById("gemini-model-select").value || "auto";
    await verifyGeminiApiKey(key, model);
  });

  document.getElementById("btn-save-settings").addEventListener("click", async () => {
    const key = document.getElementById("gemini-key-input").value.trim();
    const prefer = document.getElementById("prefer-gemini-checkbox").checked;
    const model = document.getElementById("gemini-model-select").value || "auto";
    if (key) localStorage.setItem(STORAGE_KEY_API, key);
    else localStorage.removeItem(STORAGE_KEY_API);
    localStorage.setItem(STORAGE_KEY_PREFER_GEMINI, String(prefer));
    localStorage.setItem(STORAGE_KEY_MODEL, model);

    if (prefer && (key || state.hasEnvGeminiKey)) {
      const ok = await verifyGeminiApiKey(key, model);
      if (!ok) {
        updateAiBadge();
        return; // Keep modal open so user sees exact API error
      }
    } else {
      state.apiVerified = null;
      state.apiVerifiedInfo = "";
    }

    updateAiBadge();
    closeModal("settings-modal");

    // If images are already loaded on screen, immediately re-analyze them with the updated API setting
    if (state.angleImages.length) {
      await runAnalyze({ images_base64: state.angleImages });
    } else if (state.lastImageDataUrl) {
      await runAnalyze({ image_base64: state.lastImageDataUrl });
    } else {
      renderPatternPanel();
    }
  });

  document.getElementById("btn-clear-key").addEventListener("click", () => {
    localStorage.removeItem(STORAGE_KEY_API);
    localStorage.removeItem(STORAGE_KEY_MODEL);
    document.getElementById("gemini-key-input").value = "";
    state.apiVerified = null;
    state.apiVerifiedInfo = "";
    state.availableModels = [];
    renderModelSelect();
    const statusBox = document.getElementById("api-test-status");
    statusBox.classList.add("hidden");
    updateAiBadge();
  });
}

function renderModelSelect() {
  const sel = document.getElementById("gemini-model-select");
  if (!sel) return;
  const savedModel = getSelectedModel();
  const opts = [`<option value="auto">🤖 Tự động chọn model mới nhất (Khuyên dùng)</option>`];
  for (const m of state.availableModels) {
    opts.push(`<option value="${escapeHtml(m.id)}">${escapeHtml(m.display_name || m.id)} (${escapeHtml(m.id)})</option>`);
  }
  sel.innerHTML = opts.join("");
  sel.value = Array.from(sel.options).some((o) => o.value === savedModel) ? savedModel : "auto";
}

async function verifyGeminiApiKey(key, preferredModel = "auto") {
  const statusBox = document.getElementById("api-test-status");
  statusBox.className = "api-test-status loading";
  statusBox.textContent = "⏳ Đang dò song song các model Gemini nhanh & ổn định nhất...";
  statusBox.classList.remove("hidden");

  try {
    const res = await apiPost("/api/test-gemini", { api_key: key, ai_model: preferredModel });
    if (Array.isArray(res.available_models) && res.available_models.length) {
      state.availableModels = res.available_models;
      renderModelSelect();
    }
    state.apiVerified = "ok";
    state.apiVerifiedInfo = `Model ${res.model} phản hồi trong ${res.latency_ms}ms`;
    statusBox.className = "api-test-status ok";
    statusBox.textContent = `✅ Kết nối thành công! Đã chọn ${res.model} (${res.latency_ms}ms) · Phát hiện ${state.availableModels.length} model từ Google.`;
    updateAiBadge();
    return true;
  } catch (err) {
    // Still populate the live model dropdown even when auto-probe fails so user can inspect/pick
    if (Array.isArray(err?.data?.available_models) && err.data.available_models.length) {
      state.availableModels = err.data.available_models;
      renderModelSelect();
    }
    state.apiVerified = "error";
    state.apiVerifiedInfo = err.message || "Không thể xác thực Gemini API Key.";
    statusBox.className = "api-test-status err";
    const attempts = Array.isArray(err?.data?.attempts) ? err.data.attempts : [];
    if (attempts.length > 0) {
      const itemsHtml = attempts
        .slice(0, 5)
        .map((a) => `<li><strong>${escapeHtml(a.model)}</strong>: ${escapeHtml(a.error)}</li>`)
        .join("");
      statusBox.innerHTML = `<div>❌ Kết nối thất bại trên các model tự động thử (đã cập nhật danh sách model ở ô phía trên để bạn chọn thủ công nếu muốn):</div><ul class="api-attempts-list">${itemsHtml}</ul>`;
    } else {
      statusBox.textContent = `❌ Kết nối thất bại: ${state.apiVerifiedInfo}`;
    }
    updateAiBadge();
    return false;
  }
}

function closeModal(id) {
  if (id === "stitch-modal") {
    stopActiveStitchPlayer();
  }
  document.getElementById(id).classList.add("hidden");
}

function updateAiBadge(isBusy = false) {
  const badge = document.getElementById("ai-status-badge");
  if (isBusy) {
    badge.textContent = "⏳ Đang gọi Gemini AI...";
    return;
  }
  const hasKey = (Boolean(getGeminiKey()) || state.hasEnvGeminiKey) && getPreferGemini();
  if (!hasKey) {
    badge.textContent = window.__LENCRAFT_LOCAL_API__ ? "⚪ Offline CV (Độc lập)" : "⚪ Offline CV";
  } else if (state.apiVerified === "error") {
    badge.textContent = "🔴 Lỗi Gemini Key";
  } else if (state.apiVerified === "ok") {
    badge.textContent = "🟢 Gemini AI (Đã kết nối)";
  } else {
    badge.textContent = "🟡 Gemini AI (Đã lưu key)";
  }
}

function renderYarnSelect() {
  const sel = document.getElementById("yarn-select");
  sel.innerHTML = state.options.yarn_profiles
    .map((y) => `<option value="${y.id}">${escapeHtml(y.name_vi)} (Móc ${y.hook_mm}mm / Đan ${y.needle_mm}mm)</option>`)
    .join("");
  sel.value = state.yarnId;
}

function renderPresets() {
  const wrap = document.getElementById("presets-list");
  const allPresets = state.options.presets || [];
  const catBadge = document.getElementById("catalog-count-badge");
  const sideBadge = document.getElementById("sidebar-catalog-count");
  if (catBadge) catBadge.textContent = String(allPresets.length);
  if (sideBadge) sideBadge.textContent = String(allPresets.length);

  const featured = allPresets.filter((p) => p.featured);
  const shown = (featured.length >= 4 ? featured : allPresets).slice(0, 6);

  wrap.innerHTML = shown
    .map(
      (p) => `
      <button type="button" class="preset-btn" data-preset="${escapeHtml(p.id)}">
        ${renderPresetIcon(p.id)}
        <div>
          <strong>${escapeHtml(p.object_name)}</strong>
          <span>${p.default_craft === "knitting" ? "🥢 Đan" : "🪝 Móc"} · ${p.parts_count} khối</span>
        </div>
      </button>
    `
    )
    .join("");

  wrap.querySelectorAll(".preset-btn").forEach((btn) => {
    btn.addEventListener("click", () => selectPreset(btn.dataset.preset, false));
  });
}

function selectPreset(presetId, switchToScanner = true) {
  const meta = (state.options.presets || []).find((p) => p.id === presetId);
  if (meta?.default_craft) {
    state.craft = meta.default_craft;
    document.querySelectorAll("#craft-toggle .seg-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.value === state.craft);
    });
  }
  if (meta?.default_yarn && state.options.yarn_profiles?.some((y) => y.id === meta.default_yarn)) {
    state.yarnId = meta.default_yarn;
    const yarnSel = document.getElementById("yarn-select");
    if (yarnSel) yarnSel.value = state.yarnId;
  }

  document.querySelectorAll("#presets-list .preset-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.preset === presetId);
  });
  state.lastImageDataUrl = null;
  state.angleImages = [];
  renderMultiAngleBar();
  resetScanCanvas();
  if (switchToScanner) switchTab("scanner");
  runAnalyze({ preset_id: presetId });
}

function renderCatalogFilters() {
  const catSel = document.getElementById("cat-category-filter");
  if (!catSel) return;
  const cats = Array.from(new Set((state.options.presets || []).map((p) => p.category).filter(Boolean)));
  catSel.innerHTML = `<option value="all">Tất cả chủ đề (${cats.length})</option>` +
    cats.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
}

function renderCatalogGrid() {
  const grid = document.getElementById("catalog-grid");
  const stats = document.getElementById("catalog-stats-bar");
  if (!grid) return;

  const q = (document.getElementById("cat-search")?.value || "").trim().toLowerCase();
  const craftF = document.getElementById("cat-craft-filter")?.value || "all";
  const catF = document.getElementById("cat-category-filter")?.value || "all";
  const levelF = document.getElementById("cat-level-filter")?.value || "all";

  const all = state.options.presets || [];
  const filtered = all.filter((p) => {
    if (craftF !== "all" && (p.default_craft || "crochet") !== craftF) return false;
    if (catF !== "all" && p.category !== catF) return false;
    if (levelF !== "all" && (p.difficulty || "Cơ bản") !== levelF) return false;
    if (q) {
      const hay = `${p.object_name} ${p.category} ${p.summary_vi || ""} ${p.source_name || ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (stats) {
    const knitCnt = all.filter((p) => p.default_craft === "knitting").length;
    const croCnt = all.length - knitCnt;
    stats.innerHTML = `Đang hiển thị <strong>${filtered.length}</strong> / ${all.length} mẫu chuẩn (${knitCnt} mẫu <strong>🥢 Đan len</strong> · ${croCnt} mẫu <strong>🪝 Móc len</strong>).`;
  }

  if (filtered.length === 0) {
    grid.innerHTML = `<div class="empty-msg">Không tìm thấy mẫu phù hợp với bộ lọc hiện tại.</div>`;
    return;
  }

  grid.innerHTML = filtered
    .map((p) => {
      const isKnit = p.default_craft === "knitting";
      const lvlClass = p.difficulty === "Cơ bản" ? "badge-sage" : p.difficulty === "Trung cấp" ? "badge-amber" : "badge-warm";
      const swatches = (p.colors || [])
        .filter((c, i, arr) => arr.indexOf(c) === i)
        .slice(0, 5)
        .map((c) => `<span class="swatch" style="background:${escapeHtml(c)};width:11px;height:11px;"></span>`)
        .join("");
      const sourceLink = p.source_url
        ? `<a href="${escapeHtml(p.source_url)}" target="_blank" rel="noopener noreferrer" class="catalog-source" title="Xem thư viện nguồn gốc">🌐 ${escapeHtml(p.source_name || "Nguồn chuẩn")} ↗</a>`
        : `<span class="catalog-source">📚 ${escapeHtml(p.source_name || "Mẫu chuẩn")}</span>`;

      return `
        <article class="catalog-card">
          <div class="catalog-card-top">
            <div class="catalog-icon-box">${renderPresetIcon(p.id)}</div>
            <div style="min-width:0;flex:1;">
              <div class="catalog-card-title">${escapeHtml(p.object_name)}</div>
              <div class="catalog-badges">
                <span class="badge ${isKnit ? "badge-warm" : "badge-sage"}">${isKnit ? "🥢 Đan len" : "🪝 Móc len"}</span>
                <span class="badge ${lvlClass}">${escapeHtml(p.difficulty || "Cơ bản")}</span>
                <span class="badge">${escapeHtml(p.category)}</span>
              </div>
            </div>
          </div>
          <p class="catalog-desc">${escapeHtml(p.summary_vi || "")}</p>
          <div class="catalog-meta-row">
            <span>🧩 ${p.parts_count} bộ phận 3D</span>
            <span class="catalog-swatches">${swatches}</span>
          </div>
          <div class="catalog-footer">
            ${sourceLink}
            <button type="button" class="btn btn-sm btn-primary cat-use-btn" data-preset="${escapeHtml(p.id)}">
              ✨ Mở &amp; Tạo Chart
            </button>
          </div>
        </article>
      `;
    })
    .join("");

  grid.querySelectorAll(".cat-use-btn").forEach((btn) => {
    btn.addEventListener("click", () => selectPreset(btn.dataset.preset, true));
  });
}

// --- IMAGE & CAMERA ---
function readAndResizeImageFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 960;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.9));
      };
      img.onerror = reject;
      img.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function handleImageFiles(files, appendMode = false) {
  const resizedList = [];
  for (const f of files.slice(0, 4)) {
    try {
      resizedList.push(await readAndResizeImageFile(f));
    } catch {}
  }
  if (!resizedList.length) return;

  if (appendMode) {
    state.angleImages = [...state.angleImages, ...resizedList].slice(0, 4);
    state.activeAngleIdx = state.angleImages.length - 1;
  } else {
    state.angleImages = resizedList;
    state.activeAngleIdx = 0;
  }
  state.lastImageDataUrl = state.angleImages[0];
  document.querySelectorAll(".preset-btn").forEach((b) => b.classList.remove("active"));
  renderMultiAngleBar();
  await runAnalyze({ images_base64: state.angleImages });
}

function renderMultiAngleBar() {
  const bar = document.getElementById("multi-angle-bar");
  const thumbs = document.getElementById("angle-thumbs");
  const countLbl = document.getElementById("angle-count-label");
  const multiBtn = document.getElementById("btn-analyze-multi");
  if (!bar) return;

  if (!state.angleImages.length) {
    bar.classList.add("hidden");
    return;
  }
  bar.classList.remove("hidden");
  countLbl.textContent = String(state.angleImages.length);
  multiBtn.classList.toggle("hidden", state.angleImages.length < 2);
  multiBtn.textContent = `🔍 Phân tích tổng hợp ${state.angleImages.length} góc chụp`;

  const angleLabels = ["Trước", "Bên", "Sau", "Đỉnh"];
  thumbs.innerHTML = state.angleImages
    .map(
      (url, idx) => `
      <div class="angle-thumb ${idx === state.activeAngleIdx ? "active" : ""}" data-aidx="${idx}">
        <img src="${url}" alt="Góc ${idx + 1}" />
        <span class="angle-thumb-lbl">${angleLabels[idx] || `Góc ${idx + 1}`}</span>
        <button type="button" class="angle-thumb-del" data-del-aidx="${idx}" title="Xóa góc này">✕</button>
      </div>
    `
    )
    .join("");

  thumbs.querySelectorAll(".angle-thumb").forEach((el) => {
    el.addEventListener("click", (e) => {
      const delBtn = e.target.closest("[data-del-aidx]");
      if (delBtn) {
        e.stopPropagation();
        const di = Number(delBtn.dataset.delAidx);
        state.angleImages.splice(di, 1);
        state.activeAngleIdx = Math.max(0, Math.min(state.activeAngleIdx, state.angleImages.length - 1));
        state.lastImageDataUrl = state.angleImages[0] || null;
        renderMultiAngleBar();
        if (state.angleImages.length) {
          drawScanOverlay(state.angleImages[state.activeAngleIdx], state.analysis?.vision_metrics, state.analysis, state.project);
        } else {
          resetScanCanvas();
        }
        return;
      }
      state.activeAngleIdx = Number(el.dataset.aidx);
      renderMultiAngleBar();
      drawScanOverlay(
        state.angleImages[state.activeAngleIdx],
        state.activeAngleIdx === 0 ? state.analysis?.vision_metrics : null,
        state.analysis,
        state.project
      );
    });
  });
}

async function openCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    alert("Trình duyệt không hỗ trợ truy cập camera. Hãy dùng nút 'Tải ảnh lên'.");
    return;
  }
  try {
    state.cameraStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment" },
      audio: false,
    });
    const video = document.getElementById("camera-video");
    video.srcObject = state.cameraStream;
    document.getElementById("camera-box").classList.remove("hidden");
  } catch (err) {
    alert("Không thể mở camera: " + err.message);
  }
}

function closeCamera() {
  if (state.cameraStream) {
    state.cameraStream.getTracks().forEach((t) => t.stop());
    state.cameraStream = null;
  }
  document.getElementById("camera-box").classList.add("hidden");
}

function captureFromCamera() {
  const video = document.getElementById("camera-video");
  if (!video.videoWidth) return;
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 960 / Math.max(video.videoWidth, video.videoHeight));
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
  const dataUrl = canvas.toDataURL("image/jpeg", 0.9);
  if (state.angleImages.length > 0 && state.angleImages.length < 4) {
    state.angleImages.push(dataUrl);
    state.activeAngleIdx = state.angleImages.length - 1;
  } else {
    state.angleImages = [dataUrl];
    state.activeAngleIdx = 0;
  }
  state.lastImageDataUrl = state.angleImages[0];
  closeCamera();
  renderMultiAngleBar();
  runAnalyze({ images_base64: state.angleImages });
}

function resetScanCanvas() {
  document.getElementById("drop-zone").classList.remove("hidden");
  document.getElementById("canvas-wrap").classList.add("hidden");
}

function drawScanOverlay(dataUrl, visionMetrics, analysis = null, project = null) {
  if (!dataUrl) return;
  const img = new Image();
  img.onload = () => {
    document.getElementById("drop-zone").classList.add("hidden");
    document.getElementById("canvas-wrap").classList.remove("hidden");
    const canvas = document.getElementById("scan-canvas");
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0);

    const badgesWrap = document.getElementById("vision-badges");
    const isGemini = analysis?.analysis_mode === "gemini_vision";
    if (isGemini && project?.color_palette?.length) {
      const swatches = project.color_palette
        .slice(0, 6)
        .map(
          (c) =>
            `<span class="badge"><span class="swatch" style="background:${c.color_hex};width:10px;height:10px;margin-right:4px;"></span>${escapeHtml(c.color_name)}</span>`
        )
        .join("");
      const partsCount = project.parts?.length || analysis?.parts?.length || 0;
      badgesWrap.innerHTML = `<span class="badge badge-sage">AI tách ${partsCount} nhóm khối</span>${swatches}`;
    } else if (visionMetrics?.bbox) {
      const b = visionMetrics.bbox;
      const sx = img.width / b.img_w;
      const sy = img.height / b.img_h;
      ctx.strokeStyle = "#C85A32";
      ctx.lineWidth = Math.max(2, img.width * 0.008);
      ctx.setLineDash([8, 4]);
      ctx.strokeRect(b.x * sx, b.y * sy, b.w * sx, b.h * sy);

      const swatches = (visionMetrics.extracted_colors || [])
        .map(
          (c) =>
            `<span class="badge"><span class="swatch" style="background:${c.color_hex};width:10px;height:10px;margin-right:4px;"></span>${escapeHtml(c.color_name)}</span>`
        )
        .join("");
      badgesWrap.innerHTML = `<span class="badge badge-sage">Tỉ lệ H/W: ${visionMetrics.aspect_ratio}</span>${swatches}`;
    } else {
      badgesWrap.innerHTML = "";
    }
  };
  img.src = dataUrl;
}

// --- ANALYZE & REGENERATE ---
async function runAnalyze(payload) {
  const overlay = document.getElementById("scan-loading-overlay");
  const loadingText = document.getElementById("scan-loading-text");
  const hasImages = Boolean(payload.image_base64 || payload.images_base64?.length);
  const usingGemini = hasImages && getPreferGemini() && (Boolean(getGeminiKey()) || state.hasEnvGeminiKey);

  if (hasImages && overlay) {
    const nAng = payload.images_base64?.length || 1;
    loadingText.textContent = usingGemini
      ? `Đang gửi ${nAng > 1 ? `${nAng} góc ảnh ` : "ảnh "}tới Gemini Vision AI (tự chọn model ổn định mới nhất)...`
      : `Đang tách hình khối (${nAng} góc) bằng Offline CV...`;
    overlay.classList.remove("hidden");
    if (usingGemini) updateAiBadge(true);
  }

  try {
    const req = {
      ...payload,
      craft: state.craft,
      assembly_mode: state.assemblyMode,
      yarn_id: state.yarnId,
      notation: state.notation,
      scale_factor: state.scaleFactor,
      api_key: getGeminiKey() || undefined,
      prefer_gemini: getPreferGemini(),
      ai_model: getSelectedModel(),
    };
    const res = await apiPost("/api/analyze", req);
    state.analysis = res.analysis;
    state.project = res.project;
    state.activePartIndex = res.project.assembly_mode === "no_sew" && res.project.parts.length > 1 ? -1 : 0;
    state.currentSavedId = null;
    updateSaveButtonUI();

    if (res.analysis.analysis_mode === "gemini_vision") {
      state.apiVerified = "ok";
      state.apiVerifiedInfo = `Model ${res.analysis.ai_model || "gemini-3.8-flash"} (${res.analysis.ai_latency_ms || 0}ms)`;
    } else if (usingGemini && res.analysis.gemini_warning) {
      state.apiVerified = "error";
      state.apiVerifiedInfo = res.analysis.gemini_warning;
    }

    if (state.lastImageDataUrl) {
      drawScanOverlay(state.lastImageDataUrl, res.analysis.vision_metrics, res.analysis, res.project);
    }
    renderPartsEditor();
    renderPatternPanel();
  } catch (err) {
    alert("Lỗi phân tích: " + err.message);
  } finally {
    if (overlay) overlay.classList.add("hidden");
    updateAiBadge(false);
  }
}

let regenTimer = null;
function regeneratePatternDebounced() {
  clearTimeout(regenTimer);
  regenTimer = setTimeout(regeneratePattern, 220);
}

async function regeneratePattern() {
  if (!state.analysis) return;
  try {
    const prevParts = state.project?.parts || [];
    const res = await apiPost("/api/regenerate", {
      analysis: state.analysis,
      craft: state.craft,
      assembly_mode: state.assemblyMode,
      yarn_id: state.yarnId,
      notation: state.notation,
      scale_factor: state.scaleFactor,
    });
    res.project.parts.forEach((np, i) => {
      const old = prevParts[i];
      if (!old) return;
      if (old.painted_stitches) np.painted_stitches = old.painted_stitches;
      if (old.v3d_delta_cm) np.v3d_delta_cm = old.v3d_delta_cm;
      if (old.v3d_rot_delta) np.v3d_rot_delta = old.v3d_rot_delta;
      if (old.user_scale_3d) np.user_scale_3d = old.user_scale_3d;
    });
    state.project = res.project;
    if (state.activePartIndex === -1 && (state.project.assembly_mode !== "no_sew" || state.project.parts.length <= 1)) {
      state.activePartIndex = 0;
    } else if (state.activePartIndex >= state.project.parts.length) {
      state.activePartIndex = 0;
    }
    renderBlueprintOnly();
    renderPatternPanel();
  } catch (err) {
    console.error("Regenerate error:", err);
  }
}

function renderBlueprintOnly() {
  const bp = document.getElementById("blueprint-preview");
  if (state.analysis) {
    bp.innerHTML = renderBlueprintSVG(state.analysis.parts);
  }
}

// --- PARTS EDITOR ---
function renderPartsEditor() {
  const block = document.getElementById("parts-editor-block");
  if (!state.analysis) {
    block.classList.add("hidden");
    return;
  }
  block.classList.remove("hidden");
  renderBlueprintOnly();

  const list = document.getElementById("parts-list");
  list.innerHTML = state.analysis.parts
    .map((part, idx) => {
      const shapeOpts = state.options.shapes
        .map((s) => `<option value="${s.id}" ${s.id === part.shape ? "selected" : ""}>${escapeHtml(s.name)}</option>`)
        .join("");

      return `
        <div class="part-editor-card" data-idx="${idx}">
          <div class="part-editor-top">
            <input type="color" class="part-color" value="${escapeHtml(part.color_hex || "#E07A5F")}" title="Màu len" />
            <input type="text" class="input part-name" value="${escapeHtml(part.name)}" placeholder="Tên bộ phận" />
            ${
              state.analysis.parts.length > 1
                ? `<button type="button" class="btn btn-sm btn-ghost part-del" title="Xóa khối">✕</button>`
                : ""
            }
          </div>
          <div class="part-editor-grid">
            <div>
              <label>Hình khối 3D</label>
              <select class="input part-shape">${shapeOpts}</select>
            </div>
            <div>
              <label>Rộng (cm)</label>
              <input type="number" step="0.5" min="1.5" max="35" class="input part-w" value="${part.width_cm}" />
            </div>
            <div>
              <label>Cao (cm)</label>
              <input type="number" step="0.5" min="1.5" max="40" class="input part-h" value="${part.height_cm}" />
            </div>
            <div>
              <label>SL</label>
              <input type="number" step="1" min="1" max="12" class="input part-qty" value="${part.quantity || 1}" />
            </div>
          </div>
        </div>
      `;
    })
    .join("");

  list.querySelectorAll(".part-editor-card").forEach((card) => {
    const idx = Number(card.dataset.idx);
    const part = state.analysis.parts[idx];

    card.querySelector(".part-name").addEventListener("input", (e) => {
      part.name = e.target.value;
      regeneratePatternDebounced();
    });
    card.querySelector(".part-color").addEventListener("input", (e) => {
      part.color_hex = e.target.value;
      renderBlueprintOnly();
      regeneratePatternDebounced();
    });
    card.querySelector(".part-shape").addEventListener("change", (e) => {
      part.shape = e.target.value;
      part.open_top = ["cylinder", "frustum", "dome", "tube_handle", "ear_triangle"].includes(part.shape);
      part.stuffing = ["sphere", "ellipsoid", "cone", "ear_triangle"].includes(part.shape);
      renderBlueprintOnly();
      regeneratePattern();
    });
    card.querySelector(".part-w").addEventListener("change", (e) => {
      part.width_cm = Math.max(1.5, parseFloat(e.target.value) || 5);
      renderBlueprintOnly();
      regeneratePattern();
    });
    card.querySelector(".part-h").addEventListener("change", (e) => {
      part.height_cm = Math.max(1.5, parseFloat(e.target.value) || 5);
      renderBlueprintOnly();
      regeneratePattern();
    });
    card.querySelector(".part-qty").addEventListener("change", (e) => {
      part.quantity = Math.max(1, parseInt(e.target.value, 10) || 1);
      renderBlueprintOnly();
      regeneratePattern();
    });
    const delBtn = card.querySelector(".part-del");
    if (delBtn) {
      delBtn.addEventListener("click", () => {
        state.analysis.parts.splice(idx, 1);
        renderPartsEditor();
        regeneratePattern();
      });
    }
  });
}

// --- PATTERN DISPLAY ---
function renderPatternPanel() {
  const empty = document.getElementById("pattern-empty");
  const content = document.getElementById("pattern-content");
  const p = state.project;
  if (!p) {
    stopViewer3D();
    empty.classList.remove("hidden");
    content.classList.add("hidden");
    return;
  }
  empty.classList.add("hidden");
  content.classList.remove("hidden");
  updateSaveButtonUI();

  const modeLabels = {
    preset: "📌 Mẫu dựng sẵn",
    offline_cv: "⚪ Offline CV",
    gemini_vision: "🟢 Gemini Vision AI",
  };
  document.getElementById("proj-mode-badge").textContent = modeLabels[p.analysis_mode] || p.analysis_mode;
  document.getElementById("proj-craft-badge").textContent = p.craft_vi;
  const asmBadge = document.getElementById("proj-assembly-badge");
  if (asmBadge) {
    const isSep = p.assembly_mode === "separate";
    asmBadge.textContent = isSep ? "🪡 Móc rời & khâu" : "🧶 Nối liền No-Sew";
    asmBadge.className = `badge ${isSep ? "badge-amber" : "badge-sage"}`;
  }
  const confPct = Math.round((p.confidence || 0.9) * 100);
  const confBadge = document.getElementById("proj-confidence-badge");
  confBadge.textContent = `Độ khớp ${confPct}%`;
  confBadge.className = `badge ${confPct < 70 ? "badge-amber" : ""}`;
  document.getElementById("proj-title").textContent = p.project_title;
  document.getElementById("proj-summary").textContent = p.analysis_summary;

  const traceBox = document.getElementById("proj-api-trace");
  const hasKey = (Boolean(getGeminiKey()) || state.hasEnvGeminiKey) && getPreferGemini();
  if (p.analysis_mode === "gemini_vision") {
    const model = state.analysis?.ai_model || "gemini-2.5-flash";
    const ms = state.analysis?.ai_latency_ms;
    const ang = state.analysis?.angles_count || 1;
    traceBox.className = "api-trace-banner is-gemini";
    traceBox.textContent = `✨ Đã gọi trực tiếp Gemini API (${model}${ms ? ` · ${ms}ms` : ""}${ang > 1 ? ` · tổng hợp ${ang} góc chụp` : ""}) — rã ${p.parts.length} nhóm bộ phận từ ảnh của bạn.`;
    traceBox.classList.remove("hidden");
  } else if (p.analysis_mode === "preset") {
    traceBox.className = "api-trace-banner is-preset";
    const srcName = state.analysis?.source_name;
    const srcUrl = state.analysis?.source_url;
    const srcDiff = state.analysis?.difficulty;
    const srcHtml = srcName
      ? ` · Nguồn tham khảo: ${srcUrl ? `<a href="${escapeHtml(srcUrl)}" target="_blank" rel="noopener noreferrer" style="color:inherit;font-weight:700;text-decoration:underline;">${escapeHtml(srcName)} ↗</a>` : `<strong>${escapeHtml(srcName)}</strong>`}${srcDiff ? ` · Độ khó: ${escapeHtml(srcDiff)}` : ""}`
      : "";
    const tipHtml = hasKey
      ? " — Có thể bấm '📁 Tải ảnh' để Gemini AI quét mẫu riêng của bạn."
      : "";
    traceBox.innerHTML = `📚 Đang xem mẫu chuẩn trong thư viện${srcHtml}${tipHtml}`;
    traceBox.classList.remove("hidden");
  } else {
    const ang = state.analysis?.angles_count || 1;
    traceBox.className = "api-trace-banner";
    traceBox.textContent = `⚪ Kết quả này được xử lý bằng thuật toán Offline CV trên máy (${ang > 1 ? `đối chiếu ${ang} góc chụp, ` : ""}không dùng Gemini API).`;
    traceBox.classList.remove("hidden");
  }

  const warnBox = document.getElementById("proj-warning");
  if (state.analysis?.gemini_warning) {
    warnBox.innerHTML = `${escapeHtml(state.analysis.gemini_warning)} <button type="button" id="btn-warn-open-settings" class="btn btn-sm btn-secondary" style="margin-left:8px;">⚙️ Nhập Gemini API Key</button>`;
    warnBox.classList.remove("hidden");
    warnBox.querySelector("#btn-warn-open-settings")?.addEventListener("click", () => {
      document.getElementById("btn-open-settings").click();
    });
  } else {
    warnBox.classList.add("hidden");
  }

  renderFinishedLinksBar();

  document.getElementById("stat-stitches").textContent = p.stats.total_stitches.toLocaleString("vi-VN");
  document.getElementById("stat-yarn").textContent = `${p.stats.total_grams}g (${p.stats.total_meters}m)`;
  document.getElementById("stat-parts").textContent = `${p.stats.total_parts} phần`;
  document.getElementById("stat-time").textContent = `~${p.stats.estimated_minutes} phút`;

  // Palette
  document.getElementById("palette-list").innerHTML = p.color_palette
    .map(
      (c) => `
      <div class="palette-item">
        <span class="swatch-wrap">
          <span class="swatch" style="background:${escapeHtml(c.color_hex)}"></span>
          <strong>${escapeHtml(c.color_name)}</strong>
        </span>
        <span>${c.grams}g (${c.meters}m)</span>
      </div>
    `
    )
    .join("");

  // Materials
  document.getElementById("gauge-info").innerHTML = `<strong>${escapeHtml(p.yarn.name_vi)}</strong> · Gauge: ${escapeHtml(p.yarn.gauge)}`;
  document.getElementById("materials-list").innerHTML = p.materials
    .map((m) => `<li><strong>${escapeHtml(m.item)}</strong> — ${escapeHtml(m.detail)}</li>`)
    .join("");

  // Required Stitches Chips
  document.getElementById("required-stitches-chips").innerHTML = p.required_stitches
    .map((st) => {
      const info = state.stitchMap[st];
      const label = info ? `${st} (${info.name_vi.split("(")[0].trim()})` : st;
      return `<button type="button" class="stitch-chip" data-stitch="${escapeHtml(st)}">${escapeHtml(label)}</button>`;
    })
    .join("");
  document.querySelectorAll("#required-stitches-chips .stitch-chip").forEach((chip) => {
    chip.addEventListener("click", () => openStitchModal(chip.dataset.stitch));
  });

  // Interactive 3D Yarn + Hidden Seams Studio Viewer
  const viewerPartIdx = state.activePartIndex < 0 ? 0 : state.activePartIndex;
  mountViewer3D(
    document.getElementById("viewer3d-container"),
    p,
    viewerPartIdx,
    (idx) => {
      state.activePartIndex = idx;
      renderPatternPanel();
    },
    {
      activeRowLabel: state.activeRowLabel,
      onOpenTutorial: (tutId) => openStitchModal(tutId),
      onMutate3D: (partIdx) => {
        const srcPart = p.parts[partIdx];
        const anaPart = state.analysis?.parts?.[partIdx];
        if (srcPart && anaPart) {
          if (srcPart.painted_stitches) anaPart.painted_stitches = srcPart.painted_stitches;
          else delete anaPart.painted_stitches;
          if (srcPart.v3d_delta_cm) anaPart.v3d_delta_cm = srcPart.v3d_delta_cm;
          else delete anaPart.v3d_delta_cm;
          if (srcPart.v3d_rot_delta) anaPart.v3d_rot_delta = srcPart.v3d_rot_delta;
          else delete anaPart.v3d_rot_delta;
          if (srcPart.user_scale_3d) anaPart.user_scale_3d = srcPart.user_scale_3d;
          else delete anaPart.user_scale_3d;
        }
        if (state.currentSavedId) {
          const item = state.savedProjects.find((x) => x.id === state.currentSavedId);
          if (item) {
            item.project = JSON.parse(JSON.stringify(state.project));
            item.analysis = JSON.parse(JSON.stringify(state.analysis));
            item.updatedAt = new Date().toISOString();
            persistSavedProjects();
          }
        }
      },
    }
  );

  // Part tabs ordered chronologically in No-Sew mode, with unified A->Z Practice Flow first
  const orderedEntries = getPracticeOrderedParts(p);
  if (state.activePartIndex === -1 && (p.assembly_mode !== "no_sew" || p.parts.length <= 1)) {
    state.activePartIndex = 0;
  }
  const tabsWrap = document.getElementById("part-tabs");
  const flowTabHtml =
    p.assembly_mode === "no_sew" && p.parts.length > 1
      ? `<button type="button" class="part-tab part-tab-flow ${state.activePartIndex === -1 ? "active" : ""}" data-pidx="-1">🧶 Lộ trình Móc/Đan Liền (${p.parts.length} bước)</button>`
      : "";
  tabsWrap.innerHTML =
    flowTabHtml +
    orderedEntries
      .map(
        ({ part, origIdx }, seqPos) => `
      <button type="button" class="part-tab ${origIdx === state.activePartIndex ? "active" : ""}" data-pidx="${origIdx}">
        ${p.assembly_mode === "no_sew" && p.parts.length > 1 ? `<span class="tab-step-num">${seqPos + 1}.</span>` : ""}
        <span class="swatch" style="background:${escapeHtml(part.color_hex)}"></span>
        ${escapeHtml(part.name)} ${part.quantity > 1 ? `(×${part.quantity})` : ""}
      </button>
    `
      )
      .join("");
  tabsWrap.querySelectorAll(".part-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.activePartIndex = Number(btn.dataset.pidx);
      renderPatternPanel();
    });
  });

  renderActivePartRows();

  // Assembly summary heading + steps
  const asmHeading = document.querySelector(".assembly-card h3");
  if (asmHeading) {
    asmHeading.textContent =
      p.assembly_mode === "no_sew"
        ? "✅ Tóm tắt các mối nối liền không khâu & hoàn thiện cuối"
        : "🪡 Hướng dẫn khâu ráp & hoàn thiện vật thể";
  }

  // Assembly visual illustration + steps
  const assemblyVisual = renderAssemblyVisualSVG(p.parts);
  const asmEl = document.getElementById("assembly-steps");
  asmEl.innerHTML =
    assemblyVisual +
    p.assembly_steps
      .map((a) => {
        const tutBtn = a.tutorial_id
          ? `<div class="assembly-item-actions"><button type="button" class="btn btn-sm ${a.tutorial_id === "face_embroidery" ? "btn-face-guide" : "btn-no-sew-guide"}" data-stitch="${escapeHtml(a.tutorial_id)}">${a.tutorial_id === "face_embroidery" ? "👁️ Xem cách gắn mắt & thêu mặt 🎬" : "🧶 Xem thao tác nối liền 🎬"}</button></div>`
          : "";
        return `
      <div class="assembly-item">
        <strong>${escapeHtml(a.step)} — ${escapeHtml(a.title)}:</strong> ${escapeHtml(a.detail)}
        ${tutBtn}
      </div>
    `;
      })
      .join("");
  asmEl.querySelectorAll("[data-stitch]").forEach((btn) => {
    btn.addEventListener("click", () => openStitchModal(btn.dataset.stitch));
  });
}

function renderFinishedLinksBar() {
  const bar = document.getElementById("finished-links-bar");
  const p = state.project;
  const a = state.analysis;
  if (!bar || !p || !a) return;

  const craftTerm = p.craft === "knitting" ? "knitted knitting" : "crochet amigurumi";
  const searchQuery = encodeURIComponent(`${p.project_title} ${craftTerm} finished`);
  const gImagesUrl = `https://www.google.com/search?tbm=isch&q=${searchQuery}`;
  const pinUrl = `https://www.pinterest.com/search/pins/?q=${searchQuery}`;
  const ytUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(`${p.craft === "knitting" ? "knitting" : "crochet"} tutorial ${p.project_title}`)}`;

  const attachedUrl = a.finished_url || "";
  const attachedLabel = a.finished_label || "Sản phẩm hoàn thiện của bạn";
  const attachedHtml = attachedUrl
    ? `<a href="${escapeHtml(attachedUrl)}" target="_blank" rel="noopener noreferrer" class="finished-link-btn is-attached">🏆 ${escapeHtml(attachedLabel)} ↗</a>`
    : "";
  const sourceOrigHtml = a.source_url
    ? `<a href="${escapeHtml(a.source_url)}" target="_blank" rel="noopener noreferrer" class="finished-link-btn is-attached" title="Mở bài hướng dẫn & ảnh thành phẩm gốc">🌐 Bài hướng dẫn gốc ↗</a>`
    : "";

  bar.innerHTML = `
    <div class="finished-links-row">
      <div class="finished-links-group">
        <span style="font-size:0.78rem;font-weight:700;color:var(--text-muted);">🔗 Mẫu hoàn thiện:</span>
        ${attachedHtml}
        ${sourceOrigHtml}
        <a href="${gImagesUrl}" target="_blank" rel="noopener noreferrer" class="finished-link-btn">📸 Xem ảnh thành phẩm mẫu thật ↗</a>
        <a href="${pinUrl}" target="_blank" rel="noopener noreferrer" class="finished-link-btn">📌 Pinterest ↗</a>
        <a href="${ytUrl}" target="_blank" rel="noopener noreferrer" class="finished-link-btn">🎬 Video hoàn thiện tương tự ↗</a>
      </div>
      <button type="button" id="btn-toggle-finished-link" class="btn btn-sm btn-secondary">
        ${attachedUrl ? "✏️ Sửa link thành phẩm" : "➕ Gắn link sản phẩm hoàn thiện"}
      </button>
    </div>
    <div id="finished-editor-form" class="finished-editor-form hidden">
      <input id="finished-url-input" type="url" class="input" value="${escapeHtml(attachedUrl)}" placeholder="Dán link ảnh / bài đăng / shop sản phẩm hoàn thiện (https://...)" />
      <input id="finished-label-input" type="text" class="input" value="${escapeHtml(a.finished_label || "")}" placeholder="Tên hiển thị (vd: Thành phẩm của tôi)" />
      <button type="button" id="btn-save-finished-link" class="btn btn-sm btn-primary">Lưu link</button>
      ${attachedUrl ? `<button type="button" id="btn-clear-finished-link" class="btn btn-sm btn-ghost">Xóa</button>` : `<button type="button" id="btn-cancel-finished-link" class="btn btn-sm btn-ghost">Đóng</button>`}
    </div>
  `;

  const formEl = bar.querySelector("#finished-editor-form");
  bar.querySelector("#btn-toggle-finished-link")?.addEventListener("click", () => {
    formEl.classList.toggle("hidden");
  });
  bar.querySelector("#btn-cancel-finished-link")?.addEventListener("click", () => {
    formEl.classList.add("hidden");
  });
  bar.querySelector("#btn-clear-finished-link")?.addEventListener("click", () => {
    delete a.finished_url;
    delete a.finished_label;
    if (state.currentSavedId) {
      const item = state.savedProjects.find((x) => x.id === state.currentSavedId);
      if (item) {
        item.analysis = JSON.parse(JSON.stringify(a));
        persistSavedProjects();
      }
    }
    renderFinishedLinksBar();
  });
  bar.querySelector("#btn-save-finished-link")?.addEventListener("click", () => {
    let rawUrl = (bar.querySelector("#finished-url-input")?.value || "").trim();
    const rawLbl = (bar.querySelector("#finished-label-input")?.value || "").trim();
    if (!rawUrl) return;
    if (!/^https?:\/\//i.test(rawUrl)) rawUrl = `https://${rawUrl}`;
    a.finished_url = rawUrl;
    a.finished_label = rawLbl || "Sản phẩm hoàn thiện";
    if (state.currentSavedId) {
      const item = state.savedProjects.find((x) => x.id === state.currentSavedId);
      if (item) {
        item.analysis = JSON.parse(JSON.stringify(a));
        item.updatedAt = new Date().toISOString();
        persistSavedProjects();
      }
    }
    renderFinishedLinksBar();
  });
}

function getPracticeOrderedParts(project) {
  if (!project?.parts?.length) return [];
  const seq = project.practice_sequence;
  if (project.assembly_mode === "no_sew" && Array.isArray(seq) && seq.length) {
    const byId = new Map(project.parts.map((part, origIdx) => [part.id, { part, origIdx }]));
    const out = [];
    for (const id of seq) {
      if (byId.has(id)) {
        out.push(byId.get(id));
        byId.delete(id);
      }
    }
    for (const leftover of byId.values()) out.push(leftover);
    return out;
  }
  return project.parts.map((part, origIdx) => ({ part, origIdx }));
}

function buildRowItemHtml(part, origIdx, r, projKey, defaultCcId, defaultNoSewId) {
  const rKey = `${projKey}::${part.id}::${r.label}`;
  const isDone = Boolean(state.doneRows[rKey]);
  const isActive = state.activeRowKey === rKey;
  const symbolStrip = state.visualMode ? renderRowSymbolStrip(r) : "";
  const primaryStitch = (r.stitches || []).find((s) => s !== "sc" && s !== "K") || (r.stitches || [])[0] || "sc";
  const stitchBtns = (r.stitches || [])
    .map((s) => `<button type="button" class="stitch-chip" data-stitch="${escapeHtml(s)}">${escapeHtml(s)}</button>`)
    .join(" ");
  const rowColorDot = r.color_hex
    ? `<span class="row-color-pill"><span class="swatch" style="background:${escapeHtml(r.color_hex)};width:10px;height:10px;"></span>${r.color_change ? `Chuyển sang ${escapeHtml(r.color_name || "màu mới")}` : escapeHtml(r.color_name || part.color_name)}</span>`
    : "";
  const colorGuideBtn = r.color_change
    ? `<button type="button" class="btn btn-sm btn-color-guide" data-stitch="${escapeHtml(r.color_change_id || defaultCcId)}" title="Xem hướng dẫn chuyển màu len">🎨 Đổi màu 🎬</button>`
    : "";
  const noSewGuideBtn = r.no_sew_join
    ? `<button type="button" class="btn btn-sm btn-no-sew-guide" data-stitch="${escapeHtml(r.join_guide_id || defaultNoSewId)}" title="Xem thao tác nối không khâu">🧶 Thao tác nối liền 🎬</button>`
    : "";
  const faceGuideBtn = r.face_embroidery
    ? `<button type="button" class="btn btn-sm btn-face-guide" data-stitch="face_embroidery" title="Xem cách gắn mắt chốt & thêu mặt">👁️ Gắn mắt &amp; thêu mặt 🎬</button>`
    : "";

  return `
    <div class="row-item ${isDone ? "done-row" : ""} ${isActive ? "active-row" : ""} ${r.color_change ? "color-switch-row" : ""} ${r.no_sew_join ? "no-sew-row" : ""}" data-rkey="${escapeHtml(rKey)}" data-count="${r.stitch_count}" data-rlabel="${escapeHtml(r.label)}" data-pidx="${origIdx}" data-pname="${escapeHtml(part.name)}" data-primary-stitch="${escapeHtml(primaryStitch)}">
      <input type="checkbox" class="row-check" ${isDone ? "checked" : ""} aria-label="Đánh dấu xong ${escapeHtml(r.label)}" />
      <span class="row-label">${escapeHtml(r.label)}</span>
      <div class="row-body">
        <div class="row-body-head">
          ${rowColorDot}
          <span class="row-count-pill">[${r.stitch_count} mũi]</span>
        </div>
        ${symbolStrip}
        <div class="row-instr">${escapeHtml(r.instruction)}</div>
        ${r.note ? `<span class="row-note">💡 ${escapeHtml(r.note)}</span>` : ""}
        <div class="row-actions-bar">
          ${noSewGuideBtn}
          ${faceGuideBtn}
          ${colorGuideBtn}
          <button type="button" class="btn btn-sm btn-secondary btn-row-video" data-stitch="${escapeHtml(primaryStitch)}" title="Xem video mô phỏng thao tác hàng này">🎬 Video</button>
          ${stitchBtns}
        </div>
      </div>
    </div>
  `;
}

function wireRowItemInteractions(view) {
  view.querySelectorAll(".row-item").forEach((rowEl) => {
    const rKey = rowEl.dataset.rkey;
    const target = Number(rowEl.dataset.count) || 0;
    const rLabel = rowEl.dataset.rlabel;
    const partName = rowEl.dataset.pname || "";

    rowEl.querySelector(".row-check").addEventListener("click", (e) => {
      e.stopPropagation();
      state.doneRows[rKey] = e.target.checked;
      saveDoneRows();
      renderActivePartRows();
    });

    rowEl.addEventListener("click", (e) => {
      const stitchTarget = e.target.closest("[data-stitch]");
      if (stitchTarget) {
        e.stopPropagation();
        openStitchModal(stitchTarget.dataset.stitch);
        return;
      }
      state.activeRowKey = rKey;
      state.activeRowLabel = rLabel;
      state.stitchCounter = 0;
      state.stitchTarget = target;
      document.getElementById("counter-active-row").textContent = `Đang theo dõi: ${partName} — ${rLabel}`;
      updateCounterUI();
      highlightViewer3DRow(rowEl.dataset.pidx != null ? Number(rowEl.dataset.pidx) : state.activePartIndex, rLabel);
      renderActivePartRows();
    });
  });
}

function renderActivePartRows() {
  const view = document.getElementById("part-pattern-view");
  const p = state.project;
  if (!p?.parts?.length) return;

  const projKey = p.project_title;
  const defaultCcId = p.craft === "knitting" ? "knit_color_change" : "color_change";
  const defaultNoSewId = p.craft === "knitting" ? "knit_seamless" : "no_sew_join";
  const legendBar = state.visualMode ? renderSymbolLegend(p.craft) : "";

  // UNIFIED CHRONOLOGICAL NO-SEW PRACTICE FLOW (Bước 1 -> Hoàn thiện)
  if (state.activePartIndex === -1) {
    const ordered = getPracticeOrderedParts(p);
    const blocksHtml = ordered
      .map(({ part, origIdx }, stepIdx) => {
        const totalR = (part.rows || []).length;
        const doneR = (part.rows || []).filter((r) => state.doneRows[`${projKey}::${part.id}::${r.label}`]).length;
        const rowsHtml = (part.rows || [])
          .map((r) => buildRowItemHtml(part, origIdx, r, projKey, defaultCcId, defaultNoSewId))
          .join("");
        const neckBridgeHtml = part.no_sew_neck
          ? `<div class="flow-neck-bridge">⬇️ <strong>KHÔNG CẮT SỢI:</strong> Giữ nguyên vòng cổ đang mở trên kim → móc/đan thẳng tiếp lên <strong>Bước ${stepIdx + 2} (Đầu)</strong> ngay bên dưới!</div>`
          : "";
        return `
          <section class="flow-step-card" data-flow-pidx="${origIdx}">
            <div class="flow-step-head">
              <div class="flow-step-title">
                <span class="flow-step-num">Bước ${stepIdx + 1}/${ordered.length}</span>
                <span class="swatch" style="background:${escapeHtml(part.color_hex)}"></span>
                <strong>${escapeHtml(part.name)}</strong>
                ${part.quantity > 1 ? `<span class="badge badge-warm">Làm ${part.quantity} chiếc</span>` : ""}
                <span class="badge ${part.practice_stage === 1 ? "badge-sage" : "badge-warm"}">${escapeHtml(part.practice_badge || "")}</span>
              </div>
              <div class="flow-step-meta">
                <span class="badge">${doneR}/${totalR} hàng</span>
                <button type="button" class="btn btn-sm btn-ghost btn-focus-part" data-jump-part="${origIdx}">🔍 Xem riêng &amp; 3D</button>
              </div>
            </div>
            <div class="rows-list">${rowsHtml}</div>
          </section>
          ${neckBridgeHtml}
        `;
      })
      .join("");

    view.innerHTML = `
      <div class="part-header-bar">
        <div>
          <strong>🧶 Lộ trình thực hành nối liền từ Bước 1 → Hoàn thành</strong>
          <span style="color:var(--text-muted);font-size:0.84rem;display:block;margin-top:2px;">
            Móc/đan đúng theo thứ tự từ trên xuống: làm sẵn chi tiết chờ ở Bước 1 → móc kẹp thẳng vào Thân &amp; Đầu ở Bước 2–3 → hoàn thiện nối đỉnh ở Bước 4 (không khâu rời!).
          </span>
        </div>
        <button type="button" id="btn-toggle-visual-mode" class="btn btn-sm ${state.visualMode ? "btn-primary" : "btn-secondary"}">
          ${state.visualMode ? "🎨 Chế độ Hình ảnh: BẬT" : "📝 Chế độ Ký hiệu chữ"}
        </button>
      </div>
      ${legendBar}
      <div class="flow-timeline">${blocksHtml}</div>
    `;

    view.querySelector("#btn-toggle-visual-mode").addEventListener("click", () => {
      state.visualMode = !state.visualMode;
      renderActivePartRows();
    });
    view.querySelectorAll(".btn-focus-part").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activePartIndex = Number(btn.dataset.jumpPart);
        renderPatternPanel();
      });
    });
    wireRowItemInteractions(view);
    return;
  }

  // SINGLE PART FOCUSED VIEW
  const part = p.parts[state.activePartIndex];
  if (!part) return;

  const hasColorSwitches = part.rows.some((r) => r.color_change) || (part.color_breakdown && part.color_breakdown.length > 1);
  const colorBannerHtml = hasColorSwitches
    ? `<div class="part-color-banner">
        <div>
          <strong>🎨 Phần này có phối &amp; chuyển màu len:</strong>
          ${(part.color_breakdown || []).map((cb) => `<span class="row-color-pill" style="margin:0 0 0 4px;"><span class="swatch" style="background:${escapeHtml(cb.color_hex)};width:10px;height:10px;"></span>${escapeHtml(cb.color_name)} (~${cb.grams}g)</span>`).join("")}
        </div>
        <button type="button" id="btn-part-color-tutorial" class="btn btn-sm btn-color-guide">🎬 Xem cách đổi màu len không bị gờ</button>
      </div>`
    : "";

  const hasNoSew = part.rows.some((r) => r.no_sew_join);
  const firstNoSewGuide = part.rows.find((r) => r.no_sew_join)?.join_guide_id || defaultNoSewId;
  const noSewBannerHtml = hasNoSew
    ? `<div class="part-no-sew-banner">
        <div><strong>🧶 Nối liền trong chart (${escapeHtml(part.practice_badge || "No-Sew")}):</strong> Các hàng tô xanh bên dưới gắn trực tiếp bộ phận không cần khâu.</div>
        <button type="button" id="btn-part-nosew-tutorial" class="btn btn-sm btn-no-sew-guide">🧶 Xem thao tác nối liền 🎬</button>
      </div>`
    : "";

  const rowsHtml = part.rows
    .map((r) => buildRowItemHtml(part, state.activePartIndex, r, projKey, defaultCcId, defaultNoSewId))
    .join("");

  const layerSvg = state.visualMode
    ? renderPartLayerSVG(part, state.activeRowLabel || part.rows[0]?.label, state.doneRows, projKey)
    : "";

  view.innerHTML = `
    <div class="part-header-bar">
      <div>
        <strong>${escapeHtml(part.name)}</strong>
        <span style="color:var(--text-muted);font-size:0.84rem;">
          · Kích thước ~${part.dimensions_cm.width} × ${part.dimensions_cm.height} cm · Số lượng: ${part.quantity}
          ${part.stuffing ? " · Có nhồi bông" : ""}
        </span>
      </div>
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <button type="button" id="btn-toggle-visual-mode" class="btn btn-sm ${state.visualMode ? "btn-primary" : "btn-secondary"}">
          ${state.visualMode ? "🎨 Chế độ Hình ảnh: BẬT" : "📝 Chế độ Ký hiệu chữ"}
        </button>
        <span class="badge badge-warm">${part.yarn_grams}g len (${part.yarn_meters}m)</span>
      </div>
    </div>
    ${noSewBannerHtml}
    ${colorBannerHtml}
    ${legendBar}
    <div class="${state.visualMode ? "part-visual-layout" : ""}">
      <div class="rows-list">${rowsHtml}</div>
      ${layerSvg}
    </div>
  `;

  view.querySelector("#btn-part-nosew-tutorial")?.addEventListener("click", () => openStitchModal(firstNoSewGuide));
  view.querySelector("#btn-part-color-tutorial")?.addEventListener("click", () => openStitchModal(defaultCcId));
  view.querySelector("#btn-toggle-visual-mode").addEventListener("click", () => {
    state.visualMode = !state.visualMode;
    renderActivePartRows();
  });

  wireRowItemInteractions(view);
}

function updateCounterUI() {
  document.getElementById("stitch-counter-val").textContent = String(state.stitchCounter);
  document.getElementById("stitch-counter-target").textContent =
    state.stitchTarget > 0 ? `/ ${state.stitchTarget} mũi` : "/ -- mũi";
}

// --- STITCH LIBRARY & MODAL ---
function renderStitchLibrary() {
  const craft = document.getElementById("lib-craft-filter").value;
  const level = document.getElementById("lib-level-filter").value;
  const grid = document.getElementById("stitch-library-grid");

  const items = state.stitches.filter((s) => {
    if (craft !== "all" && s.craft !== craft) return false;
    if (level !== "all" && s.level !== level) return false;
    return true;
  });

  grid.innerHTML = items
    .map(
      (s) => `
      <article class="stitch-card" data-stitch="${escapeHtml(s.id)}">
        <div class="stitch-card-head">
          <div>
            <div class="stitch-card-title">${escapeHtml(s.name_vi)}</div>
            <small style="color:var(--text-muted)">US: <code>${escapeHtml(s.us)}</code> · UK: <code>${escapeHtml(s.uk)}</code> · VN: <code>${escapeHtml(s.vi_short)}</code></small>
          </div>
          <span class="badge ${s.level === "basic" ? "badge-sage" : s.level === "intermediate" ? "badge-amber" : "badge-warm"}">
            ${escapeHtml(s.level_vi)}
          </span>
        </div>
        <div class="stitch-card-svg">${renderStitchDiagram(s.diagram_type)}</div>
        <p style="margin:0;font-size:0.84rem;color:var(--text-muted)">${escapeHtml(s.summary_vi)}</p>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:auto;">
          <span class="badge badge-warm">🎬 Bấm để xem Video mô phỏng</span>
        </div>
      </article>
    `
    )
    .join("");

  grid.querySelectorAll(".stitch-card").forEach((card) => {
    card.addEventListener("click", () => openStitchModal(card.dataset.stitch));
  });
}

function openStitchModal(stitchId) {
  const s = state.stitchMap[stitchId];
  const body = document.getElementById("stitch-modal-body");
  if (!s) {
    stopActiveStitchPlayer();
    body.innerHTML = `<h3>Ký hiệu: ${escapeHtml(stitchId)}</h3><p>Chưa có hướng dẫn chi tiết cho ký hiệu này.</p>`;
  } else {
    const activeColor = state.project?.parts?.[state.activePartIndex]?.color_hex || "#C85A32";
    const ytQuery = encodeURIComponent(`${s.craft === "knitting" ? "how to knit" : "how to crochet"} ${s.name_en} tutorial`);
    body.innerHTML = `
      <div class="hero-tags" style="margin-bottom:8px;">
        <span class="badge badge-warm">${s.craft === "crochet" ? "Móc len" : "Đan len"}</span>
        <span class="badge badge-sage">${escapeHtml(s.level_vi)}</span>
        <span class="badge">US: ${escapeHtml(s.us)} | UK: ${escapeHtml(s.uk)} | VN: ${escapeHtml(s.vi_short)}</span>
      </div>
      <h3 style="margin:0 0 6px;">${escapeHtml(s.name_vi)}</h3>
      <p style="color:var(--text-muted);font-size:0.86rem;margin-top:0;margin-bottom:10px;">${escapeHtml(s.summary_vi)}</p>
      <div id="modal-video-player"></div>
      <div class="assembly-item" style="background:var(--sage-soft);border-color:#c6dbb6;margin-top:10px;">
        <strong>💡 Mẹo kỹ thuật:</strong> ${escapeHtml(s.tips_vi)}
      </div>
      <div style="margin-top:10px;display:flex;justify-content:flex-end;">
        <a href="https://www.youtube.com/results?search_query=${ytQuery}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-secondary">
          📺 Xem thêm video tay thật trên YouTube ↗
        </a>
      </div>
    `;
    document.getElementById("stitch-modal").classList.remove("hidden");
    mountStitchPlayer(document.getElementById("modal-video-player"), s, activeColor);
    return;
  }
  document.getElementById("stitch-modal").classList.remove("hidden");
}

// --- EXPORT MARKDOWN ---
function exportMarkdown() {
  const p = state.project;
  if (!p) return;
  const lines = [
    `# ${p.project_title}`,
    `- Kỹ thuật: ${p.craft_vi} (${p.notation.toUpperCase()}) · ${p.assembly_mode_vi || "Nối liền No-Sew"}`,
    `- Loại len: ${p.yarn.name_vi} (${p.yarn.gauge})`,
    `- Tổng số mũi: ${p.stats.total_stitches} · Len ước tính: ${p.stats.total_grams}g (${p.stats.total_meters}m)`,
    ...(state.analysis?.finished_url ? [`- Link sản phẩm hoàn thiện: ${state.analysis.finished_url}`] : []),
    "",
    "## Dụng cụ & Màu len",
    ...p.color_palette.map((c) => `- ${c.color_name} (${c.color_hex}): ${c.grams}g`),
    ...p.materials.map((m) => `- ${m.item}: ${m.detail}`),
    "",
  ];

  for (const { part } of getPracticeOrderedParts(p)) {
    const stageTxt = part.practice_badge ? ` · ${part.practice_badge}` : "";
    lines.push(`## ${part.name} (SL: ${part.quantity}, ~${part.dimensions_cm.width}×${part.dimensions_cm.height}cm${stageTxt})`);
    for (const r of part.rows) {
      const note = r.note ? ` — *${r.note}*` : "";
      lines.push(`- **${r.label}:** ${r.instruction} [${r.stitch_count} mũi]${note}`);
    }
    lines.push("");
  }

  lines.push("## Hướng dẫn khâu ráp");
  for (const a of p.assembly_steps) {
    lines.push(`1. **${a.title}:** ${a.detail}`);
  }

  const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${p.project_title.toLowerCase().replace(/\s+/g, "-")}.md`;
  a.click();
  URL.revokeObjectURL(url);
}

// --- SAVED PROJECTS MANAGER ---
function updateSaveButtonUI() {
  const btn = document.getElementById("btn-save-project");
  if (!btn) return;
  btn.textContent = state.currentSavedId ? "✅ Đã lưu (Cập nhật tiến độ)" : "💾 Lưu mẫu này";
}

function computeProjectProgress(project, doneRowsMap) {
  if (!project?.parts) return { done: 0, total: 0, pct: 0 };
  const title = project.project_title;
  let total = 0;
  let done = 0;
  for (const part of project.parts) {
    for (const r of part.rows || []) {
      total += 1;
      const rKey = `${title}::${part.id}::${r.label}`;
      if (doneRowsMap && doneRowsMap[rKey]) done += 1;
    }
  }
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  return { done, total, pct };
}

function saveCurrentProject() {
  if (!state.analysis || !state.project) return;
  const now = new Date().toISOString();
  const existing = state.currentSavedId ? state.savedProjects.find((p) => p.id === state.currentSavedId) : null;

  if (existing) {
    existing.title = state.project.project_title;
    existing.craft = state.craft;
    existing.assemblyMode = state.assemblyMode;
    existing.yarnId = state.yarnId;
    existing.notation = state.notation;
    existing.scaleFactor = state.scaleFactor;
    existing.analysis = JSON.parse(JSON.stringify(state.analysis));
    existing.project = JSON.parse(JSON.stringify(state.project));
    existing.doneRows = { ...state.doneRows };
    existing.activePartIndex = state.activePartIndex;
    existing.activeRowLabel = state.activeRowLabel;
    existing.stitchCounter = state.stitchCounter;
    existing.updatedAt = now;
  } else {
    const newId = `proj_${Date.now()}`;
    state.savedProjects.unshift({
      id: newId,
      title: state.project.project_title,
      craft: state.craft,
      assemblyMode: state.assemblyMode,
      yarnId: state.yarnId,
      notation: state.notation,
      scaleFactor: state.scaleFactor,
      analysis: JSON.parse(JSON.stringify(state.analysis)),
      project: JSON.parse(JSON.stringify(state.project)),
      doneRows: { ...state.doneRows },
      activePartIndex: state.activePartIndex,
      activeRowLabel: state.activeRowLabel,
      stitchCounter: state.stitchCounter,
      note: "",
      createdAt: now,
      updatedAt: now,
    });
    state.currentSavedId = newId;
  }

  persistSavedProjects();
  updateSaveButtonUI();
  const btn = document.getElementById("btn-save-project");
  if (btn) {
    btn.textContent = "✅ Đã lưu vào Kho mẫu!";
    setTimeout(updateSaveButtonUI, 1600);
  }
}

function formatViDate(iso) {
  try {
    return new Date(iso).toLocaleString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  } catch {
    return iso;
  }
}

function openSavedProjectsModal() {
  renderSavedProjectsList();
  document.getElementById("saved-projects-modal").classList.remove("hidden");
}

function renderSavedProjectsList() {
  const wrap = document.getElementById("saved-projects-list");
  if (!state.savedProjects.length) {
    wrap.innerHTML = `<div class="saved-empty">Chưa có mẫu nào được lưu. Bấm <strong>"💾 Lưu mẫu này"</strong> trên bản hướng dẫn để lưu tiến độ làm tiếp cho những ngày sau.</div>`;
    return;
  }

  wrap.innerHTML = state.savedProjects
    .map((item) => {
      const prog = computeProjectProgress(item.project, item.doneRows);
      const isCurrent = item.id === state.currentSavedId;
      const craftTxt = item.craft === "knitting" ? "Đan len" : "Móc len";
      return `
        <div class="saved-card ${isCurrent ? "is-current" : ""}" data-sid="${escapeHtml(item.id)}">
          <div class="saved-card-head">
            <div>
              <strong>${escapeHtml(item.title)}</strong>
              <small>${craftTxt} · ${item.project?.parts?.length || 0} bộ phận · Cập nhật: ${formatViDate(item.updatedAt || item.createdAt)}</small>
            </div>
            <span class="badge ${prog.pct === 100 ? "badge-sage" : "badge-warm"}">${prog.done}/${prog.total} hàng (${prog.pct}%)</span>
          </div>
          <div class="progress-track"><div class="progress-fill" style="width:${prog.pct}%"></div></div>
          <input type="text" class="input saved-note-input" value="${escapeHtml(item.note || "")}" placeholder="Ghi chú cá nhân (vd: đang làm tới tai phải, kim 2.5mm)..." />
          <div class="saved-card-actions">
            <button type="button" class="btn btn-sm btn-primary saved-resume">▶ Làm tiếp</button>
            <button type="button" class="btn btn-sm btn-secondary saved-remake">🔁 Làm lại từ đầu</button>
            <button type="button" class="btn btn-sm btn-ghost saved-export">📤 Xuất JSON</button>
            <button type="button" class="btn btn-sm btn-ghost saved-delete" style="color:#b42318;">🗑️ Xóa</button>
          </div>
        </div>
      `;
    })
    .join("");

  wrap.querySelectorAll(".saved-card").forEach((card) => {
    const sid = card.dataset.sid;
    const item = state.savedProjects.find((x) => x.id === sid);
    if (!item) return;

    card.querySelector(".saved-note-input").addEventListener("change", (e) => {
      item.note = e.target.value;
      persistSavedProjects();
    });
    card.querySelector(".saved-resume").addEventListener("click", () => {
      loadSavedProject(sid, false);
      closeModal("saved-projects-modal");
    });
    card.querySelector(".saved-remake").addEventListener("click", () => {
      loadSavedProject(sid, true);
      closeModal("saved-projects-modal");
    });
    card.querySelector(".saved-export").addEventListener("click", () => exportSavedProjectJson(sid));
    card.querySelector(".saved-delete").addEventListener("click", () => {
      state.savedProjects = state.savedProjects.filter((x) => x.id !== sid);
      if (state.currentSavedId === sid) {
        state.currentSavedId = null;
        updateSaveButtonUI();
      }
      persistSavedProjects();
      renderSavedProjectsList();
    });
  });
}

async function loadSavedProject(sid, resetProgress = false) {
  const item = state.savedProjects.find((x) => x.id === sid);
  if (!item) return;

  state.craft = item.craft || "crochet";
  state.assemblyMode = item.assemblyMode || "no_sew";
  state.yarnId = item.yarnId || "milk_cotton_50g";
  state.notation = item.notation || "us";
  state.scaleFactor = Number(item.scaleFactor || 1.0);
  state.analysis = JSON.parse(JSON.stringify(item.analysis));
  state.project = JSON.parse(JSON.stringify(item.project));
  state.currentSavedId = sid;

  if (resetProgress) {
    state.doneRows = {};
    state.activePartIndex = 0;
    state.activeRowLabel = null;
    state.stitchCounter = 0;
    item.doneRows = {};
    item.updatedAt = new Date().toISOString();
    persistSavedProjects();
  } else {
    state.doneRows = { ...(item.doneRows || {}) };
    state.activePartIndex = item.activePartIndex || 0;
    state.activeRowLabel = item.activeRowLabel || null;
    state.stitchCounter = item.stitchCounter || 0;
  }
  saveDoneRows();

  // Sync left-hand controls to match loaded project
  document.querySelectorAll("#craft-toggle .seg-btn").forEach((b) => b.classList.toggle("active", b.dataset.value === state.craft));
  document.querySelectorAll("#assembly-mode-toggle .seg-btn").forEach((b) => b.classList.toggle("active", b.dataset.value === state.assemblyMode));
  document.getElementById("yarn-select").value = state.yarnId;
  document.getElementById("notation-select").value = state.notation;
  document.getElementById("scale-range").value = String(state.scaleFactor);
  document.getElementById("scale-label").textContent = `${state.scaleFactor.toFixed(1)}×`;

  state.lastImageDataUrl = null;
  state.angleImages = [];
  renderMultiAngleBar();
  document.querySelectorAll(".preset-btn").forEach((b) => b.classList.remove("active"));
  resetScanCanvas();
  renderPartsEditor();
  renderPatternPanel();
  updateCounterUI();
}

function exportSavedProjectJson(sid) {
  const item = state.savedProjects.find((x) => x.id === sid);
  if (!item) return;
  const blob = new Blob([JSON.stringify(item, null, 2)], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${(item.title || "mau-len").toLowerCase().replace(/\s+/g, "-")}.lencraft.json`;
  a.click();
  URL.revokeObjectURL(url);
}

function importSavedProjectJson(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result || "{}"));
      if (!parsed.analysis || !parsed.project) throw new Error("File không đúng định dạng mẫu LenCraft.");
      parsed.id = `proj_${Date.now()}`;
      parsed.updatedAt = new Date().toISOString();
      state.savedProjects.unshift(parsed);
      persistSavedProjects();
      renderSavedProjectsList();
      loadSavedProject(parsed.id, false);
      closeModal("saved-projects-modal");
    } catch (err) {
      alert("Không thể nhập file mẫu: " + err.message);
    }
  };
  reader.readAsText(file);
}

init().catch((err) => console.error("Init failed:", err));
