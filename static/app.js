(() => {
  // Google Apps Script Web App URL for collecting bulk-export unlock emails.
  const EMAIL_WEBHOOK_URL = "https://script.google.com/macros/s/AKfycbyzfle88-mM96kKpmfvPRagrzvPGHltYf2Qh1nT_CiimTLxkXn5KWrBm4t0tqYXaZGiaQ/exec";
  const EMAIL_UNLOCK_STORAGE = "url2md_email_unlocked";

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

  const CONTEXT_WINDOWS = [
    {
      id: "128k",
      label: "128K Window",
      sublabel: "GPT-4o / Mini / Local Models",
      limit: 128000,
    },
    {
      id: "200k",
      label: "200K Window",
      sublabel: "Claude Standard / Long-Context Threshold",
      limit: 200000,
    },
    {
      id: "1m",
      label: "1M Window",
      sublabel: "Gemini / Flagship Long-Context",
      limit: 1000000,
    },
  ];

  function getContextFitStyle(pct) {
    if (pct > 85) {
      return {
        barClasses: ["bg-rose-500", "dark:bg-rose-400"],
        textClasses: ["text-rose-700", "dark:text-rose-300"],
      };
    }
    if (pct >= 50) {
      return {
        barClasses: ["bg-amber-500", "dark:bg-amber-400"],
        textClasses: ["text-amber-700", "dark:text-amber-300"],
      };
    }
    return {
      barClasses: ["bg-emerald-500", "dark:bg-emerald-400"],
      textClasses: ["text-emerald-700", "dark:text-emerald-300"],
    };
  }

  function renderContextWindowMeter(container, hintEl, tokenCount) {
    if (!container) return;
    const tokens = Math.max(0, Number(tokenCount) || 0);

    if (!container.dataset.initialized) {
      container.innerHTML = "";
      CONTEXT_WINDOWS.forEach((tier) => {
        const card = document.createElement("div");
        card.dataset.tierId = tier.id;
        card.className =
          "rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 px-3.5 py-2.5";
        card.innerHTML = `
          <div class="flex items-center justify-between gap-2 mb-1.5">
            <span class="text-xs font-semibold text-slate-800 dark:text-slate-100">${tier.label}</span>
            <div class="flex items-center gap-1.5">
              <span data-role="exceeds" class="hidden rounded-full bg-rose-100 dark:bg-rose-950/80 border border-rose-200 dark:border-rose-800 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 dark:text-rose-300 leading-none">
                Exceeds limit
              </span>
              <span data-role="pct" class="text-xs font-bold tabular-nums">0%</span>
            </div>
          </div>
          <div class="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div data-role="bar" class="h-full rounded-full transition-all duration-300 ease-out" style="width: 0%;"></div>
          </div>
          <p class="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400 truncate" title="${tier.sublabel} (${fmtInt(tier.limit)} tokens)">
            ${fmtInt(tier.limit)} tokens &bull; ${tier.sublabel}
          </p>
        `;
        container.appendChild(card);
      });
      container.dataset.initialized = "1";
    }

    const allBarClasses = [
      "bg-emerald-500", "dark:bg-emerald-400",
      "bg-amber-500", "dark:bg-amber-400",
      "bg-rose-500", "dark:bg-rose-400",
    ];
    const allTextClasses = [
      "text-emerald-700", "dark:text-emerald-300",
      "text-amber-700", "dark:text-amber-300",
      "text-rose-700", "dark:text-rose-300",
    ];

    let maxPct = 0;
    CONTEXT_WINDOWS.forEach((tier) => {
      const card = container.querySelector(`[data-tier-id="${tier.id}"]`);
      if (!card) return;
      const pct = tokens > 0 ? (tokens / tier.limit) * 100 : 0;
      if (pct > maxPct) maxPct = pct;

      const exceeds = tokens > tier.limit;
      const barWidth = tokens === 0 ? 0 : Math.min(100, Math.max(pct, 1.5));
      const pctLabel = tokens === 0 ? "0%" : pct < 0.1 ? "<0.1%" : `${pct.toFixed(1)}%`;
      const style = getContextFitStyle(pct);

      const barEl = card.querySelector('[data-role="bar"]');
      const pctEl = card.querySelector('[data-role="pct"]');
      const exceedsEl = card.querySelector('[data-role="exceeds"]');

      barEl.classList.remove(...allBarClasses);
      barEl.classList.add(...style.barClasses);
      barEl.style.width = `${barWidth.toFixed(2)}%`;

      pctEl.classList.remove(...allTextClasses);
      pctEl.classList.add(...style.textClasses);
      pctEl.textContent = pctLabel;

      exceedsEl.classList.toggle("hidden", !exceeds);
    });

    if (hintEl) {
      hintEl.classList.remove(...allTextClasses, "text-slate-500", "dark:text-slate-400");
      if (tokens === 0) {
        hintEl.textContent = "";
      } else if (maxPct > 85) {
        hintEl.textContent = "Tight or exceeds 128K+ — consider chunking / RAG export";
        hintEl.classList.add("text-rose-700", "dark:text-rose-300");
      } else if (maxPct >= 50) {
        hintEl.textContent = "Getting tight on smaller windows";
        hintEl.classList.add("text-amber-700", "dark:text-amber-300");
      } else {
        hintEl.textContent = "Fits comfortably across all context windows";
        hintEl.classList.add("text-emerald-700", "dark:text-emerald-300");
      }
    }
  }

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

  function stripMarkdownSegment(text, stripImages, stripLinks) {
    let out = text;

    // 1. Always process "Strip all images" BEFORE "Strip all links" using linear-time negated classes
    if (stripImages) {
      // Linked images: [![alt](img-url)](link-url) -> ""
      out = out.replace(/\[!\[[^\]]*\]\([^)\n]*\)\]\([^)\n]*\)/g, "");
      // Standard images: ![alt](img-url) -> ""
      out = out.replace(/!\[[^\]]*\]\([^)\n]*\)/g, "");
      // Reference-style images: ![alt][ref] -> ""
      out = out.replace(/!\[[^\]]*\]\[[^\]]*\]/g, "");
    }

    // 2. Process "Strip all links" after images
    if (stripLinks) {
      // If images were kept, unwrap linked images [![alt](img-url)](link-url) -> ![alt](img-url)
      if (!stripImages) {
        out = out.replace(/\[(!\[[^\]]*\]\([^)\n]*\))\]\([^)\n]*\)/g, "$1");
      }
      // Standard Markdown links: [visible text](url) -> visible text
      out = out.replace(/(?<!!)\[([^\]]+)\]\([^)\n]*\)/g, "$1");
      // Empty-text links: [](url) -> ""
      out = out.replace(/(?<!!)\[\]\([^)\n]*\)/g, "");
      // Reference-style links: [visible text][ref] -> visible text
      out = out.replace(/(?<!!)\[([^\]]+)\]\[[^\]]*\]/g, "$1");
      // Leftover reference-style link definitions: [ref]: https://...
      out = out.replace(/^\[[^\]]+\]:[ \t]*https?:\/\/[^\n]*$/gim, "");
      // Angle-bracket autolinks: <https://...> -> ""
      out = out.replace(/<https?:\/\/[^>\n\s]+>/gi, "");
    }

    return out;
  }

  function stripMarkdown(markdown, { stripImages = false, stripLinks = false } = {}) {
    const raw = markdown || "";
    if (!stripImages && !stripLinks) {
      return raw;
    }

    // Split around fenced code blocks in a single linear pass (avoids lazy regex backtracking)
    const lines = raw.split("\n");
    const chunks = [];
    let buffer = [];
    let fenceChar = "";

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const trimmed = line.trimStart();
      const startsBacktick = trimmed.startsWith("```");
      const startsTilde = trimmed.startsWith("~~~");

      if (!fenceChar && (startsBacktick || startsTilde)) {
        if (buffer.length) {
          chunks.push({ isCode: false, text: buffer.join("\n") });
          buffer = [];
        }
        fenceChar = startsBacktick ? "```" : "~~~";
        buffer.push(line);
      } else if (fenceChar && trimmed.startsWith(fenceChar)) {
        buffer.push(line);
        chunks.push({ isCode: true, text: buffer.join("\n") });
        buffer = [];
        fenceChar = "";
      } else {
        buffer.push(line);
      }
    }
    if (buffer.length) {
      chunks.push({ isCode: Boolean(fenceChar), text: buffer.join("\n") });
    }

    const cleaned = chunks
      .map((chunk) => (chunk.isCode ? chunk.text : stripMarkdownSegment(chunk.text, stripImages, stripLinks)))
      .join("\n");

    return cleaned
      .replace(/[ \t]+$/gm, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function getTodayIsoDate() {
    const d = new Date();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
  }

  function escapeYamlString(value) {
    return String(value || "")
      .replace(/[\r\n]+/g, " ")
      .trim()
      .replace(/\\/g, "\\\\")
      .replace(/"/g, '\\"');
  }

  function buildPageFrontmatter({ title, sourceUrl, tokens }) {
    return [
      "---",
      `title: "${escapeYamlString(title)}"`,
      `source_url: "${escapeYamlString(sourceUrl)}"`,
      `scraped_date: "${getTodayIsoDate()}"`,
      `tokens: ${Number(tokens || 0)}`,
      "---",
    ].join("\n");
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
  const shareSingleSavingsBtn = document.getElementById("share-single-savings-btn");
  const singleContextHint = document.getElementById("single-context-hint");
  const singleContextMeter = document.getElementById("single-context-meter");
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
  const downloadLabel = document.getElementById("download-label");
  const singleExportFormat = document.getElementById("single-export-format");
  const htmlDropzone = document.getElementById("html-dropzone");
  const htmlFileInput = document.getElementById("html-file-input");
  const singleStripImages = document.getElementById("single-strip-images");
  const singleStripLinks = document.getElementById("single-strip-links");
  const singleIncludeFrontmatter = document.getElementById("single-include-frontmatter");
  const singleRagBtn = document.getElementById("single-rag-btn");
  const bookmarkletBtn = document.getElementById("bookmarklet-btn");

  const bookmarkletModal = document.getElementById("bookmarklet-modal");
  const closeBookmarkletModalBtn = document.getElementById("close-bookmarklet-modal");
  const bookmarkletDragLink = document.getElementById("bookmarklet-drag-link");
  const bookmarkletPatternEl = document.getElementById("bookmarklet-pattern");
  const copyPatternBtn = document.getElementById("copy-pattern-btn");
  const copyPatternLabel = document.getElementById("copy-pattern-label");

  const LOADING_MESSAGES = [
    "Fetching page & cleaning Markdown...",
    "Stripping navigation, ads & boilerplate...",
    "Counting tokens & estimating LLM costs...",
  ];

  let originalSingleMarkdown = "";
  let originalSingleUrl = "";
  let originalSingleStats = null;
  let originalSingleCosts = [];
  let singleCountSeq = 0;
  let currentMarkdown = "";
  let currentTitle = "converted-page";
  let currentRawTitle = "";
  let currentSingleSavingsPct = 0;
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

  function renderSingleStatsAndCosts(stats, costs) {
    currentSingleSavingsPct = stats?.savings_percent ?? 0;
    tokenizerLabelEl.textContent = stats.tokenizer || "";
    statMdTokens.textContent = fmtInt(stats.markdown_tokens);
    statRawTokens.textContent = `Raw HTML: ${fmtInt(stats.raw_html_tokens)}`;
    statTokensSaved.textContent = fmtInt(stats.tokens_saved);
    statSavingsPct.textContent = `${stats.savings_percent}% smaller than raw HTML`;
    statWords.textContent = fmtInt(stats.word_count);
    statChars.textContent = fmtInt(stats.char_count);
    statRawChars.textContent = `Raw HTML: ${fmtInt(stats.raw_char_count)}`;
    renderContextWindowMeter(singleContextMeter, singleContextHint, stats.markdown_tokens);
    renderCostCards(costCardsEl, costs);
  }

  function renderSingleMarkdownContent(markdown) {
    currentMarkdown = markdown;
    rawMarkdownEl.textContent = currentMarkdown;

    if (window.marked && window.DOMPurify) {
      window.marked.setOptions({ gfm: true, breaks: false });
      const unsafeHtml = window.marked.parse(currentMarkdown);
      renderedMarkdownEl.innerHTML = window.DOMPurify.sanitize(unsafeHtml);
    } else {
      renderedMarkdownEl.textContent = currentMarkdown;
    }
  }

  async function applySingleCleaning() {
    if (!originalSingleMarkdown && !originalSingleStats) return;

    const stripImages = Boolean(singleStripImages.checked);
    const stripLinks = Boolean(singleStripLinks.checked);
    const includeFrontmatter = Boolean(singleIncludeFrontmatter.checked);
    const bodyMd = stripMarkdown(originalSingleMarkdown, { stripImages, stripLinks });

    const seq = ++singleCountSeq;
    if (!stripImages && !stripLinks && !includeFrontmatter && originalSingleStats) {
      renderSingleMarkdownContent(bodyMd);
      renderSingleStatsAndCosts(originalSingleStats, originalSingleCosts);
      return;
    }

    try {
      let bodyTokens = originalSingleStats ? originalSingleStats.markdown_tokens : 0;
      if (stripImages || stripLinks) {
        const bodyResp = await fetch("/api/count-tokens", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text: bodyMd,
            raw_html_tokens: originalSingleStats ? originalSingleStats.raw_html_tokens : 0,
            raw_char_count: originalSingleStats ? originalSingleStats.raw_char_count : 0,
          }),
        });
        if (!bodyResp.ok || seq !== singleCountSeq) return;
        const bodyData = await bodyResp.json();
        if (seq !== singleCountSeq) return;
        bodyTokens = bodyData.stats.markdown_tokens;

        if (!includeFrontmatter) {
          renderSingleMarkdownContent(bodyMd);
          renderSingleStatsAndCosts(bodyData.stats, bodyData.costs);
          return;
        }
      }

      const finalMd = includeFrontmatter
        ? `${buildPageFrontmatter({ title: currentTitle, sourceUrl: originalSingleUrl, tokens: bodyTokens })}\n\n${bodyMd}`
        : bodyMd;
      renderSingleMarkdownContent(finalMd);

      const fullResp = await fetch("/api/count-tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: finalMd,
          raw_html_tokens: originalSingleStats ? originalSingleStats.raw_html_tokens : 0,
          raw_char_count: originalSingleStats ? originalSingleStats.raw_char_count : 0,
        }),
      });
      if (!fullResp.ok || seq !== singleCountSeq) return;
      const fullData = await fullResp.json();
      if (seq !== singleCountSeq) return;
      renderSingleStatsAndCosts(fullData.stats, fullData.costs);
    } catch {
      renderSingleMarkdownContent(bodyMd);
    }
  }

  function renderResults(data) {
    originalSingleMarkdown = data.markdown || "";
    originalSingleUrl = data.final_url || data.url || "";
    originalSingleStats = data.stats || {};
    originalSingleCosts = data.costs || [];
    currentRawTitle = (data.title || "").trim();
    currentTitle = currentRawTitle || "converted-page";

    pageTitleEl.textContent = currentTitle;
    sourceLinkEl.textContent = originalSingleUrl;
    sourceLinkEl.href = originalSingleUrl;

    renderSingleStatsAndCosts(originalSingleStats, originalSingleCosts);
    resultsSection.classList.remove("hidden");
    applySingleCleaning();
  }

  const HISTORY_STORAGE_KEY = "url2md_history";
  const MAX_HISTORY_ITEMS = 10;
  const recentHistorySection = document.getElementById("recent-history-section");
  const toggleHistoryBtn = document.getElementById("toggle-history-btn");
  const historyChevron = document.getElementById("history-chevron");
  const recentHistoryHeading = document.getElementById("recent-history-heading");
  const clearHistoryBtn = document.getElementById("clear-history-btn");
  const recentHistoryBody = document.getElementById("recent-history-body");

  let isHistoryCollapsed = false;

  function loadHistory() {
    try {
      const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function persistHistory(items) {
    const working = items.slice(0, MAX_HISTORY_ITEMS);
    while (working.length > 0) {
      try {
        localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(working));
        return working;
      } catch {
        // QuotaExceededError (or storage restriction): drop oldest item and retry
        working.pop();
      }
    }
    return loadHistory();
  }

  function formatRelativeTime(timestamp) {
    const diffSec = Math.max(0, Math.floor((Date.now() - (Number(timestamp) || 0)) / 1000));
    if (diffSec < 60) return "Just now";
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin} min${diffMin === 1 ? "" : "s"} ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr} hour${diffHr === 1 ? "" : "s"} ago`;
    const diffDay = Math.floor(diffHr / 24);
    if (diffDay === 1) return "Yesterday";
    if (diffDay < 30) return `${diffDay} days ago`;
    return new Date(timestamp).toLocaleDateString();
  }

  function extractDomain(url) {
    try {
      return new URL(url).hostname || url;
    } catch {
      return url || "";
    }
  }

  function buildEstimatedCosts(markdownTokens, rawHtmlTokens) {
    const pricing = [
      { model: "Gemini 2.5 Pro", price_per_1m: 1.25 },
      { model: "GPT-4o", price_per_1m: 2.5 },
      { model: "Claude 3.7 Sonnet", price_per_1m: 3.0 },
    ];
    return pricing.map((tier) => ({
      model: tier.model,
      price_per_1m: tier.price_per_1m,
      estimated_cost_usd: (markdownTokens / 1000000) * tier.price_per_1m,
      raw_html_cost_usd: (rawHtmlTokens / 1000000) * tier.price_per_1m,
    }));
  }

  function syncHistoryCollapseUI() {
    recentHistoryBody.classList.toggle("hidden", isHistoryCollapsed);
    toggleHistoryBtn.setAttribute("aria-expanded", String(!isHistoryCollapsed));
    historyChevron.classList.toggle("-rotate-90", isHistoryCollapsed);
  }

  function restoreFromHistory(item) {
    if (!item) return;
    setAppMode("single");
    hideError();
    urlInput.value = item.url || "";

    const markdown = item.markdown || "";
    const tokens = Number(item.tokens) || 0;
    const rawTokens = Number(item.raw_html_tokens) || 0;
    const tokensSaved = rawTokens > 0 ? Math.max(0, rawTokens - tokens) : 0;
    const wordCount = markdown.trim() ? markdown.trim().split(/\s+/).length : 0;

    renderResults({
      url: item.url || "",
      final_url: item.url || "",
      title: item.title || extractDomain(item.url),
      markdown,
      stats: {
        markdown_tokens: tokens,
        raw_html_tokens: rawTokens,
        tokens_saved: tokensSaved,
        savings_percent: Number(item.savings_pct) || 0,
        word_count: wordCount,
        char_count: markdown.length,
        raw_char_count: Number(item.raw_char_count) || 0,
        tokenizer: "tiktoken (o200k_base)",
      },
      costs: buildEstimatedCosts(tokens, rawTokens),
    });
  }

  function renderHistoryList() {
    const history = loadHistory();
    if (!history.length) {
      recentHistorySection.classList.add("hidden");
      recentHistoryBody.innerHTML = "";
      recentHistoryHeading.textContent = "Recent Conversions (0)";
      return;
    }

    recentHistorySection.classList.remove("hidden");
    recentHistoryHeading.textContent = `Recent Conversions (${history.length})`;
    recentHistoryBody.innerHTML = "";

    history.forEach((item) => {
      const row = document.createElement("div");
      row.className =
        "flex items-center justify-between gap-2 px-4 sm:px-6 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition";

      const selectBtn = document.createElement("button");
      selectBtn.type = "button";
      selectBtn.className = "min-w-0 flex-1 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 text-left";
      selectBtn.innerHTML = `
        <div class="min-w-0 flex items-center gap-2">
          <span data-role="title" class="text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-100 truncate"></span>
          <span data-role="domain" class="shrink-0 text-[11px] font-mono text-slate-400 dark:text-slate-500"></span>
        </div>
        <div class="shrink-0 flex items-center gap-2.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
          <span data-role="tokens" class="font-medium text-indigo-600 dark:text-indigo-400"></span>
          <span aria-hidden="true">&bull;</span>
          <span data-role="time"></span>
        </div>
      `;
      selectBtn.querySelector('[data-role="title"]').textContent = item.title || extractDomain(item.url) || "Untitled";
      selectBtn.querySelector('[data-role="domain"]').textContent = extractDomain(item.url);
      selectBtn.querySelector('[data-role="tokens"]').textContent = `${fmtInt(item.tokens)} tokens`;
      selectBtn.querySelector('[data-role="time"]').textContent = formatRelativeTime(item.timestamp);
      selectBtn.addEventListener("click", () => restoreFromHistory(item));

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.title = "Remove from history";
      removeBtn.setAttribute("aria-label", `Remove ${item.title || item.url} from history`);
      removeBtn.className =
        "shrink-0 rounded-lg p-1 text-slate-400 hover:text-rose-600 dark:text-slate-500 dark:hover:text-rose-400 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm leading-none transition";
      removeBtn.textContent = "×";
      removeBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        const updated = loadHistory().filter((entry) => entry.id !== item.id);
        if (!updated.length) {
          try {
            localStorage.removeItem(HISTORY_STORAGE_KEY);
          } catch {
            // Ignore storage failure
          }
        } else {
          persistHistory(updated);
        }
        renderHistoryList();
      });

      row.appendChild(selectBtn);
      row.appendChild(removeBtn);
      recentHistoryBody.appendChild(row);
    });

    syncHistoryCollapseUI();
  }

  function saveConversionToHistory(data) {
    if (!data || !data.markdown) return;
    const entryUrl = data.final_url || data.url || "";
    if (!entryUrl) return;

    const newItem = {
      id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      url: entryUrl,
      title: (data.title || "").trim() || extractDomain(entryUrl),
      markdown: data.markdown,
      raw_html_tokens: Number(data.stats?.raw_html_tokens) || 0,
      raw_char_count: Number(data.stats?.raw_char_count) || 0,
      tokens: Number(data.stats?.markdown_tokens) || 0,
      savings_pct: Number(data.stats?.savings_percent) || 0,
      timestamp: Date.now(),
    };

    const existing = loadHistory().filter((item) => item.url !== entryUrl);
    persistHistory([newItem, ...existing]);
    renderHistoryList();
  }

  toggleHistoryBtn.addEventListener("click", () => {
    isHistoryCollapsed = !isHistoryCollapsed;
    syncHistoryCollapseUI();
  });

  clearHistoryBtn.addEventListener("click", () => {
    try {
      localStorage.removeItem(HISTORY_STORAGE_KEY);
    } catch {
      // Ignore storage failure
    }
    renderHistoryList();
  });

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
      saveConversionToHistory(data);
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
  singleStripImages.addEventListener("change", applySingleCleaning);
  singleStripLinks.addEventListener("change", applySingleCleaning);
  singleIncludeFrontmatter.addEventListener("change", applySingleCleaning);

  const COPY_PRESET_STORAGE = "url2md_copy_preset";
  const COPY_PROMPT_PRESETS = {
    raw: "",
    summarize:
      "Summarize the following content into a concise overview followed by 5\u20137 key bullet points:\n\n---\n\n",
    facts:
      "Extract all key facts, statistics, dates, names, and concrete claims from the following content as a structured list:\n\n---\n\n",
    critique:
      "Critically analyze the following content. Highlight the main thesis, strongest arguments, potential biases, and missing evidence:\n\n---\n\n",
  };
  const singleCopyPreset = document.getElementById("single-copy-preset");
  const batchCopyPreset = document.getElementById("batch-copy-preset");

  let selectedCopyPreset = "raw";
  try {
    const savedPreset = localStorage.getItem(COPY_PRESET_STORAGE);
    if (savedPreset && Object.prototype.hasOwnProperty.call(COPY_PROMPT_PRESETS, savedPreset)) {
      selectedCopyPreset = savedPreset;
    }
  } catch {
    // Ignore storage read failure
  }

  function syncCopyPresetUI(preset) {
    selectedCopyPreset = Object.prototype.hasOwnProperty.call(COPY_PROMPT_PRESETS, preset) ? preset : "raw";
    if (singleCopyPreset) singleCopyPreset.value = selectedCopyPreset;
    if (batchCopyPreset) batchCopyPreset.value = selectedCopyPreset;
  }

  function handleCopyPresetChange(event) {
    syncCopyPresetUI(event.target.value);
    try {
      localStorage.setItem(COPY_PRESET_STORAGE, selectedCopyPreset);
    } catch {
      // Ignore storage write failure
    }
  }

  if (singleCopyPreset) singleCopyPreset.addEventListener("change", handleCopyPresetChange);
  if (batchCopyPreset) batchCopyPreset.addEventListener("change", handleCopyPresetChange);
  syncCopyPresetUI(selectedCopyPreset);

  function applyCopyPromptPreset(markdownText) {
    const prefix = COPY_PROMPT_PRESETS[selectedCopyPreset] || "";
    return `${prefix}${markdownText || ""}`;
  }

  copyBtn.addEventListener("click", async () => {
    if (!currentMarkdown) return;
    const textToCopy = applyCopyPromptPreset(currentMarkdown);
    const copied = await copyTextWithFallback(textToCopy);
    if (!copied) {
      showError("Clipboard access was denied by your browser. You can select and copy from the Raw Markdown tab.");
      return;
    }
    copyLabel.textContent = "Copied!";
    if (copyTimeout) clearTimeout(copyTimeout);
    copyTimeout = setTimeout(() => {
      copyLabel.textContent = "Copy Markdown";
    }, 2000);
  });

  function markdownToPlainText(markdown) {
    let text = stripMarkdown(markdown || "", { stripImages: true, stripLinks: true });
    text = text.replace(/^```[^\n]*\n?/gm, "").replace(/^~~~[^\n]*\n?/gm, "");
    text = text.replace(/^\s{0,3}#{1,6}\s+/gm, "").replace(/^\s{0,3}>\s?/gm, "");
    text = text.replace(/(\*\*|__)([^\n]+?)\1/g, "$2").replace(/(\*|_)([^\n]+?)\1/g, "$2");
    text = text.replace(/`([^`\n]+)`/g, "$1");
    return text.replace(/\n{3,}/g, "\n\n").trim();
  }

  function escapeHtmlForExport(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function markdownToStandaloneHtml(markdown, title, sourceUrl) {
    const bodyHtml =
      typeof marked !== "undefined" && typeof DOMPurify !== "undefined"
        ? DOMPurify.sanitize(marked.parse(markdown || ""))
        : `<pre>${escapeHtmlForExport(markdown || "")}</pre>`;
    const safeTitle = escapeHtmlForExport(title || "Converted Page");
    const safeUrl = escapeHtmlForExport(sourceUrl || "");
    const sourceNote = safeUrl
      ? `<p style="color:#64748b;font-size:0.875rem;">Source: <a href="${safeUrl}">${safeUrl}</a></p>`
      : "";
    return `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8" />\n<meta name="viewport" content="width=device-width,initial-scale=1" />\n<title>${safeTitle}</title>\n<style>body{font-family:system-ui,-apple-system,sans-serif;max-width:780px;margin:2rem auto;padding:0 1.25rem;line-height:1.65;color:#0f172a;}pre{background:#f1f5f9;padding:1rem;border-radius:0.5rem;overflow-x:auto;}code{font-family:ui-monospace,monospace;font-size:0.9em;}table{border-collapse:collapse;width:100%;}th,td{border:1px solid #cbd5e1;padding:0.5rem;}</style>\n</head>\n<body>\n<article>\n${sourceNote}\n${bodyHtml}\n</article>\n</body>\n</html>\n`;
  }

  if (singleExportFormat && downloadLabel) {
    singleExportFormat.addEventListener("change", () => {
      downloadLabel.textContent = `Download .${singleExportFormat.value || "md"}`;
    });
  }

  downloadBtn.addEventListener("click", () => {
    if (!currentMarkdown) return;
    const slug =
      currentTitle
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 60) || "webpage";
    const fmt = singleExportFormat ? singleExportFormat.value : "md";

    if (fmt === "txt") {
      triggerBlobDownload(
        new Blob([markdownToPlainText(currentMarkdown)], { type: "text/plain;charset=utf-8" }),
        `${slug}.txt`
      );
      return;
    }
    if (fmt === "html") {
      triggerBlobDownload(
        new Blob([markdownToStandaloneHtml(currentMarkdown, currentRawTitle || currentTitle, originalSingleUrl)], {
          type: "text/html;charset=utf-8",
        }),
        `${slug}.html`
      );
      return;
    }
    if (fmt === "json") {
      const payload = {
        url: originalSingleUrl,
        title: currentRawTitle || currentTitle,
        markdown: currentMarkdown,
        stats: originalSingleStats,
        costs: originalSingleCosts,
      };
      triggerBlobDownload(
        new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" }),
        `${slug}.json`
      );
      return;
    }
    triggerBlobDownload(new Blob([currentMarkdown], { type: "text/markdown;charset=utf-8" }), `${slug}.md`);
  });

  // ---- Drag-and-Drop HTML File Conversion (CloudConvert-style) ----
  async function convertHtmlFile(file) {
    if (!file) return;
    const name = (file.name || "").toLowerCase();
    if (!name.endsWith(".html") && !name.endsWith(".htm")) {
      showError("Please choose a valid .html or .htm file.");
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      showError("Uploaded HTML file exceeds the 4 MB limit.");
      return;
    }

    hideError();
    setLoading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const resp = await fetch("/api/convert/file", {
        method: "POST",
        body: formData,
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        showError(data.error || `File conversion failed with status ${resp.status}.`);
        return;
      }
      renderResults(data);
      saveConversionToHistory(data);
    } catch {
      showError("Could not upload the HTML file to the backend.");
    } finally {
      setLoading(false);
      if (htmlFileInput) htmlFileInput.value = "";
    }
  }

  if (htmlDropzone && htmlFileInput) {
    htmlDropzone.addEventListener("click", () => htmlFileInput.click());
    htmlDropzone.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        htmlFileInput.click();
      }
    });
    htmlFileInput.addEventListener("change", () => {
      if (htmlFileInput.files && htmlFileInput.files[0]) {
        convertHtmlFile(htmlFileInput.files[0]);
      }
    });
    ["dragenter", "dragover"].forEach((evtName) => {
      htmlDropzone.addEventListener(evtName, (event) => {
        event.preventDefault();
        htmlDropzone.classList.add("border-indigo-500", "bg-indigo-50/70", "dark:bg-indigo-950/40");
      });
    });
    ["dragleave", "drop"].forEach((evtName) => {
      htmlDropzone.addEventListener(evtName, (event) => {
        event.preventDefault();
        htmlDropzone.classList.remove("border-indigo-500", "bg-indigo-50/70", "dark:bg-indigo-950/40");
      });
    });
    htmlDropzone.addEventListener("drop", (event) => {
      const files = event.dataTransfer && event.dataTransfer.files;
      if (files && files[0]) convertHtmlFile(files[0]);
    });
  }

  // ==================== BATCH & SITEMAP MODE ====================
  const MAX_BATCH_URLS = 50;
  const SAMPLE_BATCH_URLS = [
    "https://en.wikipedia.org/wiki/Markdown",
    "https://www.anthropic.com/engineering/building-effective-agents",
    "https://docs.python.org/3/tutorial/datastructures.html",
  ];

  const emailGateModal = document.getElementById("email-gate-modal");
  const emailGateModalBadge = document.getElementById("email-gate-modal-badge");
  const emailGateModalTitle = document.getElementById("email-gate-modal-title");
  const emailGateModalSubtitle = document.getElementById("email-gate-modal-subtitle");
  const closeEmailGateModalBtn = document.getElementById("close-email-gate-modal");
  const emailGateForm = document.getElementById("email-gate-form");
  const emailGateInput = document.getElementById("email-gate-input");
  const emailGateError = document.getElementById("email-gate-error");
  const emailGateSubmitBtn = document.getElementById("email-gate-submit-btn");
  const emailGateSuccess = document.getElementById("email-gate-success");
  const promoCtaBtn = document.getElementById("promo-cta-btn");
  const promoCtaLabel = document.getElementById("promo-cta-label");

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
  const batchProgressBar = document.getElementById("batch-progress-bar");
  const batchProgressPct = document.getElementById("batch-progress-pct");
  const batchErrorBanner = document.getElementById("batch-error-banner");
  const batchErrorMessage = document.getElementById("batch-error-message");
  const dismissBatchErrorBtn = document.getElementById("dismiss-batch-error");

  const batchResultsSection = document.getElementById("batch-results-section");
  const batchSummaryCard = document.getElementById("batch-summary-card");
  const batchStripImages = document.getElementById("batch-strip-images");
  const batchStripLinks = document.getElementById("batch-strip-links");
  const batchIncludeFrontmatter = document.getElementById("batch-include-frontmatter");
  const batchStatSucceeded = document.getElementById("batch-stat-succeeded");
  const batchStatFailed = document.getElementById("batch-stat-failed");
  const batchStatTokens = document.getElementById("batch-stat-tokens");
  const batchStatRawTokens = document.getElementById("batch-stat-raw-tokens");
  const batchStatSaved = document.getElementById("batch-stat-saved");
  const batchStatSavingsPct = document.getElementById("batch-stat-savings-pct");
  const batchStatWords = document.getElementById("batch-stat-words");
  const batchStatChars = document.getElementById("batch-stat-chars");
  const shareBatchSavingsBtn = document.getElementById("share-batch-savings-btn");
  const batchContextHint = document.getElementById("batch-context-hint");
  const batchContextMeter = document.getElementById("batch-context-meter");
  const batchCostCards = document.getElementById("batch-cost-cards");

  const copyCombinedBtn = document.getElementById("copy-combined-btn");
  const copyCombinedLabel = document.getElementById("copy-combined-label");
  const downloadCombinedBtn = document.getElementById("download-combined-btn");
  const downloadZipBtn = document.getElementById("download-zip-btn");
  const batchRagBtn = document.getElementById("batch-rag-btn");
  const retryFailedBtn = document.getElementById("retry-failed-btn");
  const retryFailedLabel = document.getElementById("retry-failed-label");
  const batchResultsCount = document.getElementById("batch-results-count");
  const batchResultsList = document.getElementById("batch-results-list");

  const ragModal = document.getElementById("rag-modal");
  const closeRagModalBtn = document.getElementById("close-rag-modal");
  const cancelRagBtn = document.getElementById("cancel-rag-btn");
  const ragExportForm = document.getElementById("rag-export-form");
  const ragMaxTokens = document.getElementById("rag-max-tokens");
  const ragOverlapTokens = document.getElementById("rag-overlap-tokens");
  const ragExportError = document.getElementById("rag-export-error");
  const ragDownloadBtn = document.getElementById("rag-download-btn");
  let ragExportMode = "single";

  let originalBatchResults = [];
  let originalBatchSummary = null;
  let currentBatchExportItems = [];
  let currentBatchResults = [];
  let batchRowRefs = [];
  let batchCountSeq = 0;
  let currentBatchSucceeded = 0;
  let currentBatchSavingsPct = 0;
  let batchCopyTimeout = null;
  let isRetryingFailed = false;
  let pendingExportAction = null;
  let emailGateSource = "url-to-markdown-bulk-export";
  let emailSuccessCloseTimer = null;

  const EMAIL_MODAL_MODES = {
    "url-to-markdown-bulk-export": {
      badge: "100% FREE UNLOCK",
      title: "Unlock Free Bulk & RAG Exports",
      subtitleHtml:
        'Enter your email once to unlock unlimited batch downloads and RAG <code class="font-mono text-xs">.jsonl</code> exports&mdash;100% free.',
      buttonText: "Unlock & Download",
    },
    "url-to-markdown-promo-banner": {
      badge: "WEEKLY TEARDOWNS",
      title: "Get Weekly AI & RAG Teardowns",
      subtitleHtml:
        "Join for free weekly breakdowns on clean context engineering, chunking strategies, and cutting LLM token costs.",
      buttonText: "Subscribe Free",
    },
  };

  function isEmailUnlocked() {
    try {
      return localStorage.getItem(EMAIL_UNLOCK_STORAGE) === "true";
    } catch {
      return false;
    }
  }

  function openEmailGateModal(onUnlockAction, source = "url-to-markdown-bulk-export") {
    if (emailSuccessCloseTimer) {
      clearTimeout(emailSuccessCloseTimer);
      emailSuccessCloseTimer = null;
    }
    pendingExportAction = typeof onUnlockAction === "function" ? onUnlockAction : null;
    emailGateSource = EMAIL_MODAL_MODES[source] ? source : "url-to-markdown-bulk-export";
    const mode = EMAIL_MODAL_MODES[emailGateSource];

    if (emailGateModalBadge) emailGateModalBadge.textContent = mode.badge;
    if (emailGateModalTitle) emailGateModalTitle.textContent = mode.title;
    if (emailGateModalSubtitle) emailGateModalSubtitle.innerHTML = mode.subtitleHtml;
    emailGateSubmitBtn.textContent = mode.buttonText;
    emailGateSubmitBtn.disabled = false;
    emailGateSubmitBtn.classList.remove("hidden");
    if (emailGateSuccess) emailGateSuccess.classList.add("hidden");
    emailGateError.classList.add("hidden");
    emailGateError.textContent = "";
    emailGateModal.classList.remove("hidden");
    setTimeout(() => emailGateInput.focus(), 50);
  }

  function closeEmailGateModal({ clearPending = true } = {}) {
    if (emailSuccessCloseTimer) {
      clearTimeout(emailSuccessCloseTimer);
      emailSuccessCloseTimer = null;
    }
    emailGateModal.classList.add("hidden");
    if (emailGateSuccess) emailGateSuccess.classList.add("hidden");
    emailGateSubmitBtn.classList.remove("hidden");
    if (clearPending) {
      pendingExportAction = null;
      emailGateSource = "url-to-markdown-bulk-export";
    }
  }

  if (promoCtaBtn) {
    promoCtaBtn.addEventListener("click", () => {
      openEmailGateModal(null, "url-to-markdown-promo-banner");
    });
  }

  function requireEmailUnlock(exportAction) {
    if (isEmailUnlocked()) {
      exportAction();
      return;
    }
    openEmailGateModal(exportAction);
  }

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

    batchUrlCounter.classList.remove(
      "bg-slate-100", "text-slate-700", "dark:bg-slate-800", "dark:text-slate-200",
      "bg-rose-100", "text-rose-700", "dark:bg-rose-950/70", "dark:text-rose-300"
    );

    if (overLimit) {
      batchUrlCounter.classList.add("bg-rose-100", "text-rose-700", "dark:bg-rose-950/70", "dark:text-rose-300");
    } else {
      batchUrlCounter.classList.add("bg-slate-100", "text-slate-700", "dark:bg-slate-800", "dark:text-slate-200");
    }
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

  function updateBatchProgress(completed, total, percent) {
    const pct = Math.max(0, Math.min(100, Number(percent || 0)));
    batchLoadingText.textContent = `Processed ${completed} of ${total} URL${total === 1 ? "" : "s"} — ${pct}%`;
    batchProgressPct.textContent = `${pct}%`;
    batchProgressBar.style.width = `${pct}%`;
  }

  function setBatchLoading(isLoading, count = 0) {
    convertBatchBtn.disabled = isLoading;
    batchBtnSpinner.classList.toggle("hidden", !isLoading);
    batchBtnLabel.textContent = isLoading ? "Converting Batch..." : "Convert Batch";
    batchLoadingStatus.classList.toggle("hidden", !isLoading);
    if (isLoading) {
      updateBatchProgress(0, count, 0);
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

  function createBatchResultRow(item, index) {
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
      const tokEl = document.createElement("p");
      tokEl.className = "text-xs font-semibold text-slate-900 dark:text-white tabular-nums";
      tokEl.textContent = `${fmtInt(item.markdown_tokens)} tokens`;
      const savedEl = document.createElement("p");
      savedEl.className = "text-[11px] text-emerald-600 dark:text-emerald-400 tabular-nums";
      savedEl.textContent = `-${fmtInt(item.tokens_saved)} (${item.savings_percent}%)`;
      metrics.appendChild(tokEl);
      metrics.appendChild(savedEl);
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
      pre.appendChild(code);
      previewBox.appendChild(pre);

      toggleBtn.addEventListener("click", () => {
        const isHidden = previewBox.classList.toggle("hidden");
        toggleBtn.textContent = isHidden ? "Preview" : "Hide Preview";
        toggleBtn.setAttribute("aria-expanded", String(!isHidden));
        if (!isHidden) {
          const latestItem = currentBatchResults[index] || (originalBatchResults[index] && getFilteredBatchItem(originalBatchResults[index]));
          code.textContent = latestItem ? (latestItem.markdown || "") : (item.markdown || "");
        }
      });

      rightControls.appendChild(toggleBtn);
      topBar.appendChild(info);
      topBar.appendChild(rightControls);
      row.appendChild(topBar);
      row.appendChild(previewBox);
      batchRowRefs[index] = { tokEl, savedEl, codeEl: code, previewBox };
    } else {
      topBar.appendChild(info);
      row.appendChild(topBar);
      batchRowRefs[index] = null;
    }

    return row;
  }

  function getFilteredBatchItem(origItem) {
    if (origItem.status !== "success") {
      return { ...origItem };
    }
    const stripImages = Boolean(batchStripImages.checked);
    const stripLinks = Boolean(batchStripLinks.checked);
    const bodyMd = stripMarkdown(origItem.markdown || "", { stripImages, stripLinks });
    const includeFrontmatter = Boolean(batchIncludeFrontmatter.checked);
    const displayMd = includeFrontmatter
      ? `${buildPageFrontmatter({
          title: origItem.title || origItem.url || "Page",
          sourceUrl: origItem.final_url || origItem.url || "",
          tokens: origItem.markdown_tokens || 0,
        })}\n\n${bodyMd}`
      : bodyMd;
    return {
      ...origItem,
      markdown: displayMd,
    };
  }

  let batchCleaningDebounceTimer = null;

  function updateExpandedBatchPreview(ref, markdownText) {
    if (ref && ref.previewBox && !ref.previewBox.classList.contains("hidden")) {
      ref.codeEl.textContent = markdownText || "";
    }
  }

  function scheduleBatchCleaning() {
    if (batchCleaningDebounceTimer) {
      clearTimeout(batchCleaningDebounceTimer);
    }
    batchCleaningDebounceTimer = setTimeout(() => {
      batchCleaningDebounceTimer = null;
      applyBatchCleaning();
    }, 150);
  }

  async function flushPendingBatchCleaning() {
    if (batchCleaningDebounceTimer) {
      clearTimeout(batchCleaningDebounceTimer);
      batchCleaningDebounceTimer = null;
      await applyBatchCleaning();
    }
  }

  async function mapInChunks(items, chunkSize, seq, fn) {
    const out = new Array(items.length);
    for (let start = 0; start < items.length; start += chunkSize) {
      if (seq !== batchCountSeq) return null;
      const end = Math.min(items.length, start + chunkSize);
      for (let i = start; i < end; i += 1) {
        out[i] = fn(items[i], i);
      }
      if (end < items.length) {
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }
    return seq === batchCountSeq ? out : null;
  }

  async function applyBatchCleaning() {
    if (!originalBatchResults.length) return;

    const stripImages = Boolean(batchStripImages.checked);
    const stripLinks = Boolean(batchStripLinks.checked);
    const includeFrontmatter = Boolean(batchIncludeFrontmatter.checked);
    const seq = ++batchCountSeq;

    if (!stripImages && !stripLinks && !includeFrontmatter && originalBatchSummary) {
      const restored = originalBatchResults.map((origItem, idx) => {
        const copy = { ...origItem };
        const ref = batchRowRefs[idx];
        if (ref && copy.status === "success") {
          updateExpandedBatchPreview(ref, copy.markdown || "");
          ref.tokEl.textContent = `${fmtInt(copy.markdown_tokens)} tokens`;
          ref.savedEl.textContent = `-${fmtInt(copy.tokens_saved)} (${copy.savings_percent}%)`;
        }
        return copy;
      });
      currentBatchExportItems = restored;
      currentBatchResults = restored;
      renderBatchSummary(originalBatchSummary);
      return;
    }

    const bodyItems = await mapInChunks(originalBatchResults, 10, seq, (origItem) => {
      if (origItem.status !== "success") return { ...origItem };
      return {
        ...origItem,
        markdown: stripMarkdown(origItem.markdown || "", { stripImages, stripLinks }),
      };
    });
    if (!bodyItems || seq !== batchCountSeq) return;

    try {
      if (stripImages || stripLinks) {
        const bodyResp = await fetch("/api/count-tokens", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            items: bodyItems.map((r) => ({
              text: r.markdown || "",
              raw_html_tokens: r.raw_html_tokens || 0,
              status: r.status || "success",
            })),
          }),
        });
        if (!bodyResp.ok || seq !== batchCountSeq) return;
        const bodyData = await bodyResp.json();
        if (seq !== batchCountSeq) return;

        (bodyData.items || []).forEach((metrics, idx) => {
          const item = bodyItems[idx];
          if (!item || item.status !== "success") return;
          item.markdown_tokens = metrics.markdown_tokens;
          item.tokens_saved = metrics.tokens_saved;
          item.savings_percent = metrics.savings_percent;
          item.word_count = metrics.word_count;
          item.char_count = metrics.char_count;
        });

        currentBatchExportItems = bodyItems;
        if (!includeFrontmatter) {
          currentBatchResults = bodyItems;
          bodyItems.forEach((item, idx) => {
            const ref = batchRowRefs[idx];
            if (ref && item.status === "success") {
              updateExpandedBatchPreview(ref, item.markdown || "");
              ref.tokEl.textContent = `${fmtInt(item.markdown_tokens)} tokens`;
              ref.savedEl.textContent = `-${fmtInt(item.tokens_saved)} (${item.savings_percent}%)`;
            }
          });
          if (bodyData.summary && !batchSummaryCard.classList.contains("hidden")) {
            renderBatchSummary(bodyData.summary);
          }
          return;
        }
      } else {
        currentBatchExportItems = bodyItems;
      }

      // Apply per-page YAML frontmatter in chunks and only update DOM text for expanded cards
      const displayItems = await mapInChunks(bodyItems, 10, seq, (item, idx) => {
        if (item.status !== "success") return { ...item };
        const displayMd = includeFrontmatter
          ? `${buildPageFrontmatter({
              title: item.title || item.url || "Page",
              sourceUrl: item.final_url || item.url || "",
              tokens: item.markdown_tokens || 0,
            })}\n\n${item.markdown || ""}`
          : item.markdown || "";
        const ref = batchRowRefs[idx];
        if (ref) {
          updateExpandedBatchPreview(ref, displayMd);
        }
        return { ...item, markdown: displayMd };
      });
      if (!displayItems || seq !== batchCountSeq) return;
      currentBatchResults = displayItems;

      const fullResp = await fetch("/api/count-tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: currentBatchResults.map((r) => ({
            text: r.markdown || "",
            raw_html_tokens: r.raw_html_tokens || 0,
            status: r.status || "success",
          })),
        }),
      });
      if (!fullResp.ok || seq !== batchCountSeq) return;
      const fullData = await fullResp.json();
      if (seq !== batchCountSeq) return;

      (fullData.items || []).forEach((metrics, idx) => {
        const item = currentBatchResults[idx];
        const ref = batchRowRefs[idx];
        if (!item || item.status !== "success") return;
        item.markdown_tokens = metrics.markdown_tokens;
        item.tokens_saved = metrics.tokens_saved;
        item.savings_percent = metrics.savings_percent;
        item.word_count = metrics.word_count;
        item.char_count = metrics.char_count;
        if (ref) {
          ref.tokEl.textContent = `${fmtInt(metrics.markdown_tokens)} tokens`;
          ref.savedEl.textContent = `-${fmtInt(metrics.tokens_saved)} (${metrics.savings_percent}%)`;
        }
      });

      if (fullData.summary && !batchSummaryCard.classList.contains("hidden")) {
        renderBatchSummary(fullData.summary);
      }
    } catch {
      // Keep filtered markdown in place even if background recount fails
    }
  }

  function syncRetryFailedButton() {
    if (!retryFailedBtn || !retryFailedLabel) return;
    const failedCount = originalBatchResults.filter((item) => item && item.status !== "success").length;
    if (isRetryingFailed) {
      retryFailedBtn.classList.remove("hidden");
      retryFailedBtn.disabled = true;
      return;
    }
    if (failedCount === 0) {
      retryFailedBtn.classList.add("hidden");
      retryFailedBtn.disabled = false;
      retryFailedLabel.textContent = "Retry Failed (0)";
      return;
    }
    retryFailedBtn.classList.remove("hidden");
    retryFailedBtn.disabled = false;
    retryFailedLabel.textContent = `Retry Failed (${failedCount})`;
  }

  function computeLocalBatchSummary(results) {
    const succeeded = results.filter((r) => r && r.status === "success");
    const failed = results.filter((r) => !r || r.status !== "success");
    const totalMdTokens = succeeded.reduce((sum, r) => sum + (Number(r.markdown_tokens) || 0), 0);
    const totalRawTokens = succeeded.reduce((sum, r) => sum + (Number(r.raw_html_tokens) || 0), 0);
    const totalTokensSaved = Math.max(0, totalRawTokens - totalMdTokens);
    const savingsPercent =
      totalRawTokens > 0 ? Math.round((totalTokensSaved / totalRawTokens) * 1000) / 10 : 0;

    return {
      total_urls: results.length,
      total_succeeded: succeeded.length,
      total_failed: failed.length,
      total_markdown_tokens: totalMdTokens,
      total_raw_html_tokens: totalRawTokens,
      total_tokens_saved: totalTokensSaved,
      savings_percent: savingsPercent,
      total_word_count: succeeded.reduce((sum, r) => sum + (Number(r.word_count) || 0), 0),
      total_char_count: succeeded.reduce((sum, r) => sum + (Number(r.char_count) || 0), 0),
      estimated_costs: buildEstimatedCosts(totalMdTokens, totalRawTokens),
    };
  }

  function renderBatchSummary(summary) {
    currentBatchSucceeded = summary.total_succeeded || 0;
    currentBatchSavingsPct = summary.savings_percent || 0;
    batchStatSucceeded.textContent = fmtInt(summary.total_succeeded);
    batchStatFailed.textContent = `${fmtInt(summary.total_failed)} failed out of ${fmtInt(summary.total_urls)}`;
    batchStatTokens.textContent = fmtInt(summary.total_markdown_tokens);
    batchStatRawTokens.textContent = `Raw HTML: ${fmtInt(summary.total_raw_html_tokens)}`;
    batchStatSaved.textContent = fmtInt(summary.total_tokens_saved);
    batchStatSavingsPct.textContent = `${summary.savings_percent || 0}% smaller than raw HTML`;
    batchStatWords.textContent = fmtInt(summary.total_word_count);
    batchStatChars.textContent = `${fmtInt(summary.total_char_count)} chars`;

    renderContextWindowMeter(batchContextMeter, batchContextHint, summary.total_markdown_tokens);
    renderCostCards(batchCostCards, summary.estimated_costs || []);

    const hasSucceeded = (summary.total_succeeded || 0) > 0;
    shareBatchSavingsBtn.disabled = !hasSucceeded;
    copyCombinedBtn.disabled = !hasSucceeded;
    downloadCombinedBtn.disabled = !hasSucceeded;
    downloadZipBtn.disabled = !hasSucceeded;
    batchRagBtn.disabled = !hasSucceeded;
    syncRetryFailedButton();
    batchSummaryCard.classList.remove("hidden");
  }

  async function streamBatchRequests(urls, onFrame) {
    const resp = await fetch("/api/batch/stream", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ urls }),
    });

    if (!resp.ok || !resp.body) {
      const data = await resp.json().catch(() => ({}));
      throw new Error(data.error || `Batch conversion failed (HTTP ${resp.status}).`);
    }

    const reader = resp.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let buffer = "";

    const handleFrame = (frameText) => {
      const lines = frameText.split(/\r?\n/);
      const dataLines = [];
      for (const line of lines) {
        if (!line || line.startsWith(":")) continue;
        if (line.startsWith("data:")) {
          dataLines.push(line.slice(5).trimStart());
        }
      }
      if (!dataLines.length) return;
      onFrame(JSON.parse(dataLines.join("\n")));
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const frames = buffer.split(/\r?\n\r?\n/);
      buffer = frames.pop() || "";
      for (const frame of frames) {
        if (frame.trim()) handleFrame(frame);
      }
    }

    buffer += decoder.decode();
    if (buffer.trim()) {
      for (const frame of buffer.split(/\r?\n\r?\n/)) {
        if (frame.trim()) handleFrame(frame);
      }
    }
  }

  function processSsePayload(payload, totalUrls) {
    if (payload.type === "progress" && payload.result) {
      const origItem = payload.result;
      const idx = originalBatchResults.length;
      originalBatchResults.push(origItem);
      const bodyItem = origItem.status === "success"
        ? {
            ...origItem,
            markdown: stripMarkdown(origItem.markdown || "", {
              stripImages: Boolean(batchStripImages.checked),
              stripLinks: Boolean(batchStripLinks.checked),
            }),
          }
        : { ...origItem };
      currentBatchExportItems.push(bodyItem);
      const filteredItem = getFilteredBatchItem(origItem);
      currentBatchResults.push(filteredItem);
      batchResultsList.appendChild(createBatchResultRow(filteredItem, idx));
      batchResultsCount.textContent = `${payload.completed_count} / ${payload.total_count} completed`;
      updateBatchProgress(payload.completed_count, payload.total_count, payload.percent);
    } else if (payload.type === "complete" && payload.summary) {
      originalBatchSummary = payload.summary;
      updateBatchProgress(payload.completed_count, payload.total_count || totalUrls, 100);
      batchResultsCount.textContent = `${payload.total_count || totalUrls} URL${(payload.total_count || totalUrls) === 1 ? "" : "s"}`;
      renderBatchSummary(payload.summary);
      if (batchStripImages.checked || batchStripLinks.checked || batchIncludeFrontmatter.checked) {
        applyBatchCleaning();
      }
    }
  }

  async function runBatchConversion() {
    if (isRetryingFailed) return;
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

    originalBatchResults = [];
    originalBatchSummary = null;
    currentBatchExportItems = [];
    currentBatchResults = [];
    batchRowRefs = [];
    batchResultsList.innerHTML = "";
    batchSummaryCard.classList.add("hidden");
    if (retryFailedBtn) retryFailedBtn.classList.add("hidden");
    copyCombinedBtn.disabled = true;
    downloadCombinedBtn.disabled = true;
    downloadZipBtn.disabled = true;
    batchRagBtn.disabled = true;
    batchResultsCount.textContent = `0 / ${urls.length} completed`;
    batchResultsSection.classList.remove("hidden");

    setBatchLoading(true, urls.length);
    try {
      await streamBatchRequests(urls, (payload) => processSsePayload(payload, urls.length));
    } catch (err) {
      showBatchError(err?.message || "Lost connection to the local backend server during batch streaming.");
    } finally {
      setBatchLoading(false);
    }
  }

  async function retryFailedBatchUrls() {
    if (isRetryingFailed) return;
    const failedEntries = [];
    originalBatchResults.forEach((item, idx) => {
      if (item && item.status !== "success" && item.url) {
        failedEntries.push({ index: idx, url: item.url });
      }
    });
    if (!failedEntries.length) {
      syncRetryFailedButton();
      return;
    }

    hideBatchError();
    isRetryingFailed = true;
    retryFailedBtn.disabled = true;
    retryFailedLabel.textContent = `Retrying ${failedEntries.length} URLs...`;
    const failedUrls = failedEntries.map((entry) => entry.url);

    setBatchLoading(true, failedUrls.length);
    try {
      await streamBatchRequests(failedUrls, (payload) => {
        if (payload.type === "progress" && payload.result) {
          const entry = failedEntries[payload.index];
          const targetIndex = entry ? entry.index : -1;
          const origItem = payload.result;

          if (targetIndex >= 0 && targetIndex < originalBatchResults.length) {
            originalBatchResults[targetIndex] = origItem;
            const bodyItem =
              origItem.status === "success"
                ? {
                    ...origItem,
                    markdown: stripMarkdown(origItem.markdown || "", {
                      stripImages: Boolean(batchStripImages.checked),
                      stripLinks: Boolean(batchStripLinks.checked),
                    }),
                  }
                : { ...origItem };
            currentBatchExportItems[targetIndex] = bodyItem;

            const filteredItem = getFilteredBatchItem(origItem);
            currentBatchResults[targetIndex] = filteredItem;

            const newRow = createBatchResultRow(filteredItem, targetIndex);
            const oldRow = batchResultsList.children[targetIndex];
            if (oldRow) {
              batchResultsList.replaceChild(newRow, oldRow);
            }
          }

          originalBatchSummary = computeLocalBatchSummary(originalBatchResults);
          const hasCleaning =
            batchStripImages.checked || batchStripLinks.checked || batchIncludeFrontmatter.checked;
          renderBatchSummary(
            hasCleaning ? computeLocalBatchSummary(currentBatchResults) : originalBatchSummary
          );
          updateBatchProgress(payload.completed_count, payload.total_count, payload.percent);
        } else if (payload.type === "complete") {
          updateBatchProgress(payload.completed_count, payload.total_count || failedUrls.length, 100);
        }
      });

      if (batchStripImages.checked || batchStripLinks.checked || batchIncludeFrontmatter.checked) {
        await applyBatchCleaning();
      }
    } catch (err) {
      showBatchError(err?.message || "Lost connection while retrying failed URLs.");
    } finally {
      isRetryingFailed = false;
      setBatchLoading(false);
      syncRetryFailedButton();
    }
  }

  if (retryFailedBtn) {
    retryFailedBtn.addEventListener("click", retryFailedBatchUrls);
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

  convertBatchBtn.addEventListener("click", () => runBatchConversion());
  batchStripImages.addEventListener("change", scheduleBatchCleaning);
  batchStripLinks.addEventListener("change", scheduleBatchCleaning);
  batchIncludeFrontmatter.addEventListener("change", scheduleBatchCleaning);

  closeEmailGateModalBtn.addEventListener("click", () => closeEmailGateModal({ clearPending: true }));
  emailGateModal.addEventListener("click", (event) => {
    if (event.target === emailGateModal) closeEmailGateModal({ clearPending: true });
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      if (!emailGateModal.classList.contains("hidden")) closeEmailGateModal({ clearPending: true });
      if (!ragModal.classList.contains("hidden")) closeRagModal();
      if (!bookmarkletModal.classList.contains("hidden")) closeBookmarkletModal();
      if (mcpModal && !mcpModal.classList.contains("hidden")) closeMcpModal();
      if (apiBuilderModal && !apiBuilderModal.classList.contains("hidden")) closeApiBuilderModal();
    }
  });

  const mcpModalBtn = document.getElementById("mcp-modal-btn");
  const mcpModal = document.getElementById("mcp-modal");
  const closeMcpModalBtn = document.getElementById("close-mcp-modal");
  const mcpEndpointUrlEl = document.getElementById("mcp-endpoint-url");
  const mcpClaudeCmdEl = document.getElementById("mcp-claude-cmd");
  const mcpCursorJsonEl = document.getElementById("mcp-cursor-json");
  const copyMcpUrlBtn = document.getElementById("copy-mcp-url-btn");
  const copyMcpClaudeBtn = document.getElementById("copy-mcp-claude-btn");
  const copyMcpCursorBtn = document.getElementById("copy-mcp-cursor-btn");

  function openMcpModal() {
    if (!mcpModal) return;
    const origin = getSiteUrl();
    const endpoint = `${origin}/mcp`;
    if (mcpEndpointUrlEl) mcpEndpointUrlEl.textContent = endpoint;
    if (mcpClaudeCmdEl) {
      mcpClaudeCmdEl.textContent = `claude mcp add --transport http url-to-markdown ${endpoint}`;
    }
    if (mcpCursorJsonEl) {
      mcpCursorJsonEl.textContent = JSON.stringify(
        {
          mcpServers: {
            "url-to-markdown": {
              url: endpoint,
            },
          },
        },
        null,
        2
      );
    }
    mcpModal.classList.remove("hidden");
  }

  function closeMcpModal() {
    if (mcpModal) mcpModal.classList.add("hidden");
  }

  function bindSimpleCopyButton(button, sourceEl) {
    if (!button || !sourceEl) return;
    let timer = null;
    button.addEventListener("click", async () => {
      const text = sourceEl.textContent || "";
      if (!text) return;
      const ok = await copyTextWithFallback(text);
      if (!ok) return;
      button.textContent = "Copied!";
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        button.textContent = "Copy";
      }, 1800);
    });
  }

  if (mcpModalBtn) mcpModalBtn.addEventListener("click", openMcpModal);
  if (closeMcpModalBtn) closeMcpModalBtn.addEventListener("click", closeMcpModal);
  if (mcpModal) {
    mcpModal.addEventListener("click", (event) => {
      if (event.target === mcpModal) closeMcpModal();
    });
  }
  bindSimpleCopyButton(copyMcpUrlBtn, mcpEndpointUrlEl);
  bindSimpleCopyButton(copyMcpClaudeBtn, mcpClaudeCmdEl);
  bindSimpleCopyButton(copyMcpCursorBtn, mcpCursorJsonEl);

  // ---- Interactive API Builder Modal (CloudConvert-style) ----
  const apiBuilderModalBtn = document.getElementById("api-builder-modal-btn");
  const apiBuilderModal = document.getElementById("api-builder-modal");
  const closeApiBuilderModalBtn = document.getElementById("close-api-builder-modal");
  const apiBuilderUrl = document.getElementById("api-builder-url");
  const apiBuilderFormat = document.getElementById("api-builder-format");
  const apiBuilderStripImages = document.getElementById("api-builder-strip-images");
  const apiBuilderStripLinks = document.getElementById("api-builder-strip-links");
  const apiBuilderIncludeYaml = document.getElementById("api-builder-include-yaml");
  const apiBuilderCurl = document.getElementById("api-builder-curl");
  const apiBuilderPython = document.getElementById("api-builder-python");
  const apiBuilderJs = document.getElementById("api-builder-js");
  const copyApiCurlBtn = document.getElementById("copy-api-curl-btn");
  const copyApiPythonBtn = document.getElementById("copy-api-python-btn");
  const copyApiJsBtn = document.getElementById("copy-api-js-btn");

  function updateApiBuilderSnippets() {
    const endpoint = `${getSiteUrl()}/api/convert`;
    const payload = {
      url: (apiBuilderUrl && apiBuilderUrl.value.trim()) || "https://en.wikipedia.org/wiki/Markdown",
      format: (apiBuilderFormat && apiBuilderFormat.value) || "markdown",
      strip_images: Boolean(apiBuilderStripImages && apiBuilderStripImages.checked),
      strip_links: Boolean(apiBuilderStripLinks && apiBuilderStripLinks.checked),
      include_yaml: Boolean(apiBuilderIncludeYaml && apiBuilderIncludeYaml.checked),
    };
    const jsonCompact = JSON.stringify(payload);
    const jsonPretty = JSON.stringify(payload, null, 2);

    if (apiBuilderCurl) {
      apiBuilderCurl.textContent = `curl -X POST "${endpoint}" \\\n  -H "Content-Type: application/json" \\\n  -d '${jsonCompact}'`;
    }
    if (apiBuilderPython) {
      apiBuilderPython.textContent = `import httpx\n\npayload = ${jsonPretty
        .replace(/: true/g, ": True")
        .replace(/: false/g, ": False")}\nresp = httpx.post("${endpoint}", json=payload, timeout=30)\nprint(resp.json())`;
    }
    if (apiBuilderJs) {
      apiBuilderJs.textContent = `const resp = await fetch("${endpoint}", {\n  method: "POST",\n  headers: { "Content-Type": "application/json" },\n  body: JSON.stringify(${jsonPretty.replace(/\n/g, "\n  ")}),\n});\nconst data = await resp.json();\nconsole.log(data);`;
    }
  }

  function openApiBuilderModal() {
    if (!apiBuilderModal) return;
    if (apiBuilderUrl && urlInput && urlInput.value.trim()) {
      apiBuilderUrl.value = urlInput.value.trim();
    }
    if (apiBuilderStripImages && singleStripImages) apiBuilderStripImages.checked = singleStripImages.checked;
    if (apiBuilderStripLinks && singleStripLinks) apiBuilderStripLinks.checked = singleStripLinks.checked;
    if (apiBuilderIncludeYaml && singleIncludeFrontmatter) apiBuilderIncludeYaml.checked = singleIncludeFrontmatter.checked;
    updateApiBuilderSnippets();
    apiBuilderModal.classList.remove("hidden");
  }

  function closeApiBuilderModal() {
    if (apiBuilderModal) apiBuilderModal.classList.add("hidden");
  }

  if (apiBuilderModalBtn) apiBuilderModalBtn.addEventListener("click", openApiBuilderModal);
  if (closeApiBuilderModalBtn) closeApiBuilderModalBtn.addEventListener("click", closeApiBuilderModal);
  if (apiBuilderModal) {
    apiBuilderModal.addEventListener("click", (event) => {
      if (event.target === apiBuilderModal) closeApiBuilderModal();
    });
  }
  [apiBuilderUrl, apiBuilderFormat, apiBuilderStripImages, apiBuilderStripLinks, apiBuilderIncludeYaml].forEach((el) => {
    if (el) {
      el.addEventListener("input", updateApiBuilderSnippets);
      el.addEventListener("change", updateApiBuilderSnippets);
    }
  });
  bindSimpleCopyButton(copyApiCurlBtn, apiBuilderCurl);
  bindSimpleCopyButton(copyApiPythonBtn, apiBuilderPython);
  bindSimpleCopyButton(copyApiJsBtn, apiBuilderJs);

  const bookmarkletClickToast = document.getElementById("bookmarklet-click-toast");
  let bookmarkletToastTimeout = null;

  function openBookmarkletModal() {
    const origin = window.location.origin;
    const pattern = `${origin}/?url=https://example.com`;
    const jsHref = `javascript:window.open('${origin}/?url='+encodeURIComponent(location.href),'_blank')`;
    bookmarkletPatternEl.textContent = pattern;
    bookmarkletDragLink.setAttribute("href", jsHref);
    if (bookmarkletClickToast) {
      bookmarkletClickToast.classList.add("hidden");
    }
    bookmarkletModal.classList.remove("hidden");
  }

  function closeBookmarkletModal() {
    if (bookmarkletToastTimeout) {
      clearTimeout(bookmarkletToastTimeout);
      bookmarkletToastTimeout = null;
    }
    if (bookmarkletClickToast) {
      bookmarkletClickToast.classList.add("hidden");
    }
    bookmarkletModal.classList.add("hidden");
  }

  bookmarkletDragLink.addEventListener("click", (event) => {
    event.preventDefault();
    if (!bookmarkletClickToast) return;
    bookmarkletClickToast.classList.remove("hidden");
    if (bookmarkletToastTimeout) clearTimeout(bookmarkletToastTimeout);
    bookmarkletToastTimeout = setTimeout(() => {
      bookmarkletClickToast.classList.add("hidden");
    }, 3500);
  });

  bookmarkletBtn.addEventListener("click", openBookmarkletModal);
  closeBookmarkletModalBtn.addEventListener("click", closeBookmarkletModal);
  bookmarkletModal.addEventListener("click", (event) => {
    if (event.target === bookmarkletModal) closeBookmarkletModal();
  });

  copyPatternBtn.addEventListener("click", async () => {
    const text = bookmarkletPatternEl.textContent || "";
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      copyPatternLabel.textContent = "Copied!";
      setTimeout(() => {
        copyPatternLabel.textContent = "Copy";
      }, 1500);
    } catch {
      // Ignore clipboard permission failure
    }
  });

  function openRagModal(mode) {
    ragExportMode = mode;
    ragExportError.classList.add("hidden");
    ragExportError.textContent = "";
    ragModal.classList.remove("hidden");
  }

  function closeRagModal() {
    ragModal.classList.add("hidden");
  }

  singleRagBtn.addEventListener("click", () => {
    if (!originalSingleMarkdown) return;
    openRagModal("single");
  });

  batchRagBtn.addEventListener("click", () => {
    if (!currentBatchResults.length) return;
    openRagModal("batch");
  });

  closeRagModalBtn.addEventListener("click", closeRagModal);
  cancelRagBtn.addEventListener("click", closeRagModal);
  ragModal.addEventListener("click", (event) => {
    if (event.target === ragModal) closeRagModal();
  });

  async function executeRagJsonlExport(pages, maxTokens, overlapTokens) {
    ragDownloadBtn.disabled = true;
    ragDownloadBtn.textContent = "Chunking...";
    try {
      const resp = await fetch("/api/export/rag-jsonl", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pages,
          max_tokens: maxTokens,
          overlap_tokens: overlapTokens,
        }),
      });
      if (!resp.ok) {
        const data = await resp.json().catch(() => ({}));
        ragExportError.textContent = data.error || `RAG export failed (HTTP ${resp.status}).`;
        ragExportError.classList.remove("hidden");
        return;
      }
      const blob = await resp.blob();
      triggerBlobDownload(blob, "rag-chunks.jsonl");
      closeRagModal();
    } catch {
      ragExportError.textContent = "Could not reach the backend server for RAG JSONL export.";
      ragExportError.classList.remove("hidden");
    } finally {
      ragDownloadBtn.disabled = false;
      ragDownloadBtn.textContent = "Download .jsonl";
    }
  }

  ragExportForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    ragExportError.classList.add("hidden");
    ragExportError.textContent = "";

    if (ragExportMode !== "single") {
      await flushPendingBatchCleaning();
    }

    let pages = [];
    if (ragExportMode === "single") {
      const bodyMd = stripMarkdown(originalSingleMarkdown, {
        stripImages: Boolean(singleStripImages.checked),
        stripLinks: Boolean(singleStripLinks.checked),
      });
      if (bodyMd) {
        pages = [{ url: originalSingleUrl, title: currentTitle, markdown: bodyMd }];
      }
    } else {
      const sourceItems = currentBatchExportItems.length ? currentBatchExportItems : currentBatchResults;
      pages = sourceItems
        .filter((item) => item.status === "success" && item.markdown)
        .map((item) => ({
          url: item.final_url || item.url || "",
          title: item.title || item.url || "",
          markdown: item.markdown || "",
        }));
    }

    if (!pages.length) {
      ragExportError.textContent = "No converted Markdown pages available to export.";
      ragExportError.classList.remove("hidden");
      return;
    }

    const maxTokens = Number(ragMaxTokens.value);
    const overlapTokens = Number(ragOverlapTokens.value);

    requireEmailUnlock(() => executeRagJsonlExport(pages, maxTokens, overlapTokens));
    if (!isEmailUnlocked()) {
      closeRagModal();
    }
  });

  emailGateForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const email = (emailGateInput.value || "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      emailGateError.textContent = "Please enter a valid email address.";
      emailGateError.classList.remove("hidden");
      emailGateInput.focus();
      return;
    }

    const submitSource = emailGateSource || "url-to-markdown-bulk-export";
    const defaultSubmitLabel =
      submitSource === "url-to-markdown-promo-banner" ? "Subscribe Free" : "Unlock & Download";

    emailGateError.classList.add("hidden");
    emailGateError.textContent = "";
    emailGateSubmitBtn.disabled = true;
    emailGateSubmitBtn.textContent =
      submitSource === "url-to-markdown-promo-banner" ? "Subscribing..." : "Unlocking...";

    try {
      if (EMAIL_WEBHOOK_URL && EMAIL_WEBHOOK_URL.trim()) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 5000);
        try {
          await fetch(EMAIL_WEBHOOK_URL.trim(), {
            method: "POST",
            redirect: "follow",
            headers: {
              "Content-Type": "text/plain;charset=utf-8",
            },
            body: JSON.stringify({
              email,
              source: submitSource,
            }),
            signal: controller.signal,
          });
        } catch {
          // Unlock & export even if the webhook request fails or times out
        } finally {
          clearTimeout(timeoutId);
        }
      }

      try {
        localStorage.setItem(EMAIL_UNLOCK_STORAGE, "true");
      } catch {
        // Ignore storage write failure
      }

      const action = pendingExportAction;
      if (submitSource === "url-to-markdown-promo-banner") {
        if (promoCtaLabel) {
          promoCtaLabel.textContent = "Subscribed!";
          setTimeout(() => {
            promoCtaLabel.textContent = "Subscribe Free";
          }, 3000);
        }
        emailGateSubmitBtn.classList.add("hidden");
        if (emailGateSuccess) {
          emailGateSuccess.classList.remove("hidden");
        }
        emailSuccessCloseTimer = setTimeout(() => {
          closeEmailGateModal({ clearPending: true });
        }, 1400);
      } else {
        closeEmailGateModal({ clearPending: true });
        if (action) {
          await action();
        }
      }
    } finally {
      emailGateSubmitBtn.disabled = false;
      emailGateSubmitBtn.textContent = defaultSubmitLabel;
    }
  });

  async function fetchBatchExport(endpoint) {
    await flushPendingBatchCleaning();
    const includeFrontmatter = Boolean(batchIncludeFrontmatter.checked);
    const resp = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        results: currentBatchExportItems.length ? currentBatchExportItems : currentBatchResults,
        include_frontmatter: includeFrontmatter,
      }),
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
      const textToCopy = applyCopyPromptPreset(combinedText);
      const copied = await copyTextWithFallback(textToCopy);
      if (!copied) {
        showBatchError("Could not copy combined Markdown to clipboard.");
        return;
      }
      copyCombinedLabel.textContent = "Copied!";
      if (batchCopyTimeout) clearTimeout(batchCopyTimeout);
      batchCopyTimeout = setTimeout(() => {
        copyCombinedLabel.textContent = "Copy Combined Markdown";
      }, 2000);
    } catch (err) {
      showBatchError(err.message || "Could not copy combined Markdown to clipboard.");
    }
  });

  async function triggerCombinedDownload() {
    if (!currentBatchResults.length) return;
    hideBatchError();
    try {
      const resp = await fetchBatchExport("/api/batch/export/markdown");
      const blob = await resp.blob();
      triggerBlobDownload(blob, "batch-markdown.md");
    } catch (err) {
      showBatchError(err.message || "Could not download combined .md file.");
    }
  }

  async function triggerZipDownload() {
    if (!currentBatchResults.length) return;
    hideBatchError();
    try {
      const resp = await fetchBatchExport("/api/batch/export/zip");
      const blob = await resp.blob();
      triggerBlobDownload(blob, "batch-markdown.zip");
    } catch (err) {
      showBatchError(err.message || "Could not download .zip archive.");
    }
  }

  downloadCombinedBtn.addEventListener("click", () => {
    if (!currentBatchResults.length) return;
    requireEmailUnlock(triggerCombinedDownload);
  });

  downloadZipBtn.addEventListener("click", () => {
    if (!currentBatchResults.length) return;
    requireEmailUnlock(triggerZipDownload);
  });

  async function copyTextWithFallback(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        // Fall back to execCommand when Clipboard API is blocked
      }
    }
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.top = "-9999px";
    ta.style.left = "-9999px";
    document.body.appendChild(ta);
    ta.select();
    let copied = false;
    try {
      copied = document.execCommand("copy");
    } catch {
      copied = false;
    }
    document.body.removeChild(ta);
    return copied;
  }

  function getSiteUrl() {
    return window.location.origin && window.location.origin !== "null"
      ? window.location.origin
      : "https://url-to-markdown-ten.vercel.app";
  }

  function getSingleShareLabel() {
    if (currentRawTitle) return currentRawTitle;
    try {
      return new URL(originalSingleUrl).hostname || "this webpage";
    } catch {
      return "this webpage";
    }
  }

  function bindShareSavingsButton(button, getSnippet) {
    if (!button) return;
    const shareIcon = button.querySelector("[data-share-icon]");
    const checkIcon = button.querySelector("[data-check-icon]");
    const labelEl = button.querySelector("[data-share-label]");
    let resetTimer = null;

    button.addEventListener("click", async () => {
      const snippet = getSnippet();
      if (!snippet) return;
      const ok = await copyTextWithFallback(snippet);
      if (!ok) return;

      if (shareIcon) shareIcon.classList.add("hidden");
      if (checkIcon) checkIcon.classList.remove("hidden");
      if (labelEl) labelEl.textContent = "Copied!";
      if (resetTimer) clearTimeout(resetTimer);
      resetTimer = setTimeout(() => {
        if (shareIcon) shareIcon.classList.remove("hidden");
        if (checkIcon) checkIcon.classList.add("hidden");
        if (labelEl) labelEl.textContent = "Share Savings";
      }, 2000);
    });
  }

  bindShareSavingsButton(shareSingleSavingsBtn, () => {
    const label = getSingleShareLabel();
    return `Cleaned "${label}" into LLM-ready Markdown and cut tokens by ${currentSingleSavingsPct}% using ${getSiteUrl()}`;
  });

  bindShareSavingsButton(shareBatchSavingsBtn, () => {
    if (currentBatchSucceeded <= 0) return "";
    return `Cleaned ${currentBatchSucceeded} webpages into LLM-ready Markdown and cut tokens by ${currentBatchSavingsPct}% using ${getSiteUrl()}`;
  });

  function initApp() {
    const params = new URLSearchParams(window.location.search);
    const rawParamUrl = params.get("url");
    const targetUrl = rawParamUrl ? rawParamUrl.trim() : "";

    updateBatchCounter();
    renderHistoryList();

    if (targetUrl) {
      setAppMode("single");
      urlInput.value = targetUrl;
      convertUrl(targetUrl);
    }
  }

  initApp();
})();
