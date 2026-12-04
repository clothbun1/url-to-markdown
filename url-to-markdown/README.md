# URL-to-Clean-Markdown & LLM Token Estimator

A lightweight local web application that converts any webpage URL into clean, LLM-ready Markdown and estimates token counts, token savings vs. raw HTML, and input API costs across popular LLMs.

## Features
- **Main Content Extraction**: Strips navigation bars, ads, footers, scripts, popups, and sidebars while preserving headings, lists, links, tables, and fenced code blocks.
- **LLM Token Estimator**: Counts tokens with `tiktoken` (`o200k_base`), shows words & characters, and calculates exact token savings compared to the raw HTML.
- **Input API Cost Summary**: Displays estimated input costs for **Gemini 2.5 Pro**, **GPT-4o**, and **Claude 3.7 Sonnet**.
- **Interactive Viewer**: Toggle between **Raw Markdown** and **Rendered Preview**, plus one-click **Copy Markdown** and **Download `.md`** buttons.

## How to Run (Anytime)
Double-click `start.bat` (or run it from a terminal):
```bat
start.bat
```
Or start the server manually:
```powershell
.venv\Scripts\python.exe -m uvicorn app:app --host 127.0.0.1 --port 8000
```
Then open [http://127.0.0.1:8000](http://127.0.0.1:8000) in your browser.
