(() => {
  // ---- Theme Toggle ----
  const themeToggle = document.getElementById("theme-toggle");
  const iconSun = document.getElementById("icon-sun");
  const iconMoon = document.getElementById("icon-moon");
  const themeLabel = document.getElementById("theme-label");

  function syncThemeUI() {
    const isDark = document.documentElement.classList.contains("dark");
    iconSun.classList.toggle("hidden", !isDark);
    iconMoon.classList.toggle("hidden", isDark);
    themeLabel.textContent = isDark ? "Light" : "Dark";
  }

  themeToggle.addEventListener("click", () => {
    const isDark = document.documentElement.classList.toggle("dark");
    localStorage.setItem("theme", isDark ? "dark" : "light");
    syncThemeUI();
  });
  syncThemeUI();

  // ---- Mode Switcher (Single URL vs Batch & Sitemap) ----
  const modeSingleTab = document.getElementById("mode-single-tab");
  const modeBatchTab = document.getElementById("mode-batch-tab");
  const singleModePanel = document.getElementById("single-mode-panel");
  const batchModePanel = document.getElementById("batch-mode-panel");

  function setAppMode(mode) {
    const isSingle = mode === "single";
    singleModePanel.classList.toggle("hidden", !isSingle);
    batchModePanel.classList.toggle("hidden", isSingle);

    modeSingleTab.setAttribute("aria-selected", String(isSingle));
    modeBatchTab.setAttribute("aria-selected", String(!isSingle));

    const activeClasses = ["bg-white", "dark:bg-slate-800", "text-slate-900", "dark:text-white", "shadow-sm"];
    const inactiveClasses = ["text-slate-600", "dark:text-slate-300"];

    if (isSingle) {
      modeSingleTab.classList.add(...activeClasses);
      modeSingleTab.classList.remove(...inactiveClasses);
      modeBatchTab.classList.remove(...activeClasses);
      modeBatchTab.classList.add(...inactiveClasses);
    } else {
      modeBatchTab.classList.add(...activeClasses);
      modeBatchTab.classList.remove(...inactiveClasses);
      modeSingleTab.classList.remove(...activeClasses);
      modeSingleTab.classList.add(...inactiveClasses);
    }
  }

  modeSingleTab.addEventListener("click", () => setAppMode("single"));
  modeBatchTab.addEventListener("click", () => setAppMode("batch"));

  // ---- Shared Helpers ----
  const fmtInt = (n) => Number(n || 0).toLocaleString("en-US");

  const fmtUsd = (amount) => {
    if (amount === 0) return "$0.0000";
    if (amount < 0.0001) return `< $0.0001`;
    if (amount < 0.01) return `$${amount.toFixed(5)}`;
    return `$${amount.toFixed(4)}`;
  };

  function renderCostCards(container, costs) {
    container.innerHTML = "";
    (costs || []).forEach((item) => {
      const card = document.createElement("div");
      card.className =
        "rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 px-4 py-3 flex items-center justify-between gap-3";
      card.innerHTML = `
        <div class="min-w-0">
          <p data-role="model" class="text-sm font-semibold text-slate-900 dark:text-white truncate"></p>
          <p data-role="rate" class="text-xs text-slate-500 dark:text-slate-400"></p>
        </div>
        <div class="text-right shrink-0">
          <p data-role="cost" class="text-sm font-bold text-indigo-700 dark:text-indigo-400 tabular-nums"></p>
          <p data-role="raw" class="text-[11px] text-slate-400 dark:text-slate-500 tabular-nums line-through"></p>
        </div>
      `;
      card.querySelector('[data-role="model"]').textContent = item.model;
      card.querySelector('[data-role="rate"]').textContent = `$${item.price_per_1m.toFixed(2)} / 1M input tokens`;
      card.querySelector('[data-role="cost"]').textContent = fmtUsd(item.estimated_cost_usd);
      card.querySelector('[data-role="raw"]').textContent = `Raw: ${fmtUsd(item.raw_html_cost_usd)}`;
      container.appendChild(card);
    });
  }

  function triggerBlobDownload(blob, filename) {
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(objectUrl);
  }

  // ==================== SINGLE URL MODE ====================
  const form = document.getElementById("convert-form");
  const urlInput = document.getElementById("url-input");
  const convertBtn = document.getElementById("convert-btn");
  const btnSpinner = document.getElementById("btn-spinner");
  const btnLabel = document.getElementById("btn-label");

  const loadingStatus = document.getElementById("loading-status");
  const loadingText = document.getElementById("loading-text");

  const errorBanner = document.getElementById("error-banner");
  const errorMessage = document.getElementById("error-message");
  const dismissErrorBtn = document.getElementById("dismiss-error");

  const resultsSection = document.getElementById("results-section");
  const pageTitleEl = document.getElementById("page-title");
  const sourceLinkEl = document.getElementById("source-link");
  const tokenizerLabelEl = document.getElementById("tokenizer-label");

  const statMdTokens = document.getElementById("stat-md-tokens");
  const statRawTokens = document.getElementById("stat-raw-tokens");
  const statTokensSaved = document.getElementById("stat-tokens-saved");
  const statSavingsPct = document.getElementById("stat-savings-pct");
  const statWords = document.getElementById("stat-words");
  const statChars = document.getElementById("stat-chars");
  const statRawChars = document.getElementById("stat-raw-chars");
  const costCardsEl = document.getElementById("cost-cards");

  const tabRaw = document.getElementById("tab-raw");
  const tabPreview = document.getElementById("tab-preview");
  const rawView = document.getElementById("raw-view");
  const previewView = document.getElementById("preview-view");
  const rawMarkdownEl = document.getElementById("raw-markdown");
  const renderedMarkdownEl = document.getElementById("rendered-markdown");

  const copyBtn = document.getElementById("copy-btn");
  const copyLabel = document.getElementById("copy-label");
  const downloadBtn = document.getElementById("download-btn");

  const LOADING_MESSAGES = [
    "Fetching page & cleaning Markdown...",
    "Stripping navigation, ads & boilerplate...",
    "Counting tokens & estimating LLM costs...",
  ];

  let currentMarkdown = "";
  let currentTitle = "converted-page";
  let copyTimeout = null;
  let loadingInterval = null;

  function setLoading(isLoading) {
    convertBtn.disabled = isLoading;
    btnSpinner.classList.toggle("hidden", !isLoading);
    btnLabel.textContent = isLoading ? "Converting..." : "Convert";
    loadingStatus.classList.toggle("hidden", !isLoading);

    if (loadingInterval) {
      clearInterval(loadingInterval);
      loadingInterval = null;
    }

    if (isLoading) {
      let step = 0;
      loadingText.textContent = LOADING_MESSAGES[0];
      loadingInterval = setInterval(() => {
        step = (step + 1) % LOADING_MESSAGES.length;
        loadingText.textContent = LOADING_MESSAGES[step];
      }, 1500);
    }
  }

  function showError(msg) {
    errorMessage.textContent = msg;
    errorBanner.classList.remove("hidden");
  }

  function hideError() {
    errorBanner.classList.add("hidden");
    errorMessage.textContent = "";
  }

  function setViewMode(mode) {
    const isRaw = mode === "raw";
    rawView.classList.toggle("hidden", !isRaw);
    previewView.classList.toggle("hidden", isRaw);

    tabRaw.setAttribute("aria-selected", String(isRaw));
    tabPreview.setAttribute("aria-selected", String(!isRaw));

    const activeClasses = ["bg-white", "dark:bg-slate-950", "text-slate-900", "dark:text-white", "shadow-sm"];
    const inactiveClasses = ["text-slate-600", "dark:text-slate-300"];

    if (isRaw) {
      tabRaw.classList.add(...activeClasses);
      tabRaw.classList.remove(...inactiveClasses);
      tabPreview.classList.remove(...activeClasses);
      tabPreview.classList.add(...inactiveClasses);
    } else {
      tabPreview.classList.add(...activeClasses);
      tabPreview.classList.remove(...inactiveClasses);
      tabRaw.classList.remove(...activeClasses);
      tabRaw.classList.add(...inactiveClasses);
    }
  }

  function renderResults(data) {
    currentMarkdown = data.markdown || "";
    currentTitle = data.title || "converted-page";

    pageTitleEl.textContent = currentTitle;
    sourceLinkEl.textContent = data.final_url || data.url;
    sourceLinkEl.href = data.final_url || data.url;
    tokenizerLabelEl.textContent = data.stats.tokenizer || "";

    statMdTokens.textContent = fmtInt(data.stats.markdown_tokens);
    statRawTokens.textContent = `Raw HTML: ${fmtInt(data.stats.raw_html_tokens)}`;
    statTokensSaved.textContent = fmtInt(data.stats.tokens_saved);
    statSavingsPct.textContent = `${data.stats.savings_percent}% smaller than raw HTML`;
    statWords.textContent = fmtInt(data.stats.word_count);
    statChars.textContent = fmtInt(data.stats.char_count);
    statRawChars.textContent = `Raw HTML: ${fmtInt(data.stats.raw_char_count)}`;

    renderCostCards(costCardsEl, data.costs);
    rawMarkdownEl.textContent = currentMarkdown;

    if (window.marked && window.DOMPurify) {
      window.marked.setOptions({ gfm: true, breaks: false });
      const unsafeHtml = window.marked.parse(currentMarkdown);
      renderedMarkdownEl.innerHTML = window.DOMPurify.sanitize(unsafeHtml);
    } else {
      renderedMarkdownEl.textContent = currentMarkdown;
    }

    resultsSection.classList.remove("hidden");
  }

  async function convertUrl(url) {
    hideError();
    setLoading(true);
    try {
      const resp = await fetch("/api/convert", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });

      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        showError(data.error || `Request failed with status ${resp.status}.`);
        return;
      }

      renderResults(data);
    } catch {
      showError("Could not reach the local backend server. Make sure the server is still running.");
    } finally {
      setLoading(false);
    }
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    convertUrl(urlInput.value);
  });

  dismissErrorBtn.addEventListener("click", hideError);

  document.querySelectorAll(".sample-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const sampleUrl = btn.getAttribute("data-sample-url");
      urlInput.value = sampleUrl;
      convertUrl(sampleUrl);
    });
  });

  tabRaw.addEventListener("click", () => setViewMode("raw"));
  tabPreview.addEventListener("click", () => setViewMode("preview"));

  copyBtn.addEventListener("click", async () => {
    if (!currentMarkdown) return;
    try {
      await navigator.clipboard.writeText(currentMarkdown);
      copyLabel.textContent = "Copied!";
      if (copyTimeout) clearTimeout(copyTimeout);
      copyTimeout = setTimeout(() => {
        copyLabel.textContent = "Copy Markdown";
      }, 1800);
    } catch {
      showError("Clipboard access was denied by your browser. You can select and copy from the Raw Markdown tab.");
    }
  });

  downloadBtn.addEventListener("click", () => {
    if (!currentMarkdown) return;
    const slug =
      currentTitle
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 60) || "webpage";
    triggerBlobDownload(new Blob([currentMarkdown], { type: "text/markdown;charset=utf-8" }), `${slug}.md`);
  });

  // ==================== BATCH & SITEMAP MODE ====================
  const MAX_BATCH_URLS = 50;
  const SAMPLE_BATCH_URLS = [
    "https://en.wikipedia.org/wiki/Markdown",
    "https://www.anthropic.com/engineering/building-effective-agents",
    "https://docs.python.org/3/tutorial/datastructures.html",
  ];

  const sitemapUrlInput = document.getElementById("sitemap-url-input");
  const extractSitemapBtn = document.getElementById("extract-sitemap-btn");
  const sitemapSpinner = document.getElementById("sitemap-spinner");
  const extractSitemapLabel = document.getElementById("extract-sitemap-label");
  const sitemapDropzone = document.getElementById("sitemap-dropzone");
  const sitemapFileInput = document.getElementById("sitemap-file-input");
  const sitemapNoteBanner = document.getElementById("sitemap-note-banner");

  const batchUrlsInput = document.getElementById("batch-urls-input");
  const batchUrlCounter = document.getElementById("batch-url-counter");
  const clearBatchBtn = document.getElementById("clear-batch-btn");
  const sampleBatchBtn = document.getElementById("sample-batch-btn");
  const convertBatchBtn = document.getElementById("convert-batch-btn");
  const batchBtnSpinner = document.getElementById("batch-btn-spinner");
  const batchBtnLabel = document.getElementById("batch-btn-label");

  const batchLoadingStatus = document.getElementById("batch-loading-status");
  const batchLoadingText = document.getElementById("batch-loading-text");
  const batchErrorBanner = document.getElementById("batch-error-banner");
  const batchErrorMessage = document.getElementById("batch-error-message");
  const dismissBatchErrorBtn = document.getElementById("dismiss-batch-error");

  const batchResultsSection = document.getElementById("batch-results-section");
  const batchStatSucceeded = document.getElementById("batch-stat-succeeded");
  const batchStatFailed = document.getElementById("batch-stat-failed");
  const batchStatTokens = document.getElementById("batch-stat-tokens");
  const batchStatRawTokens = document.getElementById("batch-stat-raw-tokens");
  const batchStatSaved = document.getElementById("batch-stat-saved");
  const batchStatSavingsPct = document.getElementById("batch-stat-savings-pct");
  const batchStatWords = document.getElementById("batch-stat-words");
  const batchStatChars = document.getElementById("batch-stat-chars");
  const batchCostCards = document.getElementById("batch-cost-cards");

  const copyCombinedBtn = document.getElementById("copy-combined-btn");
  const copyCombinedLabel = document.getElementById("copy-combined-label");
  const downloadCombinedBtn = document.getElementById("download-combined-btn");
  const downloadZipBtn = document.getElementById("download-zip-btn");
  const batchResultsCount = document.getElementById("batch-results-count");
  const batchResultsList = document.getElementById("batch-results-list");

  let currentBatchResults = [];
  let batchCopyTimeout = null;

  function parseTextareaUrls() {
    return batchUrlsInput.value
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  }

  function updateBatchCounter() {
    const count = parseTextareaUrls().length;
    batchUrlCounter.textContent = `${count} / ${MAX_BATCH_URLS} URLs`;
    const overLimit = count > MAX_BATCH_URLS;
    batchUrlCounter.classList.toggle("bg-rose-100", overLimit);
    batchUrlCounter.classList.toggle("text-rose-700", overLimit);
    batchUrlCounter.classList.toggle("dark:bg-rose-950/70", overLimit);
    batchUrlCounter.classList.toggle("dark:text-rose-300", overLimit);
    batchUrlCounter.classList.toggle("bg-slate-100", !overLimit);
    batchUrlCounter.classList.toggle("text-slate-700", !overLimit);
    batchUrlCounter.classList.toggle("dark:bg-slate-800", !overLimit);
    batchUrlCounter.classList.toggle("dark:text-slate-200", !overLimit);
  }

  function showBatchError(msg) {
    batchErrorMessage.textContent = msg;
    batchErrorBanner.classList.remove("hidden");
  }

  function hideBatchError() {
    batchErrorBanner.classList.add("hidden");
    batchErrorMessage.textContent = "";
  }

  function setSitemapLoading(isLoading) {
    extractSitemapBtn.disabled = isLoading;
    sitemapSpinner.classList.toggle("hidden", !isLoading);
    extractSitemapLabel.textContent = isLoading ? "Extracting..." : "Extract URLs";
  }

  function setBatchLoading(isLoading, count = 0) {
    convertBatchBtn.disabled = isLoading;
    batchBtnSpinner.classList.toggle("hidden", !isLoading);
    batchBtnLabel.textContent = isLoading ? "Converting Batch..." : "Convert Batch";
    batchLoadingStatus.classList.toggle("hidden", !isLoading);
    if (isLoading) {
      batchLoadingText.textContent = `Converting ${count} URL${count === 1 ? "" : "s"}... this may take a few seconds`;
    }
  }

  async function extractSitemap({ url = null, file = null }) {
    hideBatchError();
    sitemapNoteBanner.classList.add("hidden");
    sitemapNoteBanner.textContent = "";
    setSitemapLoading(true);

    try {
      let resp;
      if (file) {
        const formData = new FormData();
        formData.append("file", file);
        resp = await fetch("/api/sitemap/parse", { method: "POST", body: formData });
      } else {
        const trimmed = (url || "").trim();
        if (!trimmed) {
          showBatchError("Please enter a sitemap.xml URL or upload a local .xml file.");
          return;
        }
        resp = await fetch("/api/sitemap/parse", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url: trimmed }),
        });
      }

      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        showBatchError(data.error || `Failed to parse sitemap (HTTP ${resp.status}).`);
        return;
      }

      batchUrlsInput.value = (data.urls || []).join("\n");
      updateBatchCounter();

      if (data.note) {
        sitemapNoteBanner.textContent = data.note;
        sitemapNoteBanner.classList.remove("hidden");
      } else {
        sitemapNoteBanner.textContent = `Extracted ${data.returned_count} webpage URL${data.returned_count === 1 ? "" : "s"} from sitemap.`;
        sitemapNoteBanner.classList.remove("hidden");
      }
    } catch {
      showBatchError("Could not reach the backend server while parsing the sitemap.");
    } finally {
      setSitemapLoading(false);
    }
  }

  function renderBatchResults(data) {
    currentBatchResults = data.results || [];
    const summary = data.summary || {};

    batchStatSucceeded.textContent = fmtInt(summary.total_succeeded);
    batchStatFailed.textContent = `${fmtInt(summary.total_failed)} failed out of ${fmtInt(summary.total_urls)}`;
    batchStatTokens.textContent = fmtInt(summary.total_markdown_tokens);
    batchStatRawTokens.textContent = `Raw HTML: ${fmtInt(summary.total_raw_html_tokens)}`;
    batchStatSaved.textContent = fmtInt(summary.total_tokens_saved);
    batchStatSavingsPct.textContent = `${summary.savings_percent || 0}% smaller than raw HTML`;
    batchStatWords.textContent = fmtInt(summary.total_word_count);
    batchStatChars.textContent = `${fmtInt(summary.total_char_count)} chars`;

    renderCostCards(batchCostCards, summary.estimated_costs || []);

    const hasSucceeded = (summary.total_succeeded || 0) > 0;
    copyCombinedBtn.disabled = !hasSucceeded;
    downloadCombinedBtn.disabled = !hasSucceeded;
    downloadZipBtn.disabled = !hasSucceeded;

    batchResultsCount.textContent = `${currentBatchResults.length} URL${currentBatchResults.length === 1 ? "" : "s"}`;
    batchResultsList.innerHTML = "";

    currentBatchResults.forEach((item, index) => {
      const isOk = item.status === "success";
      const row = document.createElement("div");
      row.className = "p-4 sm:px-6 transition-colors";

      const topBar = document.createElement("div");
      topBar.className = "flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3";

      const info = document.createElement("div");
      info.className = "min-w-0 flex-1";

      const titleLine = document.createElement("div");
      titleLine.className = "flex flex-wrap items-center gap-2";

      const badge = document.createElement("span");
      badge.className = isOk
        ? "inline-flex items-center rounded-full bg-emerald-50 dark:bg-emerald-950/60 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 ring-1 ring-inset ring-emerald-600/20"
        : "inline-flex items-center rounded-full bg-rose-50 dark:bg-rose-950/60 px-2.5 py-0.5 text-xs font-semibold text-rose-700 dark:text-rose-300 ring-1 ring-inset ring-rose-600/20";
      badge.textContent = isOk ? "Success" : "Failed";

      const titleEl = document.createElement("span");
      titleEl.className = "text-sm font-semibold text-slate-900 dark:text-white truncate";
      titleEl.textContent = isOk ? (item.title || item.url) : item.url;

      titleLine.appendChild(badge);
      titleLine.appendChild(titleEl);

      const subLine = document.createElement("p");
      subLine.className = isOk
        ? "mt-1 text-xs text-slate-500 dark:text-slate-400 break-all"
        : "mt-1 text-xs text-rose-600 dark:text-rose-400 break-words";
      subLine.textContent = isOk ? (item.final_url || item.url) : (item.error || "Conversion failed");

      info.appendChild(titleLine);
      info.appendChild(subLine);

      const rightControls = document.createElement("div");
      rightControls.className = "flex items-center gap-3 shrink-0 self-start sm:self-center";

      if (isOk) {
        const metrics = document.createElement("div");
        metrics.className = "text-left sm:text-right";
        metrics.innerHTML = `
          <p class="text-xs font-semibold text-slate-900 dark:text-white tabular-nums">${fmtInt(item.markdown_tokens)} tokens</p>
          <p class="text-[11px] text-emerald-600 dark:text-emerald-400 tabular-nums">-${fmtInt(item.tokens_saved)} (${item.savings_percent}%)</p>
        `;
        rightControls.appendChild(metrics);

        const toggleBtn = document.createElement("button");
        toggleBtn.type = "button";
        toggleBtn.className =
          "rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition";
        toggleBtn.textContent = "Preview";
        toggleBtn.setAttribute("aria-expanded", "false");
        toggleBtn.setAttribute("data-preview-index", String(index));

        const previewBox = document.createElement("div");
        previewBox.className = "hidden mt-3";
        const pre = document.createElement("pre");
        pre.className =
          "max-h-72 overflow-auto rounded-xl bg-slate-900 dark:bg-slate-950 text-slate-100 p-4 text-xs font-mono leading-relaxed whitespace-pre-wrap break-words border border-slate-800";
        const code = document.createElement("code");
        code.textContent = item.markdown || "";
        pre.appendChild(code);
        previewBox.appendChild(pre);

        toggleBtn.addEventListener("click", () => {
          const isHidden = previewBox.classList.toggle("hidden");
          toggleBtn.textContent = isHidden ? "Preview" : "Hide Preview";
          toggleBtn.setAttribute("aria-expanded", String(!isHidden));
        });

        rightControls.appendChild(toggleBtn);
        topBar.appendChild(info);
        topBar.appendChild(rightControls);
        row.appendChild(topBar);
        row.appendChild(previewBox);
      } else {
        topBar.appendChild(info);
        row.appendChild(topBar);
      }

      batchResultsList.appendChild(row);
    });

    batchResultsSection.classList.remove("hidden");
  }

  async function runBatchConversion() {
    hideBatchError();
    const urls = parseTextareaUrls();
    if (!urls.length) {
      showBatchError("Please enter at least one URL (or load URLs from a sitemap) before converting.");
      return;
    }
    if (urls.length > MAX_BATCH_URLS) {
      showBatchError(`You entered ${urls.length} URLs. Please keep the batch to ${MAX_BATCH_URLS} URLs or fewer.`);
      return;
    }

    setBatchLoading(true, urls.length);
    try {
      const resp = await fetch("/api/batch/convert", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ urls }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        showBatchError(data.error || `Batch conversion failed (HTTP ${resp.status}).`);
        return;
      }
      renderBatchResults(data);
    } catch {
      showBatchError("Could not reach the local backend server during batch conversion.");
    } finally {
      setBatchLoading(false);
    }
  }

  batchUrlsInput.addEventListener("input", updateBatchCounter);
  clearBatchBtn.addEventListener("click", () => {
    batchUrlsInput.value = "";
    sitemapNoteBanner.classList.add("hidden");
    updateBatchCounter();
  });
  dismissBatchErrorBtn.addEventListener("click", hideBatchError);

  extractSitemapBtn.addEventListener("click", () => {
    extractSitemap({ url: sitemapUrlInput.value });
  });

  sitemapUrlInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      extractSitemap({ url: sitemapUrlInput.value });
    }
  });

  sitemapDropzone.addEventListener("click", () => sitemapFileInput.click());
  sitemapDropzone.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      sitemapFileInput.click();
    }
  });

  sitemapFileInput.addEventListener("change", () => {
    const file = sitemapFileInput.files && sitemapFileInput.files[0];
    if (file) {
      extractSitemap({ file });
      sitemapFileInput.value = "";
    }
  });

  sitemapDropzone.addEventListener("dragover", (event) => {
    event.preventDefault();
    sitemapDropzone.classList.add("border-indigo-500", "bg-indigo-50/60", "dark:bg-indigo-950/40");
  });
  sitemapDropzone.addEventListener("dragleave", () => {
    sitemapDropzone.classList.remove("border-indigo-500", "bg-indigo-50/60", "dark:bg-indigo-950/40");
  });
  sitemapDropzone.addEventListener("drop", (event) => {
    event.preventDefault();
    sitemapDropzone.classList.remove("border-indigo-500", "bg-indigo-50/60", "dark:bg-indigo-950/40");
    const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
    if (file) {
      extractSitemap({ file });
    }
  });

  sampleBatchBtn.addEventListener("click", () => {
    sitemapNoteBanner.classList.add("hidden");
    sitemapNoteBanner.textContent = "";
    batchUrlsInput.value = SAMPLE_BATCH_URLS.join("\n");
    updateBatchCounter();
    runBatchConversion();
  });

  convertBatchBtn.addEventListener("click", runBatchConversion);

  async function fetchBatchExport(endpoint) {
    const resp = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ results: currentBatchResults }),
    });
    if (!resp.ok) {
      const data = await resp.json().catch(() => ({}));
      throw new Error(data.error || `Export failed (HTTP ${resp.status}).`);
    }
    return resp;
  }

  copyCombinedBtn.addEventListener("click", async () => {
    if (!currentBatchResults.length) return;
    hideBatchError();
    try {
      const resp = await fetchBatchExport("/api/batch/export/markdown");
      const combinedText = await resp.text();
      await navigator.clipboard.writeText(combinedText);
      copyCombinedLabel.textContent = "Copied!";
      if (batchCopyTimeout) clearTimeout(batchCopyTimeout);
      batchCopyTimeout = setTimeout(() => {
        copyCombinedLabel.textContent = "Copy Combined Markdown";
      }, 1800);
    } catch (err) {
      showBatchError(err.message || "Could not copy combined Markdown to clipboard.");
    }
  });

  downloadCombinedBtn.addEventListener("click", async () => {
    if (!currentBatchResults.length) return;
    hideBatchError();
    try {
      const resp = await fetchBatchExport("/api/batch/export/markdown");
      const blob = await resp.blob();
      triggerBlobDownload(blob, "batch-markdown.md");
    } catch (err) {
      showBatchError(err.message || "Could not download combined .md file.");
    }
  });

  downloadZipBtn.addEventListener("click", async () => {
    if (!currentBatchResults.length) return;
    hideBatchError();
    try {
      const resp = await fetchBatchExport("/api/batch/export/zip");
      const blob = await resp.blob();
      triggerBlobDownload(blob, "batch-markdown.zip");
    } catch (err) {
      showBatchError(err.message || "Could not download .zip archive.");
    }
  });

  updateBatchCounter();
})();
