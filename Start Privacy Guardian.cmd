@echo off
setlocal DisableDelayedExpansion
cd /d "%~dp0" || goto folder_error
echo Privacy Guardian - local helper
echo Requires Windows, Google Chrome and 64-bit Python 3.12.
if not exist "scripts\launch_windows.py" goto folder_error
if defined PG_DATABASE_FILE goto custom_setup
if defined PG_PAIRING_FILE goto custom_setup
if defined PG_NER_ENABLED goto custom_setup
set "PYLAUNCHER_ALLOW_INSTALL="
set "PYLAUNCHER_ALWAYS_INSTALL="
set "PYTHONPATH="
set "PYTHONHOME="
set "PYTHONNOUSERSITE=1"
set "PIP_REQUIRE_VIRTUALENV=1"
rem Only ask py for a version it already lists. Never request a Python install.
for %%P in (py.exe) do set "PG_LAUNCHER=%%~$PATH:P"
if not defined PG_LAUNCHER goto try_path
"%PG_LAUNCHER%" -0p 2>nul | "%SystemRoot%\System32\findstr.exe" /L /C:"3.12" >nul
if errorlevel 1 goto try_path
"%PG_LAUNCHER%" -3.12 -I -u scripts\launch_windows.py
goto checked

:try_path
rem Support Python on PATH without opening the Windows Store alias.
for %%P in (python.exe) do set "PG_PY=%%~$PATH:P"
if not defined PG_PY goto python_error
if /i not "%PG_PY:\WindowsApps\=%"=="%PG_PY%" goto python_error
"%PG_PY%" -I -u scripts\launch_windows.py

:checked
if not "%errorlevel%"=="0" goto failed
".venv\Scripts\python.exe" -m helper
if not "%errorlevel%"=="0" goto helper_error
exit /b 0

:python_error
echo Install Python 3.12 x64 with the Python launcher from python.org, then retry.
goto failed
:custom_setup
echo Custom helper variables detected. Use the manual startup for that configuration.
goto failed
:folder_error
echo Extract the complete project to a short writable local folder, then retry.
goto failed
:helper_error
echo The helper stopped. Check that port 8000 is free and retry from this folder.
:failed
echo See START_HERE.md for manual steps. Press a key to close.
pause >nul
exit /b 1
