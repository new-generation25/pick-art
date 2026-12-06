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

## 포스터 장 고르기 (2026-12-05 추가)
운영자 «관람후기를 왜 메시지 보냈어?» → «둘 다 해». 인스타 대표 그림 주소(`/p/<글>/media/?size=l`)는 장 번호를 붙여도 언제나 첫 장만 준다.
첫 장이 관람후기·안내문·사진이고 포스터가 뒤 장에 있으면 엉뚱한 그림이 포스터가 된다(12/5 드리운 스튜디오: 첫 장 «마술공연 후기» 모음이 공개 행사 포스터로 들어감).

PC: `tools/ig_slides.py` 가 정기 수집 프로필 브라우저로 게시물의 사진 장을 모두 받고(최대 8장), 장이 둘 이상이면 서버에 보내 포스터 장을 고른다.
`tools/store_review_posters.py` 가 이 결과로 저장소에 올린다(한 회차 30글). 결과는 `content.ai_suggestion.poster_slide`(1부터)·`poster_pick`(checked·unchecked·none)·`poster_pick_note`.
`poster_pick=none` 이면 공개 단계(`publish_verified.find_poster`)가 첫 장으로 되돌아가지 않고 «포스터 없음»으로 둔다.

**영상(릴스) 글 (2026-12-06 추가)**: 영상 글 화면에는 본문 그림이 없어, 예전 대비책이 아래 «더 보기» 칸의 다른 글 그림을 집었다(@busan_indie 의 pandagetdummy 쇼케이스 영상 글에 〈소공연02〉 포스터가 붙음, 운영자 «포스터도 없고»). 이제 다른 글로 가는 링크 안의 그림은 읽지 않고, 본문 그림 없이 영상만 있으면 `/p/<글>/media/?size=l`(영상 표지)을 받는다. 그것도 안 되면 영상 화면을 찍는다. 12/2 이후 인스타 글 550건을 그림으로 대조해 다른 글과 같은 그림을 쓰는 줄은 반려된 4건뿐임을 확인했다.

### 서버 경로 (frontend, 「피카 앱 개선」)
`POST /api/poster-pick` — 인증은 `/api/screen-judge` 와 같다(`x-pica-secret` = `SCREEN_SHARED_SECRET`, 없으면 503, 틀리면 401). DB 에 쓰지 않는다.

요청(한 번에 1~3건):
```json
{"items": [{"id": "<raw_posts.id>", "title": "…", "text": "본문 앞 800자",
            "slides_b64": ["<JPEG base64, 긴 변 1100px 이하>", "…"]}]}
```
응답 200:
```json
{"results": [{"id": "…", "poster_index": 1, "reason": "2번째 장이 공연 포스터(제목·날짜·장소)"}], "errors": []}
```
- `poster_index` 는 0부터. 행사(공연·전시·축제) 포스터·전단처럼 행사 이름과 날짜·장소가 디자인된 장을 고른다.
- 포스터가 아닌 것: 관람후기·리뷰 모음, 공지·안내문, 캘린더만 있는 장, 사람·현장 사진, 굿즈·메뉴. 포스터 장이 하나도 없으면 `poster_index: null`.
- 포스터가 여럿이면(공연 두 개를 묶은 글 등) 글 제목에 가장 맞는 장, 같으면 앞 장.
- PC 는 서버가 없거나(404) 비밀값이 없으면(503·401) 첫 장을 쓰고 `poster_pick=unchecked` 로 남긴다.
