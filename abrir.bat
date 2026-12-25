@echo off
rem Abre Neveal 3.
rem   abrir.bat         abre la app (la compila si aun no existe o si el codigo ha cambiado)
rem   abrir.bat build   recompila y abre
rem   abrir.bat dev     modo desarrollo
setlocal
cd /d "%~dp0"
rem Copia propia: "cargo build --release" deja un exe de desarrollo que busca localhost:1420.
set "BUILT=src-tauri\target\release\neveal3.exe"
set "EXE=src-tauri\target\abrir\neveal3.exe"

if /i "%~1"=="dev" goto deps
if /i "%~1"=="build" goto deps
if not exist "%EXE%" goto deps
rem Si algun archivo del codigo es mas nuevo que el programa, se actualiza antes de abrir.
powershell -NoProfile -Command "$e=(Get-Item '%EXE%').LastWriteTime; $n=Get-ChildItem src,src-tauri\src,public,index.html,package.json,vite.config.ts,src-tauri\tauri.conf.json,src-tauri\Cargo.toml -Recurse -File -ErrorAction SilentlyContinue | Where-Object { $_.LastWriteTime -gt $e } | Select-Object -First 1; if ($n) { exit 1 } else { exit 0 }"
if not errorlevel 1 goto open
echo Hay una version mas nueva de Neveal 3: se va a actualizar.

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
if not exist "src-tauri\target\abrir" mkdir "src-tauri\target\abrir"
copy /y "%BUILT%" "%EXE%" >nul 2>nul || goto inuse
rem "copy" conserva la fecha de compilacion: se pone la de ahora para saber que esta al dia.
powershell -NoProfile -Command "(Get-Item '%EXE%').LastWriteTime = Get-Date"

:open
start "" "%EXE%"
exit /b 0

:inuse
echo.
echo Neveal 3 esta abierto y no se puede actualizar. Cierralo y vuelve a ejecutar abrir.bat.
pause
exit /b 1

:error
echo.
echo No se pudo abrir Neveal 3. Revisa el error de arriba.
pause
exit /b 1
