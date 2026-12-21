@echo off
rem Snake Battle HTML5 port - start local Node.js server and open browser
cd /d "%~dp0"
start "" http://localhost:8080/
node server.mjs
