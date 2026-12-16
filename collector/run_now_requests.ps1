# 관리자 «지금 제작»·«예약 등록하기» 요청 확인 (Windows 작업 스케줄러 "pick-art 지금 요청"이 10분마다 부른다 — 운영자 2026-12-16 «10분으로»)
# 기다리는 줄이 없으면 DB 를 한 번 읽고 끝난다. 있으면 tools/now_requests.py 가 Claude 를 띄운다. 로그: collector\logs\now_requests\check.log
$ErrorActionPreference = "Continue"
Set-Location -Path $PSScriptRoot
$logDir = Join-Path $PSScriptRoot "logs\now_requests"
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$log = Join-Path $logDir "check.log"
$env:PYTHONIOENCODING = "utf-8"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$line = & python tools/now_requests.py check 2>&1 | Out-String
# 줄이 없을 때(pending 0, running 0)는 로그를 남기지 않는다 — 10분마다 쌓이지 않게
if ($line -notmatch '"pending": 0, "running": 0') { ("{0} {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm"), $line.Trim()) | Out-File -FilePath $log -Append -Encoding utf8 }
