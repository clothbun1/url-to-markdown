"""Sitemap parsing, concurrent batch URL conversion, and .md/.zip export utilities."""

from __future__ import annotations

import asyncio
import contextlib
import hmac
import io
import json
import os
import random
import re
import time
import zipfile
from collections.abc import AsyncIterator
from datetime import date
from typing import Any
from urllib.parse import urlparse

import httpx
from lxml import etree

from converter import (
    BROWSER_HEADERS,
    LLM_PRICING,
    ConversionError,
    convert_url_to_markdown,
    validate_url,
)

FREE_BATCH_LIMIT = 5
MAX_BATCH_URLS = 50
DEFAULT_PRO_ACCESS_KEYS = "PRO-DEMO-123"
DEFAULT_GUMROAD_PRODUCT_ID = "aW16cq7s65os_3wOe8XsXQ=="
GUMROAD_VERIFY_URL = "https://api.gumroad.com/v2/licenses/verify"
GUMROAD_CACHE_TTL_SECONDS = 3600
MAX_CONCURRENCY = 4
PER_URL_TIMEOUT_SECONDS = 45.0
DOMAIN_DELAY_MIN_SECONDS = 1.5
DOMAIN_DELAY_MAX_SECONDS = 2.5
KEEP_ALIVE_INTERVAL_SECONDS = 10.0
MAX_CHILD_SITEMAPS = 30

_GUMROAD_LICENSE_CACHE: dict[tuple[str, str], float] = {}

NON_WEBPAGE_EXTENSIONS = {
    ".jpg",
    ".jpeg",
    ".png",
    ".gif",
    ".webp",
    ".svg",
    ".ico",
    ".bmp",
    ".tiff",
    ".avif",
    ".pdf",
    ".xml",
    ".xsl",
    ".xslt",
    ".zip",
    ".gz",
    ".tar",
    ".rar",
    ".7z",
    ".mp4",
    ".webm",
    ".mov",
    ".avi",
    ".mp3",
    ".wav",
    ".ogg",
    ".flac",
    ".css",
    ".js",
    ".mjs",
    ".json",
    ".woff",
    ".woff2",
    ".ttf",
    ".eot",
    ".otf",
    ".doc",
    ".docx",
    ".xls",
    ".xlsx",
    ".ppt",
    ".pptx",
    ".csv",
}


def _local_name(tag: Any) -> str:
    """Return lowercase XML tag name without namespace prefix."""
    if not isinstance(tag, str):
        return ""
    return tag.rsplit("}", 1)[-1].lower()


def _is_webpage_url(url: str) -> bool:
    """Return True if URL is valid http(s) and does not point to a non-HTML asset."""
    parsed = urlparse(url)
    if parsed.scheme.lower() not in {"http", "https"} or not parsed.netloc:
        return False
    path = parsed.path.lower()
    for ext in NON_WEBPAGE_EXTENSIONS:
        if path.endswith(ext):
            return False
    return True


def _deduplicate_urls(urls: list[str]) -> list[str]:
    """Deduplicate URLs while preserving original order."""
    seen: set[str] = set()
    unique: list[str] = []
    for raw in urls:
        cleaned = (raw or "").strip()
        if cleaned and cleaned not in seen:
            seen.add(cleaned)
            unique.append(cleaned)
    return unique


async def _fetch_xml_bytes(url: str, client: httpx.AsyncClient) -> bytes:
    """Fetch XML content from a sitemap URL with friendly error handling."""
    try:
        response = await client.get(url)
    except httpx.TimeoutException as exc:
        raise ConversionError(
            f"Timed out fetching sitemap '{url}'.",
            status_code=504,
        ) from exc
    except httpx.HTTPError as exc:
        raise ConversionError(
            f"Could not fetch sitemap '{url}': {exc}",
            status_code=502,
        ) from exc

    if response.status_code in (401, 403):
        raise ConversionError(
            f"Access blocked (HTTP {response.status_code}) when fetching sitemap '{url}'.",
            status_code=422,
        )
    if response.status_code == 404:
        raise ConversionError(
            f"Sitemap not found (HTTP 404) at '{url}'.",
            status_code=422,
        )
    if response.status_code >= 400:
        raise ConversionError(
            f"Failed to fetch sitemap '{url}' (HTTP {response.status_code}).",
            status_code=422,
        )

    if not response.content or not response.content.strip():
        raise ConversionError(f"Sitemap '{url}' is empty.", status_code=422)
    return response.content


