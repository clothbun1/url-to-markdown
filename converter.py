"""Webpage fetching, clutter removal, Markdown conversion, and LLM token estimation."""

from __future__ import annotations

import asyncio
import math
import os
import re
from dataclasses import dataclass
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from typing import Any
from urllib.parse import parse_qs, quote, unquote, urljoin, urlparse

import httpx
import tiktoken
from bs4 import BeautifulSoup, Tag
from markdownify import MarkdownConverter
from readability import Document


WIKIMEDIA_USER_AGENT = (
    "URLToMarkdown/1.0 "
    "(https://url-to-markdown-noon.onrender.com; automated-markdown-converter)"
)

WIKIMEDIA_HEADERS = {
    "User-Agent": WIKIMEDIA_USER_AGENT,
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
}

BROWSER_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/134.0.0.0 Safari/537.36"
    ),
    "Accept": (
        "text/html,application/xhtml+xml,application/xml;q=0.9,"
        "image/avif,image/webp,image/apng,*/*;q=0.8"
    ),
    "Accept-Language": "en-US,en;q=0.9",
    "DNT": "1",
    "Upgrade-Insecure-Requests": "1",
    "Referer": "https://www.google.com/",
    "Sec-Fetch-Dest": "document",
    "Sec-Fetch-Mode": "navigate",
    "Sec-Fetch-Site": "cross-site",
    "Sec-Fetch-User": "?1",
}

RETRY_BROWSER_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/134.0.0.0 Safari/537.36"
    ),
    "Accept": (
        "text/html,application/xhtml+xml,application/xml;q=0.9,"
        "image/avif,image/webp,image/apng,*/*;q=0.8"
    ),
    "Accept-Language": "en-US,en;q=0.9",
    "Accept-Encoding": "gzip, deflate, br",
    "Upgrade-Insecure-Requests": "1",
    "Cache-Control": "max-age=0",
    "Sec-CH-UA": '"Chromium";v="134", "Not:A-Brand";v="24", "Google Chrome";v="134"',
    "Sec-CH-UA-Mobile": "?0",
    "Sec-CH-UA-Platform": '"Windows"',
    "Sec-Fetch-Dest": "document",
    "Sec-Fetch-Mode": "navigate",
    "Sec-Fetch-Site": "cross-site",
    "Sec-Fetch-User": "?1",
    "Referer": "https://www.google.com/",
}

CLUTTER_TAGS = {
    "script",
    "style",
    "noscript",
    "iframe",
    "svg",
    "canvas",
    "video",
    "audio",
    "form",
    "button",
    "input",
    "select",
    "textarea",
    "nav",
    "footer",
    "aside",
}

CLUTTER_PATTERN = re.compile(
    r"(^|[-_\s])("
    r"nav|navbar|navigation|menu|sidebar|side-bar|footer|cookie|consent|"
    r"popup|modal|banner|advert|ad-slot|adsense|promo|newsletter|subscribe|"
    r"social-share|share-buttons|share-tools|social-links|comments|comment-section|"
    r"related-posts|related-content|tag-list|breadcrumb|breadcrumbs|toc|table-of-contents|"
    r"editsection|catlinks|navbox|sistersitebox|jump-link|skip-link"
    r")($|[-_\s])",
    re.IGNORECASE,
)

# Input token pricing in USD per 1,000,000 tokens (standard context tiers)
LLM_PRICING = [
    {
        "model": "Gemini 2.5 Pro",
        "provider": "Google",
        "price_per_1m": 1.25,
    },
    {
        "model": "GPT-4o",
        "provider": "OpenAI",
        "price_per_1m": 2.50,
    },
    {
        "model": "Claude 3.7 Sonnet",
        "provider": "Anthropic",
        "price_per_1m": 3.00,
    },
]

_ENCODING = None


class ConversionError(Exception):
    """User-facing error raised when a URL cannot be validated, fetched, or parsed."""

    def __init__(
        self,
        message: str,
        status_code: int = 400,
        error_kind: str | None = None,
    ) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.error_kind = error_kind


