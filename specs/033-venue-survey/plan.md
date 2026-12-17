# 계획: 공간 안내 설문 페이지 (033-venue-survey)

## 기술 맥락
- 화면: Next.js 16(App Router), 기존 팔레트·글꼴(`--pk-*`, `pica-display`)을 그대로 쓴다.
- DB: Supabase Postgres. RLS와 `is_admin()`을 쓰고, 익명은 security definer 함수만 실행한다.
- 시험: `node --experimental-strip-types --test`로 문항 로직을 시험한다. DB 함수는 `anon` 역할로 SQL을 실행해 시험한다.

## 헌법 확인 (.specify/memory/constitution.md)
- **I. 확인한 정보만 공개**: 공개 화면은 운영자가 `confirmed`한 답만 쓴다. 이번 범위에는 공개 화면이 없다.
- **II. 작은 무대를 같은 무게로**: 설문 답이 정렬 순서에 영향을 주지 않는다. 랜딩 FAQ에도 그렇게 적었다.
- **III. 보안·비밀값**
  - 익명 경로는 함수 두 개뿐이다.
  - 연락처는 함수가 돌려주지 않는다.
  - 토큰은 128비트 난수다.
  - 하루 횟수 제한을 둔다.
  - 끊은 링크는 막는다.
- **IV. AI 최소 개입**: 해당 없음. 사람이 직접 답한다.
- **V. 끝 조건 먼저**: spec의 끝 조건을 따른다.

## 구조

### DB (`supabase/migrations/20261217120000_venue_survey.sql`)

**표**

| 표 | 내용 |
|---|---|
| `venue_survey_items` | 문항 원본을 그대로 옮긴 검사용 표: id, section, part, kind, options, max_len, max_pick, applies, publish. 원본 JSON에서 시드를 만든다. |
| `venue_survey_invites` | token(PK), venue_id, target_name, handle, type, region, address, consent_kind, source(`target`/`self`), created_at, opened_at, part1_at, part2_at, revoked |
| `venue_surveys` | 원본 설계 6절의 칸 + `invite_token`(unique), self_name, self_address, self_insta, confirmed_by, part1_at, part2_at |
| `venue_survey_hits` | (key, day) → n. 하루 횟수 제한에 쓴다. |

**함수**
- `get_venue_survey(p_token)` → jsonb
  - 돌려주는 것: 이름, 유형, 답(연락처 뺌), has_contact, part1_at, part2_at
  - 처음 열 때 `opened_at`을 남긴다.
- `submit_venue_survey(p_token, p_part, p_answers, p_venue)` → jsonb `{token}`
  - p_token이 없으면 p_venue(이름·주소·인스타)로 `self` 초대를 새로 만든다.
  - 그 부의 답을 통째로 바꾼다. 비운 칸은 지운다.

**권한**
- 네 표 모두 RLS를 켜고, 정책은 관리자 전체만 둔다.
- 함수는 anon과 authenticated에 실행을 준다.

### 화면
- `src/content/venue_survey_items.json`: docs 원본을 복사한 것이다. 시험에서 두 파일이 같은지 확인한다.
- `src/lib/venueSurvey.ts`: 문항 고르기(유형·부·show_if), 입력 검사, 보낼 값 만들기를 맡는다. 순수 함수라 시험할 수 있다.
- `src/app/venue-survey/page.tsx`, `[token]/page.tsx`: 랜딩(서버)과 `SurveyClient`(클라이언트)를 둔다.
- `src/components/venue-survey/*`: 랜딩 블록, 문항 입력, 진행 화면
- `/admin/venues`: 「좌표 확인 | 공간 설문」 탭을 둔다. `VenueSurveyAdmin` 컴포넌트를 쓴다.
- `robots.ts`: `/venue-survey`를 막는다. 페이지 metadata에 `robots: noindex`를 넣는다.

### 시드
- `docs/partner/venue_survey_targets.json`에서 handle이 있는 158곳을 고른다. 파이썬으로 INSERT SQL을 만든다.
- 토큰은 DB에서 만든다: `gen_random_bytes(16)` → base64url 22자.
- venues와는 이름 또는 aliases가 같으면 잇는다.
