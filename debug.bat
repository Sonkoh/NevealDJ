@echo off
rem Abre Neveal Debug: programa aparte con Claude, que ve y oye el show y puede cambiar el codigo.
setlocal
cd /d "%~dp0debug"
if not exist node_modules (
  echo Preparando Neveal Debug, solo la primera vez...
  call npm install || goto error
)
if not exist ..\node_modules (
  pushd .. & call npm install & popd
)
start "Neveal Debug" /min node server.mjs
exit /b 0

:error
echo.
echo No se pudo abrir Neveal Debug. Revisa el error de arriba.
pause
exit /b 1
