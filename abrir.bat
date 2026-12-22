@echo off
rem Abre Neveal 3.
rem   abrir.bat         abre la app (la compila si aun no existe)
rem   abrir.bat build   recompila y abre
rem   abrir.bat dev     modo desarrollo
setlocal
cd /d "%~dp0"
set "EXE=src-tauri\target\release\neveal3.exe"

if /i "%~1"=="dev" goto deps
if /i "%~1"=="build" goto deps
if exist "%EXE%" goto open

:deps
if not exist node_modules (
  call npm install || goto error
)
if /i "%~1"=="dev" (
  call npm run tauri dev || goto error
  exit /b 0
)
echo Compilando Neveal 3, puede tardar unos minutos...
call npm run tauri build -- --no-bundle || goto error

:open
start "" "%EXE%"
exit /b 0

:error
echo.
echo No se pudo abrir Neveal 3. Revisa el error de arriba.
pause
exit /b 1
