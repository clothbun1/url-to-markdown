"""Model Context Protocol (MCP) server exposing URL-to-Markdown tools over Streamable HTTP."""

from __future__ import annotations

from mcp.server import MCPServer
from mcp.server.transport_security import TransportSecuritySettings
from starlette.routing import Route

import converter
from batch import build_page_frontmatter
from rag import build_rag_jsonl

MCP_TOOL_NAMES = ["convert_url_to_markdown", "chunk_url_for_rag"]

mcp_server = MCPServer(
    name="url-to-markdown",
    title="URL to Clean Markdown",
    instructions=(
        "Convert webpages into clean, LLM-ready Markdown or tiktoken-bounded RAG JSONL chunks."
    ),
)


@mcp_server.tool()
async def convert_url_to_markdown(
    url: str,
    strip_links: bool = False,
    strip_images: bool = False,
    include_yaml: bool = False,
) -> str:
    """Fetch a webpage URL and convert it to clean, LLM-ready Markdown.

    Args:
        url: Webpage URL starting with http:// or https://.
        strip_links: Replace Markdown links with visible anchor text and drop autolinks.
        strip_images: Remove Markdown image tags (processed before link stripping).
        include_yaml: Prepend Obsidian/RAG YAML frontmatter (title, source_url, scraped_date, tokens).
    """
    try:
        result = await converter.convert_url_to_markdown(url)
    except converter.ConversionError as exc:
        raise ValueError(exc.message) from exc

    body_markdown = converter.clean_markdown_links_and_images(
        result.markdown,
        strip_images=strip_images,
        strip_links=strip_links,
    )

    output_markdown = body_markdown
    if include_yaml:
        body_tokens, _ = converter.count_tokens(body_markdown)
        frontmatter = build_page_frontmatter(
            title=result.title,
            source_url=result.final_url,
            tokens=body_tokens,
        )
        output_markdown = f"{frontmatter}\n\n{body_markdown}"

    stats, _ = converter.compute_token_metrics(
        output_markdown,
        raw_html_tokens=result.stats.get("raw_html_tokens"),
        raw_char_count=result.stats.get("raw_char_count"),
    )

    summary = (
        f"<!-- Source: {result.final_url} | Title: {result.title} | "
        f"Tokens: {stats['markdown_tokens']:,} "
        f"(Raw HTML: {stats['raw_html_tokens']:,}, "
        f"Saved: {stats['tokens_saved']:,} / {stats['savings_percent']}%) -->"
    )
    return f"{output_markdown}\n\n---\n\n{summary}"


@mcp_server.tool()
async def chunk_url_for_rag(
    url: str,
    max_tokens: int = 500,
    overlap_tokens: int = 50,
) -> str:
    """Fetch a webpage URL, convert it to clean Markdown, and split it into RAG JSONL chunks.

    Args:
        url: Webpage URL starting with http:// or https://.
        max_tokens: Maximum tokens per chunk (allowed values: 500, 1000, 2000).
        overlap_tokens: Overlapping tokens carried from the previous chunk (allowed values: 0, 50, 100).
    """
    try:
        result = await converter.convert_url_to_markdown(url)
        jsonl_bytes = build_rag_jsonl(
            [
                {
                    "url": result.final_url,
                    "title": result.title,
                    "markdown": result.markdown,
                }
            ],
            max_tokens=max_tokens,
            overlap_tokens=overlap_tokens,
        )
    except converter.ConversionError as exc:
        raise ValueError(exc.message) from exc

    return jsonl_bytes.decode("utf-8")


def create_mcp_http_app():
    """Create the stateless Streamable HTTP ASGI app mounted at /mcp for serverless hosting."""
    # Allow deployed reverse-proxy hostnames (e.g., *.vercel.app) as well as localhost,
    # and run statelessly so consecutive MCP requests work across serverless instances.
    mcp_app = mcp_server.streamable_http_app(
        streamable_http_path="/mcp",
        stateless_http=True,
        json_response=True,
        transport_security=TransportSecuritySettings(enable_dns_rebinding_protection=False),
    )
    # Also accept /mcp/ (trailing slash) without issuing a 307 redirect on POST requests.
    if mcp_app.routes and isinstance(mcp_app.routes[0], Route):
        mcp_app.routes.append(
            Route("/mcp/", endpoint=mcp_app.routes[0].endpoint),
        )
    return mcp_app