@dataclass
class ConversionResult:
    """Structured output from converting a webpage URL to clean Markdown."""

    url: str
    final_url: str
    title: str
    markdown: str
    stats: dict[str, Any]
    costs: list[dict[str, Any]]


def _get_tokenizer():
    """Lazily initialize and cache the tiktoken o200k_base encoder."""
    global _ENCODING
    if _ENCODING is None:
        try:
            _ENCODING = tiktoken.get_encoding("o200k_base")
        except Exception:
            _ENCODING = False
    return _ENCODING if _ENCODING is not False else None


def count_tokens(text: str) -> tuple[int, str]:
    """Return (token_count, tokenizer_label) for the given text."""
    if not text:
        return 0, "tiktoken (o200k_base)"
    enc = _get_tokenizer()
    if enc is not None:
        return len(enc.encode(text, disallowed_special=())), "tiktoken (o200k_base)"
    # Fallback approximation (~4 chars per token) if tiktoken data cannot load
    return max(1, math.ceil(len(text) / 4)), "estimated (~4 chars/token)"


def validate_url(raw_url: str) -> str:
    """Validate and normalize the user-provided URL."""
    url = (raw_url or "").strip()
    if not url:
        raise ConversionError("Please enter a webpage URL to convert.", status_code=400)

    if any(ch.isspace() for ch in url):
        raise ConversionError(
            "The URL contains spaces. Please enter a valid webpage URL.",
            status_code=400,
        )

    parsed = urlparse(url)
    if not parsed.scheme:
        raise ConversionError(
            "Please include http:// or https:// at the start of the URL "
            "(for example, https://en.wikipedia.org/wiki/Markdown).",
            status_code=400,
        )

    if parsed.scheme.lower() not in {"http", "https"}:
        raise ConversionError(
            f"Unsupported URL scheme '{parsed.scheme}'. Only http:// and https:// URLs are supported.",
            status_code=400,
        )

    hostname = (parsed.hostname or "").strip(".")
    if not parsed.netloc or not hostname:
        raise ConversionError(
            "Please enter a valid webpage URL with a domain name (e.g., https://example.com).",
            status_code=400,
        )

    if "." not in hostname and hostname != "localhost":
        raise ConversionError(
            "Please enter a valid webpage URL with a domain name (e.g., https://example.com).",
            status_code=400,
        )

    return url


def _is_wikimedia_url(url: str) -> bool:
    """Return True if the URL targets wikipedia.org or wikimedia.org."""
    hostname = (urlparse(url).hostname or "").lower().strip(".")
    return (
        hostname == "wikipedia.org"
        or hostname.endswith(".wikipedia.org")
        or hostname == "wikimedia.org"
        or hostname.endswith(".wikimedia.org")
    )


def _build_wikipedia_rest_url(url: str) -> tuple[str, str] | None:
    """Build Wikipedia's REST v1 HTML endpoint and canonical page URL, if applicable."""
    parsed = urlparse(url)
    hostname = (parsed.hostname or "").lower().strip(".")
    if not hostname.endswith(".wikipedia.org"):
        return None

    subdomain = hostname[: -len(".wikipedia.org")]
    if subdomain.endswith(".m"):
        subdomain = subdomain[:-2]
    if not subdomain or "." in subdomain or subdomain == "www":
        return None

    if parsed.path.startswith("/wiki/"):
        raw_title = parsed.path[len("/wiki/") :].strip("/")
    elif parsed.path == "/w/index.php":
        raw_title = parse_qs(parsed.query).get("title", [""])[0].strip()
    else:
        raw_title = ""

    if not raw_title:
        return None

    encoded_title = quote(unquote(raw_title), safe=":()_-.,")
    rest_url = f"https://{subdomain}.wikipedia.org/api/rest_v1/page/html/{encoded_title}"
    canonical_url = f"https://{subdomain}.wikipedia.org/wiki/{encoded_title}"
    return rest_url, canonical_url


RETRYABLE_STATUS_CODES = {429, 503}
MAX_FETCH_RETRIES = 2
RETRY_BACKOFF_SECONDS = (2.0, 5.0)
MAX_RETRY_AFTER_SECONDS = 10.0
FETCH_TIMEOUT_SECONDS = 25.0
MIN_READABLE_CHARS = 100
FALLBACK_STRIP_TAGS = {"script", "style", "nav", "header", "footer", "aside"}


