(() => {
  const DEFAULTS = { engine: "lite", multiPv: 3, showOpponent: false, myColor: "auto", depth: 12 };
  const KEY = "kibitz.config";
  const PREVIEW_KEY = "kibitz.popup.preview";
  const API = "http://localhost:4173";
  const ENGINE_LABEL = { lite: "Lite", full: "Full" };
  const ENGINE_NOTE = {
    lite: "Fast start, small network. Good for quick hints.",
    full: "Stronger network. Adds a short load and more memory.",
  };

  const storage = (() => {
    try {
      return globalThis.chrome?.storage?.local ?? null;
    } catch {
      return null;
    }
  })();

  const $ = (id) => document.getElementById(id);
  const dot = $("status-dot");
  const statusText = $("status-text");
  const engineNote = $("engine-note");
  const depthSelect = $("depth");
  const colorSelect = $("color");
  const opponentInput = $("opponent");
  const versionLabel = $("version");

  let config = { ...DEFAULTS };
  let healthTimer = null;
  let ensuring = null;

  function loadConfig() {
    if (storage) {
      return storage
        .get(KEY)
        .then((data) => (data?.[KEY] && typeof data[KEY] === "object" ? { ...DEFAULTS, ...data[KEY] } : { ...DEFAULTS }))
        .catch(() => ({ ...DEFAULTS }));
    }
    try {
      return Promise.resolve({ ...DEFAULTS, ...JSON.parse(localStorage.getItem(PREVIEW_KEY) || "{}") });
    } catch {
      return Promise.resolve({ ...DEFAULTS });
    }
  }

  function saveConfig() {
    const snapshot = { ...config };
    if (storage) {
      return storage.set({ [KEY]: snapshot }).catch(() => {});
    }
    try {
      localStorage.setItem(PREVIEW_KEY, JSON.stringify(snapshot));
    } catch {
      // preview storage denied
    }
    return Promise.resolve();
  }

  function render() {
    for (const button of document.querySelectorAll("[data-engine]")) {
      button.classList.toggle("on", button.dataset.engine === config.engine);
    }
    for (const button of document.querySelectorAll("[data-n]")) {
      button.classList.toggle("on", Number(button.dataset.n) === config.multiPv);
    }
    if (![...depthSelect.options].some((option) => option.value === String(config.depth))) {
      const option = document.createElement("option");
      option.value = String(config.depth);
      option.textContent = String(config.depth);
      depthSelect.append(option);
    }
    depthSelect.value = String(config.depth);
    colorSelect.value = config.myColor;
    opponentInput.checked = Boolean(config.showOpponent);
    engineNote.textContent = ENGINE_NOTE[config.engine] || "";
    const manifest = globalThis.chrome?.runtime?.getManifest?.();
    versionLabel.textContent = manifest ? `v${manifest.version}` : "Preview";
  }

  function setStatus(state, text) {
    dot.className = `dot ${state}`;
    statusText.textContent = text;
  }

  async function health() {
    try {
      const response = await fetch(`${API}/api/health`, {
        cache: "no-store",
        signal: AbortSignal.timeout(2500),
      });
      if (!response.ok) return null;
      return await response.json();
    } catch {
      return null;
    }
  }

  async function refreshHealth() {
    const data = await health();
    if (!data) {
      setStatus("offline", "Server offline. Run npm start.");
      return null;
    }
    if (!data.ready) {
      setStatus("pending", `Loading ${ENGINE_LABEL[data.engine] || data.engine} engine…`);
      return data;
    }
    if (data.engine !== config.engine) {
      setStatus("pending", `Starting ${ENGINE_LABEL[config.engine]} engine…`);
      return data;
    }
    setStatus("online", `${ENGINE_LABEL[data.engine] || data.engine} engine ready`);
    return data;
  }

  function pollUntilReady(kind, tries = 40) {
    clearTimeout(healthTimer);
    healthTimer = setTimeout(async () => {
      const data = await refreshHealth();
      if (tries <= 0) return;
      if (data && (data.engine !== kind || !data.ready)) pollUntilReady(kind, tries - 1);
    }, 500);
  }

  async function ensureEngine() {
    if (ensuring === config.engine) return;
    ensuring = config.engine;
    setStatus("pending", `Starting ${ENGINE_LABEL[config.engine]} engine…`);
    try {
      await fetch(`${API}/api/engine?name=${encodeURIComponent(config.engine)}`, { cache: "no-store" });
    } catch {
      // server offline, health polling will report it
    }
    pollUntilReady(config.engine);
  }

  async function selectEngine(kind) {
    if (config.engine === kind) return;
    config.engine = kind;
    render();
    await saveConfig();
    ensuring = null;
    ensureEngine();
  }

  function bind() {
    for (const button of document.querySelectorAll("[data-engine]")) {
      button.addEventListener("click", () => selectEngine(button.dataset.engine));
    }
    for (const button of document.querySelectorAll("[data-n]")) {
      button.addEventListener("click", () => {
        config.multiPv = Number(button.dataset.n);
        render();
        saveConfig();
      });
    }
    depthSelect.addEventListener("change", () => {
      config.depth = Number(depthSelect.value);
      saveConfig();
    });
    colorSelect.addEventListener("change", () => {
      config.myColor = colorSelect.value;
      saveConfig();
    });
    opponentInput.addEventListener("change", () => {
      config.showOpponent = opponentInput.checked;
      saveConfig();
    });
    if (storage && globalThis.chrome?.storage?.onChanged) {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== "local" || !changes[KEY]?.newValue) return;
        const previousEngine = config.engine;
        config = { ...DEFAULTS, ...changes[KEY].newValue };
        render();
        if (config.engine !== previousEngine) {
          ensuring = null;
          ensureEngine();
        }
      });
    }
  }

  async function init() {
    config = await loadConfig();
    render();
    bind();
    const data = await refreshHealth();
    if (data && (data.engine !== config.engine || !data.ready)) {
      ensuring = null;
      ensureEngine();
    } else if (data) {
      ensuring = config.engine;
    }
    setInterval(refreshHealth, 2000);
  }

  init();
})();