def _parse_xml_root(xml_bytes: bytes) -> etree._Element:
    """Parse sitemap XML bytes safely without network or external entity resolution."""
    parser = etree.XMLParser(resolve_entities=False, no_network=True, recover=False)
    try:
        return etree.fromstring(xml_bytes, parser=parser)
    except etree.XMLSyntaxError as exc:
        raise ConversionError(
            f"Invalid XML sitemap format: {exc}",
            status_code=400,
        ) from exc


def _extract_locs(root: etree._Element, parent_tag: str) -> list[str]:
    """Extract stripped <loc> text from elements matching parent_tag ('url' or 'sitemap')."""
    locs: list[str] = []
    for elem in root.iter():
        if _local_name(elem.tag) == parent_tag:
            for child in elem:
                if _local_name(child.tag) == "loc" and child.text:
                    text = child.text.strip()
                    if text:
                        locs.append(text)
    return locs


async def parse_sitemap(
    sitemap_url: str | None = None,
    xml_bytes: bytes | None = None,
) -> dict[str, Any]:
    """Parse a sitemap URL or uploaded XML bytes, including 1 level of nested sitemaps."""
    if not sitemap_url and xml_bytes is None:
        raise ConversionError(
            "Please provide either a sitemap URL or upload a .xml sitemap file.",
            status_code=400,
        )

    timeout = httpx.Timeout(PER_URL_TIMEOUT_SECONDS, connect=10.0)
    async with httpx.AsyncClient(
        headers=BROWSER_HEADERS,
        follow_redirects=True,
        timeout=timeout,
    ) as client:
        if sitemap_url:
            validated_url = validate_url(sitemap_url)
            xml_bytes = await _fetch_xml_bytes(validated_url, client)

        assert xml_bytes is not None
        if not xml_bytes.strip():
            raise ConversionError("The uploaded XML file is empty.", status_code=400)

        root = _parse_xml_root(xml_bytes)
        root_name = _local_name(root.tag)

        raw_locs: list[str] = []
        child_sitemaps_fetched = 0
        child_sitemaps_failed = 0

        if root_name == "urlset":
            raw_locs = _extract_locs(root, "url")
        elif root_name == "sitemapindex":
            child_urls = _deduplicate_urls(_extract_locs(root, "sitemap"))[:MAX_CHILD_SITEMAPS]
            if not child_urls:
                raise ConversionError(
                    "The sitemap index does not contain any child sitemap <loc> entries.",
                    status_code=422,
                )

            sem = asyncio.Semaphore(MAX_CONCURRENCY)

            async def _fetch_child(child_url: str) -> list[str]:
                nonlocal child_sitemaps_fetched, child_sitemaps_failed
                async with sem:
                    try:
                        child_bytes = await asyncio.wait_for(
                            _fetch_xml_bytes(child_url, client),
                            timeout=PER_URL_TIMEOUT_SECONDS,
                        )
                        child_root = _parse_xml_root(child_bytes)
                        if _local_name(child_root.tag) == "urlset":
                            child_sitemaps_fetched += 1
                            return _extract_locs(child_root, "url")
                        child_sitemaps_failed += 1
                        return []
                    except Exception:
                        child_sitemaps_failed += 1
                        return []

            child_results = await asyncio.gather(*[_fetch_child(cu) for cu in child_urls])
            for group in child_results:
                raw_locs.extend(group)
        else:
            raise ConversionError(
                f"Unsupported XML root tag '<{root_name}>'. Expected <urlset> or <sitemapindex>.",
                status_code=400,
            )

    webpage_urls = _deduplicate_urls([u for u in raw_locs if _is_webpage_url(u)])
    if not webpage_urls:
        raise ConversionError(
            "No valid webpage URLs were found in this sitemap.",
            status_code=422,
        )

    total_found = len(webpage_urls)
    capped = total_found > MAX_BATCH_URLS
    selected_urls = webpage_urls[:MAX_BATCH_URLS]

    notes: list[str] = []
    if capped:
        notes.append(
            f"Sitemap contained {total_found} webpage URLs; capped at the first {MAX_BATCH_URLS} URLs."
        )
    if child_sitemaps_failed > 0:
        notes.append(
            f"{child_sitemaps_failed} nested child sitemap(s) could not be fetched or parsed."
        )

    return {
        "urls": selected_urls,
        "total_found": total_found,
        "returned_count": len(selected_urls),
        "capped": capped,
        "max_batch_size": MAX_BATCH_URLS,
        "child_sitemaps_fetched": child_sitemaps_fetched,
        "note": " ".join(notes) if notes else None,
    }


