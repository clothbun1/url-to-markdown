"""FastAPI backend for the URL-to-Clean-Markdown & LLM Token Estimator app."""

from __future__ import annotations

import contextlib
from pathlib import Path
from typing import Any

from fastapi import FastAPI, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from batch import (
    MAX_BATCH_URLS,
    build_combined_markdown,
    build_zip_archive,
    convert_batch,
    parse_sitemap,
    stream_batch,
    validate_batch_urls,
)
from converter import (
    LLM_PRICING,
    ConversionError,
    compute_token_metrics,
    convert_url_to_markdown,
)
from mcp_server import MCP_TOOL_NAMES, create_mcp_http_app, mcp_server
from rag import build_rag_jsonl


BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"

mcp_http_app = create_mcp_http_app()


@contextlib.asynccontextmanager
async def lifespan(_app: FastAPI):
    """Manage startup and shutdown of the mounted MCP Streamable HTTP session manager."""
    async with mcp_server.session_manager.run():
        yield


app = FastAPI(
    title="URL-to-Clean-Markdown & LLM Token Estimator",
    description="Convert webpages into clean Markdown and estimate LLM token usage and input costs.",
    version="1.0.0",
    lifespan=lifespan,
)

class RevalidatingStaticFiles(StaticFiles):
    """Ensure browsers revalidate static assets so updates apply immediately."""

    async def get_response(self, path: str, scope):
        response = await super().get_response(path, scope)
        response.headers["Cache-Control"] = "no-cache"
        return response


app.mount("/static", RevalidatingStaticFiles(directory=str(STATIC_DIR)), name="static")


class ConvertRequest(BaseModel):
    url: str


class BatchConvertRequest(BaseModel):
    urls: list[str]


class BatchExportRequest(BaseModel):
    results: list[dict[str, Any]]
    include_frontmatter: bool = False


class CountTokenItem(BaseModel):
    text: str = ""
    raw_html_tokens: int | None = None
    status: str = "success"


class CountTokensRequest(BaseModel):
    text: str = ""
    raw_html_tokens: int | None = None
    raw_char_count: int | None = None
    items: list[CountTokenItem] | None = None


class RagPageInput(BaseModel):
    url: str = ""
    title: str = ""
    markdown: str = ""


class RagExportRequest(BaseModel):
    pages: list[RagPageInput]
    max_tokens: int = 500
    overlap_tokens: int = 50


@app.get("/", include_in_schema=False)
async def serve_index() -> FileResponse:
    """Serve the single-page frontend."""
    return FileResponse(STATIC_DIR / "index.html", headers={"Cache-Control": "no-cache"})


@app.get("/api/health")
async def health_check() -> dict[str, str]:
    """Simple health check endpoint."""
    return {"status": "ok"}


@app.get("/api/mcp-info")
async def mcp_info_endpoint(request: Request) -> dict[str, Any]:
    """Return the live MCP Streamable HTTP endpoint URL and available tool names."""
    scheme = (request.headers.get("x-forwarded-proto") or request.url.scheme or "http").split(",")[0].strip()
    host = (request.headers.get("x-forwarded-host") or request.headers.get("host") or request.url.netloc).split(",")[0].strip()
    origin = f"{scheme}://{host}" if host else str(request.base_url).rstrip("/")
    return {
        "name": "url-to-markdown",
        "transport": "streamable-http",
        "endpoint": f"{origin}/mcp",
        "tools": MCP_TOOL_NAMES,
    }


@app.post("/api/convert")
async def convert_endpoint(payload: ConvertRequest):
    """Fetch a webpage, extract clean Markdown, and compute token/cost metrics."""
    try:
        result = await convert_url_to_markdown(payload.url)
    except ConversionError as exc:
        return JSONResponse(
            status_code=exc.status_code,
            content={"error": exc.message},
        )
    except Exception as exc:
        return JSONResponse(
            status_code=500,
            content={"error": f"Unexpected server error: {exc}"},
        )

    return {
        "url": result.url,
        "final_url": result.final_url,
        "title": result.title,
        "markdown": result.markdown,
        "stats": result.stats,
        "costs": result.costs,
    }


@app.post("/api/count-tokens")
async def count_tokens_endpoint(payload: CountTokensRequest):
    """Recalculate exact tiktoken counts, word/char counts, savings %, and LLM costs."""
    if payload.items is not None:
        row_metrics: list[dict[str, Any]] = []
        total_md_tokens = 0
        total_raw_tokens = 0
        total_words = 0
        total_chars = 0
        total_succeeded = 0
        total_failed = 0

        for item in payload.items:
            if item.status == "success":
                stats, _ = compute_token_metrics(item.text, raw_html_tokens=item.raw_html_tokens)
                total_succeeded += 1
                total_md_tokens += stats["markdown_tokens"]
                total_raw_tokens += stats["raw_html_tokens"]
                total_words += stats["word_count"]
                total_chars += stats["char_count"]
                row_metrics.append(stats)
            else:
                total_failed += 1
                row_metrics.append(
                    {
                        "markdown_tokens": 0,
                        "raw_html_tokens": 0,
                        "tokens_saved": 0,
                        "savings_percent": 0.0,
                        "word_count": 0,
                        "char_count": 0,
                    }
                )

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
        summary = {
            "total_urls": len(payload.items),
            "total_succeeded": total_succeeded,
            "total_failed": total_failed,
            "total_markdown_tokens": total_md_tokens,
            "total_raw_html_tokens": total_raw_tokens,
            "total_tokens_saved": total_tokens_saved,
            "savings_percent": savings_percent,
            "total_word_count": total_words,
            "total_char_count": total_chars,
            "estimated_costs": estimated_costs,
        }
        return {"items": row_metrics, "summary": summary}

    stats, costs = compute_token_metrics(
        payload.text,
        raw_html_tokens=payload.raw_html_tokens,
        raw_char_count=payload.raw_char_count,
    )
    return {"stats": stats, "costs": costs}


