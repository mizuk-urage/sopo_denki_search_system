@echo off
setlocal
cd /d "%~dp0"
set "SOPO_NODE=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe"
if not exist "%SOPO_NODE%" set "SOPO_NODE=%ProgramFiles%\nodejs\node.exe"
if not exist "%SOPO_NODE%" set "SOPO_NODE=%LOCALAPPDATA%\Programs\nodejs\node.exe"
if not exist "%SOPO_NODE%" set "SOPO_NODE=%USERPROFILE%\.volta\bin\node.exe"
if not exist "%SOPO_NODE%" set "SOPO_NODE="
if not defined SOPO_NODE for %%N in (node.exe) do set "SOPO_NODE=%%~$PATH:N"
if not defined SOPO_NODE goto missing
"%SOPO_NODE%" -e "process.exit(Number(process.versions.node.split('.')[0])>=22?0:1)" >nul 2>&1
if errorlevel 1 goto missing
echo Set a new upload password (6+ characters, long passphrase recommended). Input is hidden.
echo Publish publish-key.json in the app repository after success.
powershell.exe -NoProfile -Command "$ErrorActionPreference='Stop'; $OutputEncoding=[System.Text.UTF8Encoding]::new($false); $a=Read-Host 'New password' -AsSecureString; $b=Read-Host 'Confirm password' -AsSecureString; try { @([System.Net.NetworkCredential]::new('', $a).Password, [System.Net.NetworkCredential]::new('', $b).Password) | & $env:SOPO_NODE '.\prepare-key.mjs' --rotate --password-stdin; exit $LASTEXITCODE } finally { $a.Dispose(); $b.Dispose() }"
if errorlevel 1 goto failed
echo OK. Commit and push publish-key.json.
pause
exit /b 0
:missing
echo Node.js 22.7+ is required. Check the Codex runtime or install Node.js 24 LTS.
:failed
echo FAILED. Check the message above.
pause
exit /b 1
