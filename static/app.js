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

    // 1. Always process "Strip all images" BEFORE "Strip all links"
    if (stripImages) {
      // Linked images: [![alt](img-url)](link-url) -> ""
      out = out.replace(
        /\[!\[(?:[^\]\\]|\\.)*\]\((?:[^()\s]+|\([^()\s]*\))+(?:\s+(?:"[^"]*"|'[^']*'))?\)\]\((?:[^()\s]+|\([^()\s]*\))+(?:\s+(?:"[^"]*"|'[^']*'))?\)/g,
        ""
      );
      // Standard images: ![alt](img-url) or ![alt](img-url "title") -> ""
      out = out.replace(
        /!\[(?:[^\]\\]|\\.)*\]\((?:[^()\s]+|\([^()\s]*\))+(?:\s+(?:"[^"]*"|'[^']*'))?\)/g,
        ""
      );
      // Reference-style images: ![alt][ref] -> ""
      out = out.replace(/!\[(?:[^\]\\]|\\.)*\]\[[^\]]*\]/g, "");
    }

    // 2. Process "Strip all links" after images
    if (stripLinks) {
      // If images were kept, unwrap linked images [![alt](img-url)](link-url) -> ![alt](img-url)
      if (!stripImages) {
        out = out.replace(
          /\[(!\[(?:[^\]\\]|\\.)*\]\((?:[^()\s]+|\([^()\s]*\))+(?:\s+(?:"[^"]*"|'[^']*'))?\))\]\((?:[^()\s]+|\([^()\s]*\))+(?:\s+(?:"[^"]*"|'[^']*'))?\)/g,
          "$1"
        );
      }
      // Standard Markdown links: [visible text](url) -> visible text (supports 1-level nested brackets, skips ![alt](url))
      out = out.replace(
        /(?<!!)\[((?:[^\[\]\\]|\\.|\[[^\[\]]*\])+)\]\((?:[^()\s]+|\([^()\s]*\))+(?:\s+(?:"[^"]*"|'[^']*'))?\)/g,
        "$1"
      );
      // Empty-text links: [](url) -> ""
      out = out.replace(
        /(?<!!)\[\]\((?:[^()\s]+|\([^()\s]*\))+(?:\s+(?:"[^"]*"|'[^']*'))?\)/g,
        ""
      );
      // Reference-style links: [visible text][ref] -> visible text
      out = out.replace(/(?<!!)\[((?:[^\]\\]|\\.)+)\]\[[^\]]*\]/g, "$1");
      // Angle-bracket autolinks: <https://...> -> ""
      out = out.replace(/<https?:\/\/[^>\s]+>/gi, "");
    }

    return out;
  }

  function stripMarkdown(markdown, { stripImages = false, stripLinks = false } = {}) {
    const raw = markdown || "";
    if (!stripImages && !stripLinks) {
      return raw;
    }

    const parts = raw.split(/(```[\s\S]*?```|~~~[\s\S]*?~~~)/g);
    const cleaned = parts
      .map((part, idx) => (idx % 2 === 1 ? part : stripMarkdownSegment(part, stripImages, stripLinks)))
      .join("");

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
  const singleStripImages = document.getElementById("single-strip-images");
  const singleStripLinks = document.getElementById("single-strip-links");
  const singleIncludeFrontmatter = document.getElementById("single-include-frontmatter");
  const singleRagBtn = document.getElementById("single-rag-btn");
  const bookmarkletBtn = document.getElementById("bookmarklet-btn");
  const urlParamProNotice = document.getElementById("url-param-pro-notice");
  const noticeUnlockProBtn = document.getElementById("notice-unlock-pro-btn");
  const dismissUrlNoticeBtn = document.getElementById("dismiss-url-notice");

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
    const includeFrontmatter = isPro && Boolean(singleIncludeFrontmatter.checked);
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
    urlParamProNotice.classList.add("hidden");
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
    urlParamProNotice.classList.add("hidden");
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

  function guardProFrontmatterClick(event) {
    if (!isPro) {
      event.preventDefault();
      event.target.checked = false;
      openProModal();
    }
  }

  singleIncludeFrontmatter.addEventListener("click", guardProFrontmatterClick);
  singleIncludeFrontmatter.addEventListener("change", () => {
    if (!isPro) {
      singleIncludeFrontmatter.checked = false;
      openProModal();
      return;
    }
    applySingleCleaning();
  });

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
  const FREE_BATCH_LIMIT = 5;
  const PRO_BATCH_LIMIT = 50;
  const PRO_KEY_STORAGE = "pro_access_key";
  const SAMPLE_BATCH_URLS = [
    "https://en.wikipedia.org/wiki/Markdown",
    "https://www.anthropic.com/engineering/building-effective-agents",
    "https://docs.python.org/3/tutorial/datastructures.html",
  ];

  const proHeaderBadge = document.getElementById("pro-header-badge");
  const freeUpgradeBanner = document.getElementById("free-upgrade-banner");
  const convertFirst5Btn = document.getElementById("convert-first-5-btn");
  const unlockProBtn = document.getElementById("unlock-pro-btn");

  const proModal = document.getElementById("pro-modal");
  const closeProModalBtn = document.getElementById("close-pro-modal");
  const proKeyForm = document.getElementById("pro-key-form");
  const proKeyInput = document.getElementById("pro-key-input");
  const activateProBtn = document.getElementById("activate-pro-btn");
  const proKeyFeedback = document.getElementById("pro-key-feedback");
  const proActiveFooter = document.getElementById("pro-active-footer");
  const deactivateProBtn = document.getElementById("deactivate-pro-btn");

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
  let proAccessKey = localStorage.getItem(PRO_KEY_STORAGE) || "";
  let isPro = false;

  function parseTextareaUrls() {
    return batchUrlsInput.value
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  }

  function syncProUI() {
    proHeaderBadge.classList.toggle("hidden", !isPro);
    proActiveFooter.classList.toggle("hidden", !isPro);
    updateBatchCounter();
  }

  function updateBatchCounter() {
    const count = parseTextareaUrls().length;
    const activeLimit = isPro ? PRO_BATCH_LIMIT : FREE_BATCH_LIMIT;
    batchUrlCounter.textContent = isPro
      ? `${count} / ${PRO_BATCH_LIMIT} Pro URLs`
      : `${count} / ${FREE_BATCH_LIMIT} Free URLs`;

    const overFree = !isPro && count > FREE_BATCH_LIMIT;
    const overPro = isPro && count > PRO_BATCH_LIMIT;

    batchUrlCounter.classList.remove(
      "bg-slate-100", "text-slate-700", "dark:bg-slate-800", "dark:text-slate-200",
      "bg-amber-100", "text-amber-800", "dark:bg-amber-950/60", "dark:text-amber-300", "ring-1", "ring-amber-300", "dark:ring-amber-700",
      "bg-rose-100", "text-rose-700", "dark:bg-rose-950/70", "dark:text-rose-300",
      "bg-indigo-50", "text-indigo-700", "dark:bg-indigo-950/60", "dark:text-indigo-300"
    );

    if (overPro) {
      batchUrlCounter.classList.add("bg-rose-100", "text-rose-700", "dark:bg-rose-950/70", "dark:text-rose-300");
    } else if (overFree) {
      batchUrlCounter.classList.add(
        "bg-amber-100", "text-amber-800", "dark:bg-amber-950/60", "dark:text-amber-300",
        "ring-1", "ring-amber-300", "dark:ring-amber-700"
      );
    } else if (isPro) {
      batchUrlCounter.classList.add("bg-indigo-50", "text-indigo-700", "dark:bg-indigo-950/60", "dark:text-indigo-300");
    } else {
      batchUrlCounter.classList.add("bg-slate-100", "text-slate-700", "dark:bg-slate-800", "dark:text-slate-200");
    }

    freeUpgradeBanner.classList.toggle("hidden", !overFree);
  }

  function showProFeedback(message, isSuccess) {
    proKeyFeedback.textContent = message;
    proKeyFeedback.classList.remove("hidden", "text-rose-600", "dark:text-rose-400", "text-emerald-600", "dark:text-emerald-400");
    proKeyFeedback.classList.add(
      isSuccess ? "text-emerald-600" : "text-rose-600",
      isSuccess ? "dark:text-emerald-400" : "dark:text-rose-400"
    );
  }

  function openProModal() {
    proKeyFeedback.classList.add("hidden");
    proKeyFeedback.textContent = "";
    proKeyInput.value = proAccessKey;
    proModal.classList.remove("hidden");
    setTimeout(() => proKeyInput.focus(), 50);
  }

  function closeProModal() {
    proModal.classList.add("hidden");
  }

  async function verifyProKey(key, { silent = false } = {}) {
    const trimmed = (key || "").trim();
    if (!trimmed) {
      if (!silent) showProFeedback("Please enter a Pro Access Key.", false);
      return false;
    }

    try {
      const resp = await fetch("/api/verify-key", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: trimmed }),
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok && data.valid) {
        proAccessKey = trimmed;
        isPro = true;
        localStorage.setItem(PRO_KEY_STORAGE, trimmed);
        syncProUI();
        return true;
      }
      if (!silent) {
        showProFeedback(data.error || "Invalid Pro Access Key.", false);
      } else {
        localStorage.removeItem(PRO_KEY_STORAGE);
        proAccessKey = "";
        isPro = false;
        syncProUI();
      }
      return false;
    } catch {
      if (!silent) {
        showProFeedback("Could not reach the backend server to verify key.", false);
      }
      return false;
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
      batchRowRefs[index] = { tokEl, savedEl, codeEl: code };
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
    const includeFrontmatter = isPro && Boolean(batchIncludeFrontmatter.checked);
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

  async function applyBatchCleaning() {
    if (!originalBatchResults.length) return;

    const stripImages = Boolean(batchStripImages.checked);
    const stripLinks = Boolean(batchStripLinks.checked);
    const includeFrontmatter = isPro && Boolean(batchIncludeFrontmatter.checked);

    const bodyItems = originalBatchResults.map((origItem) => {
      if (origItem.status !== "success") return { ...origItem };
      return {
        ...origItem,
        markdown: stripMarkdown(origItem.markdown || "", { stripImages, stripLinks }),
      };
    });

    const seq = ++batchCountSeq;
    if (!stripImages && !stripLinks && !includeFrontmatter && originalBatchSummary) {
      currentBatchExportItems = bodyItems;
      currentBatchResults = bodyItems.map((item, idx) => {
        const ref = batchRowRefs[idx];
        if (ref && item.status === "success") {
          ref.codeEl.textContent = item.markdown || "";
          ref.tokEl.textContent = `${fmtInt(item.markdown_tokens)} tokens`;
          ref.savedEl.textContent = `-${fmtInt(item.tokens_saved)} (${item.savings_percent}%)`;
        }
        return item;
      });
      renderBatchSummary(originalBatchSummary);
      return;
    }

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
              ref.codeEl.textContent = item.markdown || "";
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

      // Apply per-page YAML frontmatter to preview items and recount full displayed tokens
      currentBatchResults = bodyItems.map((item, idx) => {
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
          ref.codeEl.textContent = displayMd;
        }
        return { ...item, markdown: displayMd };
      });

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
    batchSummaryCard.classList.remove("hidden");
  }

  function processSseFrame(frame, totalUrls) {
    const lines = frame.split(/\r?\n/);
    const dataLines = [];
    for (const line of lines) {
      if (!line || line.startsWith(":")) continue;
      if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    if (!dataLines.length) return;

    const payload = JSON.parse(dataLines.join("\n"));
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
      if (batchStripImages.checked || batchStripLinks.checked || (isPro && batchIncludeFrontmatter.checked)) {
        applyBatchCleaning();
      }
    }
  }

  async function runBatchConversion({ limitToFree = false } = {}) {
    hideBatchError();
    let urls = parseTextareaUrls();
    if (!urls.length) {
      showBatchError("Please enter at least one URL (or load URLs from a sitemap) before converting.");
      return;
    }

    if (limitToFree) {
      urls = urls.slice(0, FREE_BATCH_LIMIT);
    } else if (!isPro && urls.length > FREE_BATCH_LIMIT) {
      showBatchError(
        `Free plan converts up to ${FREE_BATCH_LIMIT} URLs per batch (you have ${urls.length}). Click "Convert First 5 URLs (Free)" or "Unlock 50-URL Pro Mode" above.`
      );
      return;
    } else if (urls.length > PRO_BATCH_LIMIT) {
      showBatchError(`You entered ${urls.length} URLs. Please keep the batch to ${PRO_BATCH_LIMIT} URLs or fewer.`);
      return;
    }

    originalBatchResults = [];
    originalBatchSummary = null;
    currentBatchExportItems = [];
    currentBatchResults = [];
    batchRowRefs = [];
    batchResultsList.innerHTML = "";
    batchSummaryCard.classList.add("hidden");
    copyCombinedBtn.disabled = true;
    downloadCombinedBtn.disabled = true;
    downloadZipBtn.disabled = true;
    batchRagBtn.disabled = true;
    batchResultsCount.textContent = `0 / ${urls.length} completed`;
    batchResultsSection.classList.remove("hidden");

    setBatchLoading(true, urls.length);
    try {
      const headers = { "Content-Type": "application/json" };
      if (isPro && proAccessKey) {
        headers["X-Pro-Key"] = proAccessKey;
      }

      const resp = await fetch("/api/batch/stream", {
        method: "POST",
        headers,
        body: JSON.stringify({ urls }),
      });

      if (!resp.ok || !resp.body) {
        const data = await resp.json().catch(() => ({}));
        showBatchError(data.error || `Batch conversion failed (HTTP ${resp.status}).`);
        return;
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder("utf-8");
      let buffer = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split(/\r?\n\r?\n/);
        buffer = frames.pop() || "";
        for (const frame of frames) {
          if (frame.trim()) {
            processSseFrame(frame, urls.length);
          }
        }
      }

      buffer += decoder.decode();
      if (buffer.trim()) {
        for (const frame of buffer.split(/\r?\n\r?\n/)) {
          if (frame.trim()) {
            processSseFrame(frame, urls.length);
          }
        }
      }
    } catch {
      showBatchError("Lost connection to the local backend server during batch streaming.");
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

  convertBatchBtn.addEventListener("click", () => runBatchConversion());
  convertFirst5Btn.addEventListener("click", () => runBatchConversion({ limitToFree: true }));
  batchStripImages.addEventListener("change", applyBatchCleaning);
  batchStripLinks.addEventListener("change", applyBatchCleaning);
  batchIncludeFrontmatter.addEventListener("click", guardProFrontmatterClick);
  batchIncludeFrontmatter.addEventListener("change", () => {
    if (!isPro) {
      batchIncludeFrontmatter.checked = false;
      openProModal();
      return;
    }
    applyBatchCleaning();
  });
  unlockProBtn.addEventListener("click", openProModal);
  proHeaderBadge.addEventListener("click", openProModal);
  closeProModalBtn.addEventListener("click", closeProModal);

  proModal.addEventListener("click", (event) => {
    if (event.target === proModal) closeProModal();
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      if (!proModal.classList.contains("hidden")) closeProModal();
      if (!ragModal.classList.contains("hidden")) closeRagModal();
      if (!bookmarkletModal.classList.contains("hidden")) closeBookmarkletModal();
    }
  });

  const bookmarkletClickToast = document.getElementById("bookmarklet-click-toast");
  let bookmarkletToastTimeout = null;

  function openBookmarkletModal() {
    if (!isPro) {
      openProModal();
      return;
    }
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
  noticeUnlockProBtn.addEventListener("click", openProModal);
  dismissUrlNoticeBtn.addEventListener("click", () => {
    urlParamProNotice.classList.add("hidden");
  });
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
    if (!isPro) {
      openProModal();
      return;
    }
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

  ragExportForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    ragExportError.classList.add("hidden");
    ragExportError.textContent = "";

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

    ragDownloadBtn.disabled = true;
    ragDownloadBtn.textContent = "Chunking...";
    try {
      const headers = { "Content-Type": "application/json" };
      if (isPro && proAccessKey) {
        headers["X-Pro-Key"] = proAccessKey;
      }
      const resp = await fetch("/api/export/rag-jsonl", {
        method: "POST",
        headers,
        body: JSON.stringify({
          pages,
          max_tokens: Number(ragMaxTokens.value),
          overlap_tokens: Number(ragOverlapTokens.value),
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
  });

  proKeyForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    activateProBtn.disabled = true;
    activateProBtn.textContent = "Checking...";
    const ok = await verifyProKey(proKeyInput.value, { silent: false });
    activateProBtn.disabled = false;
    activateProBtn.textContent = "Activate";
    if (ok) {
      hideBatchError();
      urlParamProNotice.classList.add("hidden");
      closeProModal();
    }
  });

  deactivateProBtn.addEventListener("click", () => {
    localStorage.removeItem(PRO_KEY_STORAGE);
    proAccessKey = "";
    isPro = false;
    singleIncludeFrontmatter.checked = false;
    batchIncludeFrontmatter.checked = false;
    syncProUI();
    applySingleCleaning();
    applyBatchCleaning();
    closeProModal();
  });

  async function fetchBatchExport(endpoint) {
    const includeFrontmatter = isPro && Boolean(batchIncludeFrontmatter.checked);
    const headers = { "Content-Type": "application/json" };
    if (isPro && proAccessKey) {
      headers["X-Pro-Key"] = proAccessKey;
    }
    const resp = await fetch(endpoint, {
      method: "POST",
      headers,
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
      : "https://url-to-markdown-noon.onrender.com";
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

  async function initApp() {
    const params = new URLSearchParams(window.location.search);
    const rawParamUrl = params.get("url");
    const targetUrl = rawParamUrl ? rawParamUrl.trim() : "";

    if (targetUrl) {
      setAppMode("single");
      urlInput.value = targetUrl;
    }

    syncProUI();
    renderHistoryList();
    if (proAccessKey) {
      await verifyProKey(proAccessKey, { silent: true });
    }

    if (targetUrl) {
      if (isPro) {
        convertUrl(targetUrl);
      } else {
        urlParamProNotice.classList.remove("hidden");
      }
    }
  }

  initApp();
})();