def _parse_retry_after(header_value: str | None) -> float | None:
    """Parse an HTTP Retry-After header (seconds or HTTP-date) into delay seconds."""
    raw = (header_value or "").strip()
    if not raw:
        return None
    try:
        seconds = float(raw)
        return seconds if seconds > 0 else None
    except ValueError:
        pass
    try:
        dt = parsedate_to_datetime(raw)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        delta = (dt - datetime.now(timezone.utc)).total_seconds()
        return delta if delta > 0 else None
    except Exception:
        return None


def _compute_retry_delay(attempt: int, response: httpx.Response | None = None) -> float:
    """Use Retry-After when <= 10s on HTTP 429, otherwise exponential backoff (2s, then 5s)."""
    if response is not None and response.status_code == 429:
        retry_after = _parse_retry_after(response.headers.get("retry-after"))
        if retry_after is not None and retry_after <= MAX_RETRY_AFTER_SECONDS:
            return retry_after
    idx = min(attempt, len(RETRY_BACKOFF_SECONDS) - 1)
    return RETRY_BACKOFF_SECONDS[idx]


async def _perform_get(
    url: str,
    headers: dict[str, str],
    timeout: httpx.Timeout,
) -> httpx.Response:
    """Execute an HTTP GET with automatic retries (up to 2x) on 429/503/timeouts/disconnects."""
    for attempt in range(MAX_FETCH_RETRIES + 1):
        try:
            async with httpx.AsyncClient(
                headers=headers,
                follow_redirects=True,
                timeout=timeout,
            ) as client:
                response = await client.get(url)
        except httpx.TimeoutException as exc:
            if attempt < MAX_FETCH_RETRIES:
                await asyncio.sleep(_compute_retry_delay(attempt))
                continue
            raise ConversionError(
                "The request timed out after 25 seconds. The website may be slow or unreachable.",
                status_code=504,
            ) from exc
        except httpx.TooManyRedirects as exc:
            raise ConversionError(
                "Too many redirects while trying to reach that URL.",
                status_code=502,
            ) from exc
        except (httpx.RemoteProtocolError, httpx.ReadError, httpx.CloseError) as exc:
            if attempt < MAX_FETCH_RETRIES:
                await asyncio.sleep(_compute_retry_delay(attempt))
                continue
            raise ConversionError(
                f"Connection interrupted by the remote server: {exc}",
                status_code=502,
            ) from exc
        except httpx.HTTPError as exc:
            raise ConversionError(
                f"Could not connect to the website: {exc}",
                status_code=502,
            ) from exc

        if response.status_code in RETRYABLE_STATUS_CODES and attempt < MAX_FETCH_RETRIES:
            await asyncio.sleep(_compute_retry_delay(attempt, response))
            continue

        return response

    raise ConversionError("Failed to fetch the requested URL.", status_code=502)