def get_valid_pro_keys() -> set[str]:
    """Return configured Pro access keys from PRO_ACCESS_KEYS (defaults to PRO-DEMO-123)."""
    raw = os.getenv("PRO_ACCESS_KEYS")
    if raw is None:
        raw = DEFAULT_PRO_ACCESS_KEYS
    return {k.strip() for k in raw.split(",") if k.strip()}


def is_valid_pro_key(raw_key: str | None) -> bool:
    """Validate an X-Pro-Key or submitted key against PRO_ACCESS_KEYS."""
    candidate = (raw_key or "").strip()
    if not candidate:
        return False
    return any(hmac.compare_digest(candidate, valid) for valid in get_valid_pro_keys())


def _is_gumroad_purchase_active(data: Any) -> bool:
    """Return True if Gumroad verify JSON indicates an active, non-refunded purchase."""
    if not isinstance(data, dict) or data.get("success") is not True:
        return False
    purchase = data.get("purchase")
    if not isinstance(purchase, dict):
        return False
    if purchase.get("refunded") is True:
        return False
    if purchase.get("chargebacked") is True:
        return False
    if bool(purchase.get("subscription_cancelled_at")):
        return False
    return True


async def verify_pro_key(raw_key: str | None) -> bool:
    """Verify a Pro key against PRO_ACCESS_KEYS first, then Gumroad license cache/API."""
    candidate = (raw_key or "").strip()
    if not candidate:
        return False

    if is_valid_pro_key(candidate):
        return True

    raw_product_id = os.getenv("GUMROAD_PRODUCT_ID")
    product_id = (DEFAULT_GUMROAD_PRODUCT_ID if raw_product_id is None else raw_product_id).strip()
    if not product_id:
        print("[Gumroad] Verification failed: GUMROAD_PRODUCT_ID is missing or empty.", flush=True)
        return False

    cache_key = (product_id, candidate)
    now = time.monotonic()
    expires_at = _GUMROAD_LICENSE_CACHE.get(cache_key)
    if expires_at is not None:
        if expires_at > now:
            return True
        _GUMROAD_LICENSE_CACHE.pop(cache_key, None)

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            response = await client.post(
                GUMROAD_VERIFY_URL,
                data={
                    "product_id": product_id.strip(),
                    "license_key": candidate.strip(),
                    "increment_uses_count": "false",
                },
            )
    except httpx.HTTPError as exc:
        print(f"[Gumroad] Verification HTTP request error: {exc}", flush=True)
        return False

    try:
        payload = response.json()
    except ValueError:
        print(f"[Gumroad] Verification failed (HTTP {response.status_code}): non-JSON response.", flush=True)
        return False

    if response.status_code != 200 or not isinstance(payload, dict) or payload.get("success") is not True:
        gumroad_msg = payload.get("message") if isinstance(payload, dict) else None
        print(
            f"[Gumroad] Verification failed (HTTP {response.status_code}): "
            f"message={gumroad_msg!r}",
            flush=True,
        )
        return False

    if not _is_gumroad_purchase_active(payload):
        purchase = payload.get("purchase") if isinstance(payload.get("purchase"), dict) else {}
        print(
            f"[Gumroad] License rejected (HTTP {response.status_code}): "
            f"refunded={purchase.get('refunded')!r}, "
            f"chargebacked={purchase.get('chargebacked')!r}, "
            f"subscription_cancelled_at={purchase.get('subscription_cancelled_at')!r}",
            flush=True,
        )
        return False

    _GUMROAD_LICENSE_CACHE[cache_key] = time.monotonic() + GUMROAD_CACHE_TTL_SECONDS
    return True


