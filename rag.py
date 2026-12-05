"""Smart Markdown chunking and JSONL export for RAG pipelines."""

from __future__ import annotations

import json
import re
from typing import Any

from converter import ConversionError, count_tokens

ALLOWED_MAX_TOKENS = {500, 1000, 2000}
ALLOWED_OVERLAP_TOKENS = {0, 50, 100}

_HEADING_RE = re.compile(r"^(#{1,3})\s+(.+?)\s*$")
_FENCE_RE = re.compile(r"^\s*(```|~~~)")
_SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?])\s+")


def _tok_len(text: str) -> int:
    """Return exact tiktoken token count for a text string."""
    if not text:
        return 0
    return count_tokens(text)[0]


def _split_sections_by_headings(markdown: str) -> list[tuple[str, str]]:
    """Split Markdown into (nearest_heading, section_text) pairs, ignoring fenced code blocks."""
    lines = (markdown or "").splitlines()
    sections: list[tuple[str, str]] = []
    current_heading = ""
    buffer: list[str] = []
    in_fence = False

    for line in lines:
        if _FENCE_RE.match(line):
            in_fence = not in_fence
            buffer.append(line)
            continue

        if not in_fence:
            match = _HEADING_RE.match(line)
            if match:
                prev_text = "\n".join(buffer).strip()
                if prev_text:
                    sections.append((current_heading, prev_text))
                current_heading = match.group(2).strip()
                buffer = [line]
                continue

        buffer.append(line)

    tail_text = "\n".join(buffer).strip()
    if tail_text:
        sections.append((current_heading, tail_text))

    return sections


def _split_units_preserving_fences(section_text: str) -> list[str]:
    """Split a section into paragraph units (\n\n) without splitting fenced code blocks."""
    lines = section_text.splitlines()
    units: list[str] = []
    current: list[str] = []
    in_fence = False

    for line in lines:
        if _FENCE_RE.match(line):
            in_fence = not in_fence
            current.append(line)
            continue

        if not in_fence and not line.strip():
            block = "\n".join(current).strip()
            if block:
                units.append(block)
            current = []
        else:
            current.append(line)

    tail = "\n".join(current).strip()
    if tail:
        units.append(tail)

    return units


def _split_oversized_unit(unit: str, max_tokens: int) -> list[str]:
    """Split an oversized paragraph by sentences, then by words (never cutting words in half)."""
    if _tok_len(unit) <= max_tokens:
        return [unit]

    sentences = [s.strip() for s in _SENTENCE_SPLIT_RE.split(unit) if s.strip()]
    pieces: list[str] = []
    current = ""

    for sentence in sentences:
        if _tok_len(sentence) > max_tokens:
            if current:
                pieces.append(current)
                current = ""
            # Split oversized sentence by whitespace words
            words = sentence.split()
            word_buf = ""
            for word in words:
                candidate = f"{word_buf} {word}".strip() if word_buf else word
                if _tok_len(candidate) <= max_tokens:
                    word_buf = candidate
                else:
                    if word_buf:
                        pieces.append(word_buf)
                    word_buf = word
            if word_buf:
                pieces.append(word_buf)
            continue

        candidate = f"{current} {sentence}".strip() if current else sentence
        if _tok_len(candidate) <= max_tokens:
            current = candidate
        else:
            if current:
                pieces.append(current)
            current = sentence

    if current:
        pieces.append(current)

    return pieces


def _tail_overlap_text(prev_chunk: str, overlap_tokens: int) -> str:
    """Extract up to overlap_tokens trailing words from prev_chunk without cutting words."""
    if overlap_tokens <= 0 or not prev_chunk:
        return ""
    words = prev_chunk.split()
    if not words:
        return ""

    chosen: list[str] = []
    for word in reversed(words):
        candidate = " ".join([word, *chosen])
        if _tok_len(candidate) <= overlap_tokens:
            chosen.insert(0, word)
        else:
            break
    return " ".join(chosen)