async def fetch_html(url: str) -> tuple[str, str]:
    """Fetch HTML from the target URL with Wikimedia compliance, retries, and 403 fallbacks."""
    timeout = httpx.Timeout(FETCH_TIMEOUT_SECONDS, connect=10.0)
    is_wikimedia = _is_wikimedia_url(url)
    initial_headers = WIKIMEDIA_HEADERS if is_wikimedia else BROWSER_HEADERS

    response = await _perform_get(url, initial_headers, timeout)
    final_url = str(response.url)

    if response.status_code == 403:
        if is_wikimedia:
            rest_info = _build_wikipedia_rest_url(url)
            if rest_info is not None:
                rest_url, canonical_url = rest_info
                response = await _perform_get(rest_url, WIKIMEDIA_HEADERS, timeout)
                final_url = canonical_url
        else:
            response = await _perform_get(url, RETRY_BROWSER_HEADERS, timeout)
            final_url = str(response.url)

    status = response.status_code
    if status in (401, 403):
        raise ConversionError(
            f"Access blocked (HTTP {status}): This website rejected the automated request "
            "or requires authentication/CAPTCHA.",
            status_code=422,
            error_kind="http_403" if status == 403 else None,
        )
    if status == 404:
        raise ConversionError(
            "Page not found (HTTP 404): Double-check that the URL exists.",
            status_code=422,
        )
    if status == 429:
        raise ConversionError(
            "Rate limited (HTTP 429): The website is temporarily blocking requests. Please try again later.",
            status_code=429,
        )
    if status == 502:
        raise ConversionError(
            "Could not reach the website (HTTP 502 Bad Gateway). The domain may not exist or the server is unreachable.",
            status_code=422,
        )
    if status >= 400:
        raise ConversionError(
            f"The website returned an error (HTTP {status} {response.reason_phrase}).",
            status_code=422,
        )

    content_type = response.headers.get("content-type", "").lower()
    if content_type and not any(
        allowed in content_type for allowed in ("text/html", "application/xhtml+xml", "text/plain")
    ):
        raise ConversionError(
            f"Unsupported content type '{content_type.split(';')[0]}'. "
            "Please enter a URL for an HTML webpage.",
            status_code=422,
        )

    html = response.text
    if not html or not html.strip():
        raise ConversionError(
            "The website returned an empty response.",
            status_code=422,
        )

    # Detect common anti-bot / JS challenge pages
    lowered = html[:4000].lower()
    if (
        "just a moment..." in lowered
        and ("cloudflare" in lowered or "cf-browser-verification" in lowered)
    ):
        raise ConversionError(
            "This website is protected by a Cloudflare anti-bot challenge and blocked automated extraction.",
            status_code=422,
        )

    return html, final_url


def _extract_code_language(el: Tag) -> str:
    """Extract programming language hint from <pre> or <code> CSS classes."""
    candidates = [el]
    code_child = el.find("code")
    if isinstance(code_child, Tag):
        candidates.append(code_child)

    for node in candidates:
        classes = node.get("class") or []
        if isinstance(classes, str):
            classes = classes.split()
        for cls in classes:
            for prefix in ("language-", "lang-", "highlight-source-"):
                if cls.startswith(prefix):
                    lang = cls[len(prefix) :].strip()
                    if lang and lang not in ("none", "text", "plain"):
                        return lang
    return ""


class CleanMarkdownConverter(MarkdownConverter):
    """Customized MarkdownConverter that preserves fenced code language hints and clean tables."""

    def convert_pre(self, el: Tag, text: str, parent_tags: set[str]) -> str:
        code_text = el.get_text()
        if not code_text.strip():
            return ""
        lang = _extract_code_language(el)
        code_text = code_text.strip("\n")
        return f"\n\n```{lang}\n{code_text}\n```\n\n"

    def convert_td(self, el: Tag, text: str, parent_tags: set[str]) -> str:
        # Collapse embedded newlines inside table cells so GFM tables stay valid
        cleaned = " ".join(text.split())
        return f" {cleaned} |"

    def convert_th(self, el: Tag, text: str, parent_tags: set[str]) -> str:
        cleaned = " ".join(text.split())
        return f" {cleaned} |"

    def convert_a(self, el: Tag, text: str, parent_tags: set[str]) -> str:
        result = super().convert_a(el, text, parent_tags)
        # Fix linked headings like "[## Title](url)" -> "## [Title](url)"
        match = re.match(r"^\[(#{1,6})\s+(.+?)\]\((.+)\)$", result.strip(), re.DOTALL)
        if match:
            hashes, label, href = match.groups()
            return f"\n\n{hashes} [{label.strip()}]({href})\n\n"
        return result


