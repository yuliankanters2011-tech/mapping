@echo off
rem ============================================================
rem  Mapping - start de kaartsoftware vanaf deze stick
rem  Dubbelklik dit bestand. Er wordt niets geinstalleerd.
rem ============================================================
cd /d "%~dp0"

if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" (
  start "" "%ProgramFiles%\Google\Chrome\Application\chrome.exe" --app="file:///%~dp0index.html"
  goto :eof
)
if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" (
  start "" "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" --app="file:///%~dp0index.html"
  goto :eof
)
if exist "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" (
  start "" "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" --app="file:///%~dp0index.html"
  goto :eof
)

rem Geen Chrome/Edge gevonden: open met de standaardbrowser
start "" "%~dp0index.html"