def validate_batch_urls(raw_urls: list[str], is_pro: bool = True) -> list[str]:
    """Validate and deduplicate a batch URL list, enforcing up to 50 URLs."""
    unique_urls = _deduplicate_urls(raw_urls)
    if not unique_urls:
        raise ConversionError("Please provide at least one URL to convert.", status_code=400)
    if len(unique_urls) > MAX_BATCH_URLS:
        raise ConversionError(
            f"Batch size exceeds the maximum limit of {MAX_BATCH_URLS} URLs (received {len(unique_urls)}).",
            status_code=400,
        )
    return unique_urls


def _failed_result(url: str, error: str) -> dict[str, Any]:
    """Build a uniform failed per-URL result object."""
    return {
        "url": url,
        "final_url": None,
        "title": None,
        "status": "failed",
        "error": error,
        "markdown": None,
        "markdown_tokens": 0,
        "raw_html_tokens": 0,
        "tokens_saved": 0,
        "savings_percent": 0.0,
        "word_count": 0,
        "char_count": 0,
    }


class _DomainThrottler:
    """Enforce per-hostname random delays (1.5s–2.5s) across concurrent batch tasks."""

    def __init__(self) -> None:
        self._locks: dict[str, asyncio.Lock] = {}
        self._last_request_at: dict[str, float] = {}

    @contextlib.asynccontextmanager
    async def throttle(self, url: str):
        """Serialize same-domain requests with a 1.5–2.5s random gap between calls."""
        domain = (urlparse(url).netloc or "").lower()
        lock = self._locks.setdefault(domain, asyncio.Lock())
        async with lock:
            last = self._last_request_at.get(domain)
            if last is not None:
                delay = random.uniform(DOMAIN_DELAY_MIN_SECONDS, DOMAIN_DELAY_MAX_SECONDS)
                wait_seconds = (last + delay) - time.monotonic()
                if wait_seconds > 0:
                    await asyncio.sleep(wait_seconds)
            try:
                yield
            finally:
                self._last_request_at[domain] = time.monotonic()


async def _convert_one_url(
    url: str,
    semaphore: asyncio.Semaphore,
    throttler: _DomainThrottler | None = None,
) -> dict[str, Any]:
    """Convert a single URL with per-domain throttling, semaphore cap, and timeout isolation."""
    ctx = throttler.throttle(url) if throttler is not None else contextlib.nullcontext()
    async with ctx:
        async with semaphore:
            try:
                res = await asyncio.wait_for(
                    convert_url_to_markdown(url),
                    timeout=PER_URL_TIMEOUT_SECONDS,
                )
                return {
                    "url": res.url,
                    "final_url": res.final_url,
                    "title": res.title,
                    "status": "success",
                    "error": None,
                    "markdown": res.markdown,
                    "markdown_tokens": res.stats["markdown_tokens"],
                    "raw_html_tokens": res.stats["raw_html_tokens"],
                    "tokens_saved": res.stats["tokens_saved"],
                    "savings_percent": res.stats["savings_percent"],
                    "word_count": res.stats["word_count"],
                    "char_count": res.stats["char_count"],
                }
            except asyncio.TimeoutError:
                return _failed_result(
                    url,
                    f"Request timed out after {int(PER_URL_TIMEOUT_SECONDS)} seconds.",
                )
            except ConversionError as exc:
                return _failed_result(url, exc.message)
            except Exception as exc:
                return _failed_result(url, f"Unexpected error: {exc}")


