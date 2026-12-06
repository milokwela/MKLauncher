@echo off
chcp 65001 >nul
cd /d "%~dp0"
title MKLauncher
if exist "node\node.exe" goto hasnode
echo Первый запуск: скачиваю компоненты, подожди пару минут...
powershell -NoProfile -Command "$ProgressPreference='SilentlyContinue';[Net.ServicePointManager]::SecurityProtocol='Tls12';try{Invoke-WebRequest https://nodejs.org/dist/v20.18.0/node-v20.18.0-win-x64.zip -OutFile node.zip}catch{Invoke-WebRequest https://npmmirror.com/mirrors/node/v20.18.0/node-v20.18.0-win-x64.zip -OutFile node.zip};Expand-Archive node.zip -DestinationPath . -Force;Rename-Item node-v20.18.0-win-x64 node;Remove-Item node.zip"
if exist "node\node.exe" goto hasnode
echo Не удалось скачать Node.js. Проверь интернет и запусти снова. Архив должен быть распакован.
pause
exit /b
:hasnode
set "PATH=%~dp0node;%PATH%"
if exist "node_modules\electron\dist\electron.exe" goto run
echo Устанавливаю лаунчер...
call npm install --no-audit --no-fund
if exist "node_modules\electron\dist\electron.exe" goto run
echo Пробую зеркало...
set "ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/"
rmdir /s /q node_modules
call npm install --no-audit --no-fund
if exist "node_modules\electron\dist\electron.exe" goto run
echo Не удалось установить. Проверь интернет и запусти снова.
pause
exit /b
:run
start "" "node_modules\electron\dist\electron.exe" .
