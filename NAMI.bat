@echo off
rem Double-click to start NAMI in her own window. Close the console to stop her.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\run.ps1" -App