def _compute_batch_summary(results: list[dict[str, Any]]) -> dict[str, Any]:
    """Aggregate totals, token savings, and LLM cost estimates across batch results."""
    succeeded = [r for r in results if r["status"] == "success"]
    failed = [r for r in results if r["status"] == "failed"]

    total_md_tokens = sum(r["markdown_tokens"] for r in succeeded)
    total_raw_tokens = sum(r["raw_html_tokens"] for r in succeeded)
    total_tokens_saved = max(0, total_raw_tokens - total_md_tokens)
    savings_percent = (
        round((total_tokens_saved / total_raw_tokens) * 100, 1) if total_raw_tokens > 0 else 0.0
    )

    estimated_costs = [
        {
            "model": entry["model"],
            "provider": entry["provider"],
            "price_per_1m": entry["price_per_1m"],
            "estimated_cost_usd": (total_md_tokens / 1_000_000) * entry["price_per_1m"],
            "raw_html_cost_usd": (total_raw_tokens / 1_000_000) * entry["price_per_1m"],
        }
        for entry in LLM_PRICING
    ]

    return {
        "total_urls": len(results),
        "total_succeeded": len(succeeded),
        "total_failed": len(failed),
        "total_markdown_tokens": total_md_tokens,
        "total_raw_html_tokens": total_raw_tokens,
        "total_tokens_saved": total_tokens_saved,
        "savings_percent": savings_percent,
        "total_word_count": sum(r["word_count"] for r in succeeded),
        "total_char_count": sum(r["char_count"] for r in succeeded),
        "estimated_costs": estimated_costs,
    }


async def convert_batch(raw_urls: list[str], is_pro: bool = True) -> dict[str, Any]:
    """Convert up to 50 URLs concurrently with per-domain throttling, timeouts, and error isolation."""
    unique_urls = validate_batch_urls(raw_urls, is_pro=True)
    semaphore = asyncio.Semaphore(MAX_CONCURRENCY)
    throttler = _DomainThrottler()
    results = await asyncio.gather(*[_convert_one_url(u, semaphore, throttler) for u in unique_urls])
    summary = _compute_batch_summary(results)
    return {"results": results, "summary": summary}


async def stream_batch(unique_urls: list[str]) -> AsyncIterator[str]:
    """Yield SSE events as each URL finishes, with periodic keep-alives and a final summary."""
    total_count = len(unique_urls)
    semaphore = asyncio.Semaphore(MAX_CONCURRENCY)
    throttler = _DomainThrottler()
    queue: asyncio.Queue[tuple[int, dict[str, Any]]] = asyncio.Queue()
    ordered_results: list[dict[str, Any] | None] = [None] * total_count

    async def _worker(index: int, url: str) -> None:
        result = await _convert_one_url(url, semaphore, throttler)
        await queue.put((index, result))

    tasks = [asyncio.create_task(_worker(i, u)) for i, u in enumerate(unique_urls)]
    completed_count = 0

    try:
        while completed_count < total_count:
            try:
                idx, result = await asyncio.wait_for(
                    queue.get(),
                    timeout=KEEP_ALIVE_INTERVAL_SECONDS,
                )
            except asyncio.TimeoutError:
                yield ": keep-alive\n\n"
                continue

            ordered_results[idx] = result
            completed_count += 1
            percent = round((completed_count / total_count) * 100)
            payload = {
                "type": "progress",
                "index": idx,
                "completed_count": completed_count,
                "total_count": total_count,
                "percent": percent,
                "result": result,
            }
            yield f"event: progress\ndata: {json.dumps(payload)}\n\n"

        await asyncio.gather(*tasks, return_exceptions=True)
        final_results = [r for r in ordered_results if r is not None]
        summary = _compute_batch_summary(final_results)
        complete_payload = {
            "type": "complete",
            "completed_count": completed_count,
            "total_count": total_count,
            "summary": summary,
        }
        yield f"event: complete\ndata: {json.dumps(complete_payload)}\n\n"
    finally:
        for task in tasks:
            if not task.done():
                task.cancel()


