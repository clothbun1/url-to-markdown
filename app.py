"""FastAPI backend for the URL-to-Clean-Markdown & LLM Token Estimator app."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from fastapi import FastAPI, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from batch import (
    build_combined_markdown,
    build_zip_archive,
    convert_batch,
    parse_sitemap,
)
from converter import ConversionError, convert_url_to_markdown


BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"

app = FastAPI(
    title="URL-to-Clean-Markdown & LLM Token Estimator",
    description="Convert webpages into clean Markdown and estimate LLM token usage and input costs.",
    version="1.0.0",
)

app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


class ConvertRequest(BaseModel):
    url: str


class BatchConvertRequest(BaseModel):
    urls: list[str]


class BatchExportRequest(BaseModel):
    results: list[dict[str, Any]]


@app.get("/", include_in_schema=False)
async def serve_index() -> FileResponse:
    """Serve the single-page frontend."""
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/api/health")
async def health_check() -> dict[str, str]:
    """Simple health check endpoint."""
    return {"status": "ok"}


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
    """Convert up to 50 URLs concurrently (max 5 at a time) and return per-URL & batch metrics."""
    try:
        return await convert_batch(payload.urls)
    except ConversionError as exc:
        return JSONResponse(status_code=exc.status_code, content={"error": exc.message})
    except Exception as exc:
        return JSONResponse(status_code=500, content={"error": f"Unexpected server error: {exc}"})


@app.post("/api/batch/export/markdown")
async def batch_export_markdown_endpoint(payload: BatchExportRequest):
    """Combine successful batch pages into a single LLM-ready Markdown download."""
    try:
        content = build_combined_markdown(payload.results)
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
        archive_bytes = build_zip_archive(payload.results)
        return Response(
            content=archive_bytes,
            media_type="application/zip",
            headers={"Content-Disposition": 'attachment; filename="batch-markdown.zip"'},
        )
    except ConversionError as exc:
        return JSONResponse(status_code=exc.status_code, content={"error": exc.message})
    except Exception as exc:
        return JSONResponse(status_code=500, content={"error": f"Unexpected server error: {exc}"})