@app.post("/api/sitemap/parse")
async def sitemap_parse_endpoint(request: Request):
    """Parse a sitemap.xml URL or uploaded .xml file and return up to 50 webpage URLs."""
    try:
        content_type = (request.headers.get("content-type") or "").lower()
        sitemap_url: str | None = None
        xml_bytes: bytes | None = None

        if "application/json" in content_type:
            body = await request.json()
            if isinstance(body, dict):
                sitemap_url = body.get("url") or body.get("sitemap_url")
        else:
            form = await request.form()
            url_field = form.get("url") or form.get("sitemap_url")
            if isinstance(url_field, str) and url_field.strip():
                sitemap_url = url_field.strip()
            file_field = form.get("file")
            if isinstance(file_field, UploadFile) or hasattr(file_field, "read"):
                filename = (getattr(file_field, "filename", "") or "").lower()
                if filename and not filename.endswith(".xml"):
                    raise ConversionError(
                        "Please upload a valid .xml sitemap file.",
                        status_code=400,
                    )
                xml_bytes = await file_field.read()

        return await parse_sitemap(sitemap_url=sitemap_url, xml_bytes=xml_bytes)
    except ConversionError as exc:
        return JSONResponse(status_code=exc.status_code, content={"error": exc.message})
    except Exception as exc:
        return JSONResponse(status_code=500, content={"error": f"Unexpected server error: {exc}"})


@app.post("/api/batch/convert")
async def batch_convert_endpoint(payload: BatchConvertRequest):
    """Convert up to 50 URLs concurrently and return per-URL & batch metrics."""
    try:
        return await convert_batch(payload.urls, is_pro=True)
    except ConversionError as exc:
        return JSONResponse(status_code=exc.status_code, content={"error": exc.message})
    except Exception as exc:
        return JSONResponse(status_code=500, content={"error": f"Unexpected server error: {exc}"})


@app.post("/api/batch/stream")
async def batch_stream_endpoint(payload: BatchConvertRequest):
    """Stream real-time per-URL conversion progress and final summary via Server-Sent Events."""
    try:
        unique_urls = validate_batch_urls(payload.urls, is_pro=True)
    except ConversionError as exc:
        return JSONResponse(status_code=exc.status_code, content={"error": exc.message})
    except Exception as exc:
        return JSONResponse(status_code=500, content={"error": f"Unexpected server error: {exc}"})

    return StreamingResponse(
        stream_batch(unique_urls),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.post("/api/batch/export/markdown")
async def batch_export_markdown_endpoint(payload: BatchExportRequest):
    """Combine successful batch pages into a single LLM-ready Markdown download."""
    try:
        content = build_combined_markdown(
            payload.results,
            include_frontmatter=payload.include_frontmatter,
        )
        return Response(
            content=content,
            media_type="text/markdown; charset=utf-8",
            headers={"Content-Disposition": 'attachment; filename="batch-markdown.md"'},
        )
    except ConversionError as exc:
        return JSONResponse(status_code=exc.status_code, content={"error": exc.message})
    except Exception as exc:
        return JSONResponse(status_code=500, content={"error": f"Unexpected server error: {exc}"})


@app.post("/api/batch/export/zip")
async def batch_export_zip_endpoint(payload: BatchExportRequest):
    """Package successful batch pages plus _batch_summary.md into a downloadable .zip archive."""
    try:
        archive_bytes = build_zip_archive(
            payload.results,
            include_frontmatter=payload.include_frontmatter,
        )
        return Response(
            content=archive_bytes,
            media_type="application/zip",
            headers={"Content-Disposition": 'attachment; filename="batch-markdown.zip"'},
        )
    except ConversionError as exc:
        return JSONResponse(status_code=exc.status_code, content={"error": exc.message})
    except Exception as exc:
        return JSONResponse(status_code=500, content={"error": f"Unexpected server error: {exc}"})


@app.post("/api/export/rag-jsonl")
async def rag_jsonl_export_endpoint(payload: RagExportRequest):
    """Chunk 1 to 50 Markdown pages into RAG-ready JSONL."""
    try:
        jsonl_bytes = build_rag_jsonl(
            [page.model_dump() for page in payload.pages],
            max_tokens=payload.max_tokens,
            overlap_tokens=payload.overlap_tokens,
        )
        return Response(
            content=jsonl_bytes,
            media_type="application/x-ndjson",
            headers={"Content-Disposition": 'attachment; filename="rag-chunks.jsonl"'},
        )
    except ConversionError as exc:
        return JSONResponse(status_code=exc.status_code, content={"error": exc.message})
    except Exception as exc:
        return JSONResponse(status_code=500, content={"error": f"Unexpected server error: {exc}"})


# Mount Streamable HTTP MCP endpoint at /mcp (after explicit API/static routes)
app.mount("/", mcp_http_app)
