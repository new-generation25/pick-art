# 수집 직후 자동 판별 — PC 가 서버에 판정만 맡긴다 (specs/031 B 보충)

운영자 2026-12-05 «수집 단계에서 충분히 검증하고 피카데이터로 가져와야지», 방식 선택 «PC가 부르는 방식».

## 왜
- 판별(`/api/admin/screen`)은 운영자가 관리자 «공개 판단»을 열 때만 돈다. 수집이 끝난 직후 자동으로 돌리려면 서버가 관리자 로그인 없이 DB 에 써야 하는데,
  그러려면 Supabase service role 키(모든 표를 제한 없이 읽고 쓰는 키)를 Vercel 에 둬야 한다.
- 대신 **DB 는 PC 만 읽고 쓴다**. PC 정기 수집이 판별 대기 글을 서버에 보내 Claude 판정만 받아 오고, 저장은 PC 가 한다(`screen_review.py` 의 저장 검사 그대로).
  Vercel 에 새로 두는 값은 공유 비밀값 하나다.

## 흐름
```
정기 수집(10:00·16:00) → 대기함 정리(triage: 끝남·중복·다루지 않음 → 나머지 «판별 대기»)
  → tools/screen_remote.py: 판별 대기 글을 3건씩 POST → 판정 받음 → screen_review 저장(검사 통과분만)
  → 포스터 저장 → 승인 후보 공개 …
```
서버가 없거나(배포 전) 비밀값이 안 맞으면 PC 는 그 회차 판별을 건너뛰고 수집은 계속한다. 남은 글은 관리자 화면을 열 때 서버가, 또는 1·2회차 「판별」이 맡는다.

## 서버 경로 (frontend, 「피카 앱 개선」)
`POST /api/screen-judge`

인증: 요청 머리 `x-pica-secret` 이 서버 환경 변수 `SCREEN_SHARED_SECRET` 과 같아야 한다(시간 차 없는 비교). 변수가 없으면 503, 틀리면 401.
서버는 DB 에 쓰지 않는다. 필요하면 공개 행사(`events`, 공개 데이터)만 공개 키로 읽는다.

요청 본문(JSON, 한 번에 최대 5건):
```json
{
  "today": "2026-12-05",
  "reject_examples": [{"title": "…", "text": "반려: 행사 아님 — 모집은 대상 아님"}],
  "items": [{
    "id": "<raw_posts.id>",
    "source": "인스타그램",
    "source_url": "https://www.instagram.com/p/…/",
    "title": "…",
    "text": "본문 앞 1500자",
    "ai_suggestion": {"date_start": "…", "date_end": "…", "venue": "…", "region": "…", "account": "…", "role": "…", "category": "…"},
    "collected_at": "…",
    "checks": {"ended": false, "has_dates": true, "has_poster": true, "placeholder_poster": false,
               "dup_candidates": [{"id": "<events.id>", "title": "…", "start": "…", "end": "…", "venue": "…", "why": "같은 장소·기간"}]},
    "poster_b64": "<JPEG base64, 긴 변 1400px 이하. 없으면 null>"
  }]
}
```

응답 200:
```json
{
  "results": [{"id": "…", "decision": "event|reject|duplicate", "reason": "…",
               "code": "not_event|out_of_region|ended|no_poster|no_date_venue|other",
               "dup_of": "<events.id>", "title": "…", "date_start": "…", "date_end": "…",
               "venue": "…", "region": "…", "category": "…", "evidence": "…"}],
  "errors": [{"id": "…", "error": "…"}]
}
```
- `results` 의 칸은 `collector/tools/screen_review.py --save` 가 받는 것과 같다(`KEYS`, `validate`). reject 에는 code, duplicate 에는 dup_of(공개 행사 id)가 꼭 있어야 한다.
- 판별 기준은 `/api/admin/screen` 과 같은 지시문(collector/prompts/screen_review.md)이고, `reject_examples`(운영자가 최근에 반려하며 남긴 말)를 함께 넣는다.
- 한 건이 실패해도 나머지는 돌려준다(`errors`).

## PC 쪽 (collector, 「문화정보 수집」)
- `collector/tools/screen_remote.py` — 판별 대기를 `screen_review.cmd_pending` 으로 받아 3건씩 보내고 `cmd_save` 로 저장. 한 회차 최대 60건.
- 설정(collector/.env.local): `SCREEN_API_URL`(기본 https://picka.news/api/screen-judge) · `SCREEN_SHARED_SECRET`.
- `main.py`: 대기함 정리(triage) 바로 뒤에 한 단계. 실패해도 회차는 계속한다.

## 운영자가 한 번 할 일
PC 의 `collector/.env.local` 에 있는 `SCREEN_SHARED_SECRET=` 뒤의 값을 Vercel pick-art 프로젝트 › Settings › Environment Variables 에 같은 이름으로 넣는다(Production). 그다음 배포.
