@echo off
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
    echo Creating Python environment...
    "%USERPROFILE%\.local\bin\uv.exe" venv --python 3.12
    "%USERPROFILE%\.local\bin\uv.exe" pip install -r requirements.txt
)
echo Starting URL-to-Clean-Markdown server at http://127.0.0.1:8000
start "" "http://127.0.0.1:8000"
".venv\Scripts\python.exe" -m uvicorn app:app --host 127.0.0.1 --port 8000