def _strip_clutter(soup: BeautifulSoup, base_url: str) -> None:
    """Remove boilerplate tags/containers and normalize links inside BeautifulSoup."""
    for tag in soup.find_all(CLUTTER_TAGS):
        tag.decompose()

    # Remove hidden elements and common clutter classes/IDs
    for tag in list(soup.find_all(True)):
        if getattr(tag, "attrs", None) is None:
            continue
        if tag.name in ("html", "body", "main", "article"):
            continue
        style = (tag.get("style") or "").replace(" ", "").lower()
        if "display:none" in style or "visibility:hidden" in style:
            tag.decompose()
            continue

        attrs_text = " ".join(
            [
                str(tag.get("id") or ""),
                " ".join(tag.get("class") or []) if isinstance(tag.get("class"), list) else str(tag.get("class") or ""),
                str(tag.get("role") or ""),
                str(tag.get("data-component") or ""),
                str(tag.get("data-testid") or ""),
            ]
        )
        if attrs_text.strip() and CLUTTER_PATTERN.search(attrs_text):
            tag.decompose()

    # Convert relative links to absolute URLs and remove empty/JS links
    for anchor in soup.find_all("a"):
        href = (anchor.get("href") or "").strip()
        if not href or href.startswith("#") or href.lower().startswith("javascript:"):
            anchor.unwrap()
            continue
        anchor["href"] = urljoin(base_url, href)

    # Remove images with data URIs or tracking pixels; keep clean alt-text or absolute src
    for img in soup.find_all("img"):
        src = (img.get("src") or "").strip()
        if not src or src.startswith("data:"):
            img.decompose()
            continue
        img["src"] = urljoin(base_url, src)


def extract_clean_markdown(html: str, final_url: str) -> tuple[str, str]:
    """Extract the main article from raw HTML and convert it to clean Markdown."""
    raw_soup = BeautifulSoup(html, "lxml")
    page_title = ""
    if raw_soup.title and raw_soup.title.string:
        page_title = " ".join(raw_soup.title.string.split())

    readability_title = ""
    article_soup = BeautifulSoup("", "lxml")
    readability_text_len = 0
    try:
        doc = Document(html)
        readability_title = (doc.short_title() or "").strip()
        article_html = doc.summary(html_partial=True)
        article_soup = BeautifulSoup(article_html, "lxml")
        _strip_clutter(article_soup, final_url)
        readability_text_len = len(article_soup.get_text(strip=True))
    except Exception:
        readability_text_len = 0

    title = readability_title or page_title or urlparse(final_url).netloc

    # Prefer semantic <article> if readability missed it (e.g., picked a sidebar widget)
    raw_article = raw_soup.find("article")
    if raw_article is not None:
        semantic_soup = BeautifulSoup(str(raw_article), "lxml")
        _strip_clutter(semantic_soup, final_url)
        semantic_len = len(semantic_soup.get_text(strip=True))
        if semantic_len >= 400 and (
            readability_text_len < 200 or readability_text_len < 0.6 * semantic_len
        ):
            article_soup = semantic_soup
            readability_text_len = semantic_len

    # BeautifulSoup fallback when readability yields empty or very short (< 100 chars) text
    if readability_text_len < MIN_READABLE_CHARS:
        fallback_node = raw_soup.find("main") or raw_soup.find("article") or raw_soup.body or raw_soup
        fallback_soup = BeautifulSoup(str(fallback_node), "lxml")
        for tag in fallback_soup.find_all(FALLBACK_STRIP_TAGS):
            tag.decompose()
        _strip_clutter(fallback_soup, final_url)
        fallback_text_len = len(fallback_soup.get_text(strip=True))
        if fallback_text_len < MIN_READABLE_CHARS:
            raise ConversionError(
                "Could not extract readable content from this webpage. "
                "The page may rely heavily on client-side JavaScript rendering.",
                status_code=422,
                error_kind="insufficient_content",
            )
        article_soup = fallback_soup

    converter = CleanMarkdownConverter(
        heading_style="ATX",
        bullets="-",
    )
    markdown = converter.convert_soup(article_soup)

    # Normalize whitespace: strip trailing spaces on lines and collapse 3+ newlines
    lines = [line.rstrip() for line in markdown.splitlines()]
    markdown = "\n".join(lines)
    markdown = re.sub(r"\n{3,}", "\n\n", markdown).strip()

    if not markdown:
        raise ConversionError(
            "Could not extract readable content from this webpage. "
            "The page may rely heavily on client-side JavaScript rendering.",
            status_code=422,
            error_kind="insufficient_content",
        )

    # Ensure the document starts with the page title heading if not already present
    if title and not re.match(r"^#\s+", markdown):
        markdown = f"# {title}\n\n{markdown}"

    return title, markdown


