# 예약작업 «피카 «새 행사» 주소 요청 처리 (30분마다)»

- taskId: `pick-art-url-requests`
- 일정: `15,45 * * * *` (매시 15분·45분)
- 설명: 관리자 «행사 › 새 행사»에 맡긴 주소 중 처리 시각(10:00·16:00 또는 «바로 실행»)이 지난 것을 원문에서 읽어 검증을 거쳐 공개하거나 보류 이유를 남긴다. 없으면 바로 끝
- 2026-11-29 배포 때 만들려 했으나 자동 모드 권한 판단에서 거절됨 — 운영자가 허락하면 아래 지시문 그대로 만든다.

## 지시문

피카(picka.news) 관리자 «행사 › 새 행사»에 운영자가 맡긴 원본 주소를 처리하는 예약작업이다(specs/026). 한국어로 짧게 보고한다.

1. Bash 도구로 실행한다(한 명령):
   cd /f/projects/pick-art/collector && PYTHONIOENCODING=utf-8 python tools/url_requests.py --pending
2. 첫 줄 JSON 의 "items" 가 빈 배열이면 아무것도 하지 말고, 둘째 줄(예: «주소 요청: 처리할 것 0건 · 바로 닫음 0건»)만 마지막 답으로 쓰고 바로 끝낸다. 다른 파일을 읽거나 다른 일을 하지 않는다.
3. "items" 가 있으면 F:\projects\pick-art\collector\prompts\url_requests.md 를 Read 도구로 읽고 그 지시문의 «순서» 2번부터 그대로 따른다
   (주소마다 WebFetch 로 원문을 열어 원문에 적힌 대로만 칸을 옮기고, 결정 JSON 을 F:\projects\pick-art\collector\.cache\url_requests\<첫 요청 id>.json 에 쓰고,
   cd /f/projects/pick-art/collector && PYTHONIOENCODING=utf-8 python tools/url_requests.py --save --file .cache/url_requests/<첫 요청 id>.json 로 저장).
4. 하지 않는 것: 행사를 events 에 직접 넣기, 상태를 SQL 로 바꾸기, 원문에 없는 사실 지어내기, 쉬게 한 출처(다봄·부산 공공 누리집 등) 열기, 로그인·차단 우회, 인스타그램 조작, git 커밋, 배포. 저장은 url_requests.py 로만 한다.
5. 계속할 수 없으면 요청마다 PYTHONIOENCODING=utf-8 python tools/url_requests.py --fail <요청 id> --reason "<한 줄>" 로 닫는다.
6. 마지막 답 한 줄: «주소 요청: 대상 N건 · 공개·닫음 N · 보류 N · 바로 닫음 N»