def _slugify(text: str, fallback: str = "page") -> str:
    """Create a clean, filesystem-safe slug."""
    slug = re.sub(r"[^a-z0-9]+", "-", (text or "").lower()).strip("-")
    return slug[:60] if slug else fallback


def _url_slug(url: str, title: str | None = None) -> str:
    """Derive a clean slug from the URL path (with title/domain fallback)."""
    parsed = urlparse(url or "")
    path_part = parsed.path.strip("/")
    if path_part:
        return _slugify(path_part, fallback="page")
    if title:
        return _slugify(title, fallback="page")
    return _slugify(parsed.netloc or "page", fallback="page")


def _anchor_slug(text: str) -> str:
    """Generate a GitHub-style Markdown heading anchor."""
    cleaned = re.sub(r"[^\w\s-]", "", (text or "").lower()).strip()
    return re.sub(r"[\s]+", "-", cleaned)


def _yaml_escape(value: str) -> str:
    """Escape backslashes, newlines, and double quotes for safe double-quoted YAML strings."""
    normalized = " ".join((value or "").replace("\r", " ").replace("\n", " ").split())
    return normalized.replace("\\", "\\\\").replace('"', '\\"')


def build_page_frontmatter(title: str, source_url: str, tokens: int, scraped_date: str | None = None) -> str:
    """Build a valid Obsidian/RAG YAML frontmatter block for a single page."""
    dt = scraped_date or date.today().isoformat()
    return "\n".join(
        [
            "---",
            f'title: "{_yaml_escape(title)}"',
            f'source_url: "{_yaml_escape(source_url)}"',
            f'scraped_date: "{_yaml_escape(dt)}"',
            f"tokens: {int(tokens)}",
            "---",
        ]
    )


def build_batch_frontmatter(total_pages: int, total_tokens: int, scraped_date: str | None = None) -> str:
    """Build a valid batch-level YAML frontmatter block for combined Markdown exports."""
    dt = scraped_date or date.today().isoformat()
    title = f"Batch Export ({int(total_pages)} pages)"
    return "\n".join(
        [
            "---",
            f'title: "{_yaml_escape(title)}"',
            f'scraped_date: "{_yaml_escape(dt)}"',
            f"total_pages: {int(total_pages)}",
            f"total_tokens: {int(total_tokens)}",
            "---",
        ]
    )


def build_combined_markdown(results: list[dict[str, Any]], include_frontmatter: bool = False) -> bytes:
    """Combine successful batch pages into one Markdown file with a Table of Contents."""
    succeeded = [r for r in results if r.get("status") == "success" and r.get("markdown")]
    if not succeeded:
        raise ConversionError(
            "No successful converted pages found to export.",
            status_code=400,
        )

    toc_lines = ["# Batch Markdown Export", "", "## Table of Contents", ""]
    sections: list[str] = []

    for idx, item in enumerate(succeeded, start=1):
        title = (item.get("title") or item.get("url") or f"Page {idx}").strip()
        source_url = item.get("final_url") or item.get("url") or ""
        heading_text = f"{idx}. {title}"
        toc_lines.append(f"{idx}. [{title}](#{_anchor_slug(heading_text)}) — {source_url}")

        body = (item.get("markdown") or "").strip()
        sections.append(
            f"---\n\n## {heading_text}\n\nSource: {source_url}\n\n{body}"
        )

    combined = "\n".join(toc_lines) + "\n\n" + "\n\n".join(sections) + "\n"
    if include_frontmatter:
        total_tokens = sum(int(r.get("markdown_tokens") or 0) for r in succeeded)
        frontmatter = build_batch_frontmatter(total_pages=len(succeeded), total_tokens=total_tokens)
        combined = f"{frontmatter}\n\n{combined}"
    return combined.encode("utf-8")