def _strip_markdown_segment(text: str, strip_images: bool, strip_links: bool) -> str:
    """Apply image and link stripping to a non-fenced Markdown segment."""
    out = text

    # Process image removal before link removal so linked images don't leave stray '!'
    if strip_images:
        out = re.sub(
            r"\[!\[(?:[^\]\\]|\\.)*\]\((?:[^()\s]+|\([^()\s]*\))+(?:\s+(?:\"[^\"]*\"|'[^']*'))?\)\]\((?:[^()\s]+|\([^()\s]*\))+(?:\s+(?:\"[^\"]*\"|'[^']*'))?\)",
            "",
            out,
        )
        out = re.sub(
            r"!\[(?:[^\]\\]|\\.)*\]\((?:[^()\s]+|\([^()\s]*\))+(?:\s+(?:\"[^\"]*\"|'[^']*'))?\)",
            "",
            out,
        )
        out = re.sub(r"!\[(?:[^\]\\]|\\.)*\]\[[^\]]*\]", "", out)

    if strip_links:
        if not strip_images:
            out = re.sub(
                r"\[(!\[(?:[^\]\\]|\\.)*\]\((?:[^()\s]+|\([^()\s]*\))+(?:\s+(?:\"[^\"]*\"|'[^']*'))?\))\]\((?:[^()\s]+|\([^()\s]*\))+(?:\s+(?:\"[^\"]*\"|'[^']*'))?\)",
                r"\1",
                out,
            )
        out = re.sub(
            r"(?<!!)\[((?:[^\[\]\\]|\\.|\[[^\[\]]*\])+)\]\((?:[^()\s]+|\([^()\s]*\))+(?:\s+(?:\"[^\"]*\"|'[^']*'))?\)",
            r"\1",
            out,
        )
        out = re.sub(
            r"(?<!!)\[\]\((?:[^()\s]+|\([^()\s]*\))+(?:\s+(?:\"[^\"]*\"|'[^']*'))?\)",
            "",
            out,
        )
        out = re.sub(r"(?<!!)\[((?:[^\]\\]|\\.)+)\]\[[^\]]*\]", r"\1", out)
        out = re.sub(r"<https?://[^>\s]+>", "", out, flags=re.IGNORECASE)

    return out


def clean_markdown_links_and_images(
    markdown: str,
    *,
    strip_images: bool = False,
    strip_links: bool = False,
) -> str:
    """Optionally strip images and/or links from Markdown outside fenced code blocks."""
    raw = markdown or ""
    if not strip_images and not strip_links:
        return raw

    parts = re.split(r"(```[\s\S]*?```|~~~[\s\S]*?~~~)", raw)
    cleaned = "".join(
        part if idx % 2 == 1 else _strip_markdown_segment(part, strip_images, strip_links)
        for idx, part in enumerate(parts)
    )
    lines = [line.rstrip() for line in cleaned.splitlines()]
    normalized = "\n".join(lines)
    return re.sub(r"\n{3,}", "\n\n", normalized).strip()


