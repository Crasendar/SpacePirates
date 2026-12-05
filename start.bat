@echo off
cd /d "%~dp0"
echo SpacePirates baslatiliyor: http://localhost:8000
echo Kapatmak icin bu pencereyi kapat.
start "" http://localhost:8000
python server.py 8000