def build_zip_archive(results: list[dict[str, Any]], include_frontmatter: bool = False) -> bytes:
    """Package successful pages as numbered .md files plus _batch_summary.md inside a .zip."""
    succeeded = [r for r in results if r.get("status") == "success" and r.get("markdown")]
    failed = [r for r in results if r.get("status") == "failed"]

    if not succeeded:
        raise ConversionError(
            "No successful converted pages found to export.",
            status_code=400,
        )

    buf = io.BytesIO()
    used_names: set[str] = set()
    summary_rows: list[str] = []

    with zipfile.ZipFile(buf, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        for idx, item in enumerate(succeeded, start=1):
            url = item.get("final_url") or item.get("url") or ""
            title = (item.get("title") or url or f"Page {idx}").strip()
            base_slug = _url_slug(url, title)
            filename = f"{idx:02d}-{base_slug}.md"
            while filename in used_names:
                filename = f"{idx:02d}-{base_slug}-{len(used_names)}.md"
            used_names.add(filename)

            md_tok = int(item.get("markdown_tokens") or 0)
            md_content = (item.get("markdown") or "").strip()
            if include_frontmatter:
                frontmatter = build_page_frontmatter(title=title, source_url=url, tokens=md_tok)
                file_body = f"{frontmatter}\n\n{md_content}\n"
            else:
                file_body = f"<!-- Source: {url} -->\n\n{md_content}\n"
            zf.writestr(filename, file_body.encode("utf-8"))

            raw_tok = int(item.get("raw_html_tokens") or 0)
            saved_tok = int(item.get("tokens_saved") or 0)
            safe_title = title.replace("|", "\\|")
            summary_rows.append(
                f"| `{filename}` | {safe_title} | {url} | {md_tok:,} | {raw_tok:,} | {saved_tok:,} |"
            )

        total_md = sum(int(r.get("markdown_tokens") or 0) for r in succeeded)
        total_raw = sum(int(r.get("raw_html_tokens") or 0) for r in succeeded)
        total_saved = max(0, total_raw - total_md)
        pct = round((total_saved / total_raw) * 100, 1) if total_raw > 0 else 0.0

        summary_lines = [
            "# Batch Conversion Summary",
            "",
            f"- **Total URLs processed:** {len(succeeded) + len(failed)}",
            f"- **Succeeded:** {len(succeeded)}",
            f"- **Failed:** {len(failed)}",
            f"- **Combined Markdown tokens:** {total_md:,}",
            f"- **Combined Raw HTML tokens:** {total_raw:,}",
            f"- **Total tokens saved:** {total_saved:,} ({pct}%)",
            "",
            "## Estimated Batch Input API Costs",
            "",
            "| Model | Price / 1M Tokens | Clean Markdown Cost | Raw HTML Cost |",
            "| :--- | :---: | :---: | :---: |",
        ]

        for entry in LLM_PRICING:
            md_cost = (total_md / 1_000_000) * entry["price_per_1m"]
            raw_cost = (total_raw / 1_000_000) * entry["price_per_1m"]
            summary_lines.append(
                f"| {entry['model']} | ${entry['price_per_1m']:.2f} | ${md_cost:.5f} | ${raw_cost:.5f} |"
            )

        summary_lines.extend(
            [
                "",
                "## Converted Pages",
                "",
                "| File | Page Title | Source URL | Markdown Tokens | Raw HTML Tokens | Tokens Saved |",
                "| :--- | :--- | :--- | :---: | :---: | :---: |",
                *summary_rows,
            ]
        )

        if failed:
            summary_lines.extend(["", "## Failed URLs", ""])
            for item in failed:
                err = item.get("error") or "Unknown error"
                summary_lines.append(f"- `{item.get('url')}` — {err}")

        zf.writestr("_batch_summary.md", ("\n".join(summary_lines) + "\n").encode("utf-8"))

    return buf.getvalue()