def compute_token_metrics(
    markdown: str,
    raw_html_tokens: int | None = None,
    raw_char_count: int | None = None,
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """Compute token counts, word/character counts, savings vs. raw HTML, and LLM costs."""
    markdown_tokens, tokenizer_label = count_tokens(markdown)
    raw_tokens = max(0, int(raw_html_tokens)) if raw_html_tokens is not None else 0

    tokens_saved = max(0, raw_tokens - markdown_tokens) if raw_tokens > 0 else 0
    savings_percent = (
        round((tokens_saved / raw_tokens) * 100, 1) if raw_tokens > 0 else 0.0
    )

    char_count = len(markdown)
    word_count = len(markdown.split())

    stats = {
        "markdown_tokens": markdown_tokens,
        "raw_html_tokens": raw_tokens,
        "tokens_saved": tokens_saved,
        "savings_percent": savings_percent,
        "word_count": word_count,
        "char_count": char_count,
        "raw_char_count": int(raw_char_count) if raw_char_count is not None else 0,
        "tokenizer": tokenizer_label,
    }

    costs = []
    for entry in LLM_PRICING:
        md_cost = (markdown_tokens / 1_000_000) * entry["price_per_1m"]
        raw_cost = (raw_tokens / 1_000_000) * entry["price_per_1m"]
        costs.append(
            {
                "model": entry["model"],
                "provider": entry["provider"],
                "price_per_1m": entry["price_per_1m"],
                "estimated_cost_usd": md_cost,
                "raw_html_cost_usd": raw_cost,
            }
        )

    return stats, costs


def build_stats_and_costs(raw_html: str, markdown: str) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """Compute token counts, character/word counts, token savings, and LLM API cost estimates."""
    raw_html_tokens, _ = count_tokens(raw_html)
    return compute_token_metrics(
        markdown,
        raw_html_tokens=raw_html_tokens,
        raw_char_count=len(raw_html),
    )


JINA_READER_BASE_URL = "https://r.jina.ai/"
JINA_TIMEOUT_SECONDS = 25.0


def _parse_jina_markdown(raw_text: str, url: str) -> tuple[str, str] | None:
    """Extract (title, markdown) from Jina Reader output if >= 100 chars of content exist."""
    text = (raw_text or "").strip()
    if not text:
        return None

    title_from_meta = ""
    body = text

    marker = "Markdown Content:"
    marker_idx = text.find(marker)
    if marker_idx != -1 and marker_idx < 1000:
        header_part = text[:marker_idx]
        title_match = re.search(r"^Title:\s*(.+)$", header_part, re.MULTILINE)
        if title_match:
            title_from_meta = " ".join(title_match.group(1).split())
        body = text[marker_idx + len(marker) :].lstrip()
    else:
        lines = text.splitlines()
        if lines and lines[0].startswith("Title:"):
            title_from_meta = " ".join(lines[0][len("Title:") :].split())
            body = "\n".join(lines[1:]).lstrip()

    lines = [line.rstrip() for line in body.splitlines()]
    body = re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()
    if len(body) < MIN_READABLE_CHARS:
        return None

    heading_match = re.search(r"^#\s+(.+)$", body, re.MULTILINE)
    title_from_heading = " ".join(heading_match.group(1).split()) if heading_match else ""
    title = title_from_heading or title_from_meta or urlparse(url).netloc

    if title and not re.match(r"^#\s+", body):
        body = f"# {title}\n\n{body}"

    return title, body


async def fetch_via_jina_reader(url: str) -> tuple[str, str] | None:
    """Fetch Markdown via Jina Reader fallback; return None on errors, 429, or short text."""
    jina_url = f"{JINA_READER_BASE_URL}{url}"
    headers = {
        "Accept": "text/plain",
        "X-Return-Format": "markdown",
    }
    api_key = (os.getenv("JINA_API_KEY") or "").strip()
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"

    timeout = httpx.Timeout(JINA_TIMEOUT_SECONDS, connect=10.0)
    try:
        async with httpx.AsyncClient(
            headers=headers,
            follow_redirects=True,
            timeout=timeout,
        ) as client:
            response = await client.get(jina_url)
    except httpx.HTTPError:
        return None

    if response.status_code != 200:
        return None

    return _parse_jina_markdown(response.text, url)


async def convert_url_to_markdown(raw_url: str) -> ConversionResult:
    """End-to-end pipeline: validate URL -> fetch HTML -> clean Markdown -> stats & costs."""
    url = validate_url(raw_url)
    raw_html = ""
    final_url = url
    try:
        raw_html, final_url = await fetch_html(url)
        title, markdown = extract_clean_markdown(raw_html, final_url)
    except ConversionError as exc:
        if exc.error_kind not in ("http_403", "insufficient_content"):
            raise
        jina_result = await fetch_via_jina_reader(url)
        if jina_result is None:
            raise
        title, markdown = jina_result

    stats, costs = build_stats_and_costs(raw_html, markdown)

    return ConversionResult(
        url=url,
        final_url=final_url,
        title=title,
        markdown=markdown,
        stats=stats,
        costs=costs,
    )
