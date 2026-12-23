@echo off
rem Sets Jarvis up on the first run, then starts it.
cd /d "%~dp0"
if not exist .venv py -3 -m venv .venv || exit /b 1
.venv\Scripts\python -m pip install -q -r requirements.txt || exit /b 1
.venv\Scripts\python server.py
