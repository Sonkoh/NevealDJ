@echo on

REM ===== paths =====
set ROOT=%~dp0
if "%ROOT:~-1%"=="\" set ROOT=%ROOT:~0,-1%
set DIST=%ROOT%\dist
set STAGE=%DIST%\stage\app

REM ===== checks =====
where node || goto error
where npm  || goto error
where npx  || goto error

REM ===== clean =====
rmdir /s /q "%DIST%" 2>nul
mkdir "%STAGE%" || goto error

REM ===== build sound_engine =====
cd /d "%ROOT%\sound_engine" || goto error
npm run build || goto error

REM ===== build lighting_engine =====
cd /d "%ROOT%\lighting_engine" || goto error
npm run build || goto error

REM ===== build ui =====
cd /d "%ROOT%\ui" || goto error
npm install || goto error
npm run build || goto error

REM ===== stage files =====
mkdir "%STAGE%\dist"
xcopy "%ROOT%\ui\dist\*" "%STAGE%\dist\" /E /I /Y || goto error
xcopy "%ROOT%\sound_engine\*" "%STAGE%\sound_engine\" /E /I /Y || goto error
xcopy "%ROOT%\lighting_engine\*" "%STAGE%\lighting_engine\" /E /I /Y || goto error

REM ===== package =====
cd /d "%STAGE%" || goto error

if not exist node_modules\electron (
  npm install --no-save electron@39.2.6 || goto error
)

npx @electron/packager . NevealDJ ^
 --out="%DIST%" ^
 --overwrite ^
 --platform=win32 ^
 --arch=x64 ^
 --electron-version=39.2.6 || goto error

echo.
echo BUILD OK
pause
exit /b 0

:error
echo.
echo BUILD FAILED
pause
exit /b 1