def chunk_markdown(
    markdown: str,
    max_tokens: int = 500,
    overlap_tokens: int = 50,
    fallback_heading: str = "",
) -> list[dict[str, Any]]:
    """Chunk a single page's Markdown by headings -> paragraphs -> sentences/words with overlap."""
    sections = _split_sections_by_headings(markdown)
    if not sections:
        return []

    # Expand sections into atomic units <= max_tokens while tracking nearest parent heading
    atomic_items: list[tuple[str, str]] = []
    for heading, section_text in sections:
        resolved_heading = heading or fallback_heading
        for para in _split_units_preserving_fences(section_text):
            for sub in _split_oversized_unit(para, max_tokens):
                atomic_items.append((resolved_heading, sub))

    chunks: list[dict[str, Any]] = []
    current_text = ""
    current_heading = ""
    prev_chunk_text = ""

    def _flush() -> None:
        nonlocal current_text, current_heading, prev_chunk_text
        cleaned = current_text.strip()
        if not cleaned:
            return
        chunks.append(
            {
                "heading": current_heading,
                "token_count": _tok_len(cleaned),
                "text": cleaned,
            }
        )
        prev_chunk_text = cleaned
        current_text = ""
        current_heading = ""

    for heading, unit in atomic_items:
        if not current_text:
            overlap = _tail_overlap_text(prev_chunk_text, overlap_tokens) if prev_chunk_text else ""
            if overlap:
                candidate = f"{overlap}\n\n{unit}"
                if _tok_len(candidate) <= max_tokens:
                    current_text = candidate
                    current_heading = heading
                    continue
            current_text = unit
            current_heading = heading
            continue

        # Start a new chunk when switching heading sections if current chunk already has content,
        # OR when adding the unit would exceed max_tokens.
        if heading != current_heading:
            _flush()
            overlap = _tail_overlap_text(prev_chunk_text, overlap_tokens) if prev_chunk_text else ""
            if overlap:
                candidate = f"{overlap}\n\n{unit}"
                if _tok_len(candidate) <= max_tokens:
                    current_text = candidate
                    current_heading = heading
                    continue
            current_text = unit
            current_heading = heading
            continue

        candidate = f"{current_text}\n\n{unit}"
        if _tok_len(candidate) <= max_tokens:
            current_text = candidate
        else:
            _flush()
            overlap = _tail_overlap_text(prev_chunk_text, overlap_tokens) if prev_chunk_text else ""
            if overlap:
                with_overlap = f"{overlap}\n\n{unit}"
                if _tok_len(with_overlap) <= max_tokens:
                    current_text = with_overlap
                    current_heading = heading
                    continue
            current_text = unit
            current_heading = heading

    _flush()
    return chunks


def build_rag_jsonl(
    pages: list[dict[str, Any]],
    max_tokens: int = 500,
    overlap_tokens: int = 50,
) -> bytes:
    """Validate chunk parameters, chunk all pages, and encode JSONL lines as UTF-8 bytes."""
    if max_tokens not in ALLOWED_MAX_TOKENS:
        raise ConversionError(
            f"Unsupported max_tokens={max_tokens}. Allowed values: {sorted(ALLOWED_MAX_TOKENS)}.",
            status_code=400,
        )
    if overlap_tokens not in ALLOWED_OVERLAP_TOKENS:
        raise ConversionError(
            f"Unsupported overlap_tokens={overlap_tokens}. Allowed values: {sorted(ALLOWED_OVERLAP_TOKENS)}.",
            status_code=400,
        )
    if not pages:
        raise ConversionError("Please provide at least one page to chunk.", status_code=400)
    if len(pages) > 50:
        raise ConversionError("RAG JSONL export supports at most 50 pages per request.", status_code=400)

    jsonl_lines: list[str] = []
    for page_idx, page in enumerate(pages, start=1):
        url = str(page.get("url") or "").strip()
        title = str(page.get("title") or url or f"Page {page_idx}").strip()
        markdown = str(page.get("markdown") or "").strip()
        if not markdown:
            continue

        page_chunks = chunk_markdown(
            markdown,
            max_tokens=max_tokens,
            overlap_tokens=overlap_tokens,
            fallback_heading=title,
        )
        for chunk_idx, chunk in enumerate(page_chunks, start=1):
            record = {
                "chunk_id": f"page{page_idx}-chunk{chunk_idx}",
                "source_url": url,
                "title": title,
                "heading": chunk["heading"],
                "token_count": chunk["token_count"],
                "text": chunk["text"],
            }
            jsonl_lines.append(json.dumps(record, ensure_ascii=False))

    if not jsonl_lines:
        raise ConversionError("No non-empty Markdown content was found to export.", status_code=400)

    return ("\n".join(jsonl_lines) + "\n").encode("utf-8")
