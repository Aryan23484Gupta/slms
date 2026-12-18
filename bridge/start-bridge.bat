@echo off
REM Starts the SLMS fingerprint bridge. Put a shortcut to this file in shell:startup to run it with Windows.
cd /d "%~dp0"
:loop
node slms-fingerprint-bridge.mjs
echo Bridge stopped. Restarting in 10 seconds...
timeout /t 10 /nobreak >nul
goto loop
