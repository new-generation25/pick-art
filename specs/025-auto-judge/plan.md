# Implementation Plan: 공개 판단 «자동판단» (specs/025)

**Spec**: [spec.md](spec.md) · **Created**: 2026-11-29

## 구조

```
[관리자 /admin/inbox] «자동판단» ─insert→ auto_judge_requests (queued)
                                              │
[이 PC 예약작업 30분마다] python tools/auto_judge.py --pending
     → 요청 하나를 running 으로 집고 대상 목록 JSON(+미리 계산한 확인값)을 찍는다
     → Claude 가 지시문(collector/prompts/auto_judge.md)대로 글·포스터를 보고, 정식 공연은 공연명을 검색
     → 결정 JSON 을 .cache/auto_judge/<요청id>.json 에 쓴다
     → python tools/auto_judge.py --save <요청id> --file ...  (검사 → raw_posts 반영 → logs/auto_judge/applied_*.json → done)
[다음 정기 실행 08:20·15:00] publish_verified.publish_approved 가 승인분을 검증 뒤 공개(기존 그대로)
```

## DB (apply_migration)

`auto_judge_requests`: `id uuid pk`, `requested_at timestamptz default now()`, `requested_by text`, `status text check in (queued,running,done,failed)`,
`started_at`, `finished_at`, `summary jsonb`(publish·reject·hold·skipped·remaining), `error text`.
- RLS: authenticated + `is_admin()` 만 select·insert(insert 는 status='queued' 만). update·delete 정책 없음 → 수집기(서비스 키)만 바꾼다.
- 유일 부분 인덱스 `where status in ('queued','running')` 하나 — 동시 요청 막기.

## 수집기 도구 `collector/tools/auto_judge.py`

- `Store` 클래스로 DB 접근을 감싸 테스트에서 가짜로 바꾼다(triage_review 와 같은 방식).
- `--pending`: 2시간 넘은 running → failed(시간 초과). queued 가장 오래된 것 → running. 대상 = REVIEW 중 bucket candidate·human 이고 승인 대기(waiting) 아님 + bucket consent. 최대 40건(candidate → human → consent, 오래된 것부터).
  항목: id·bucket·title·text(본문 앞 1500자)·ai_suggestion·source_url·poster(저장된 포스터 주소)·review_reason·collected_at, 확인값 `checks`: `ended`(끝나는 날 < 오늘), `dup_candidates`(같은 시작일·느슨한 제목 포함 공개 행사, `publish_verified.similar` 재사용), `has_poster`, `placeholder_poster`(placeholder_images 지문과 같은 주소).
  포스터 이미지는 `.cache/auto_judge/<id>.jpg` 로 내려받아 경로를 준다(Claude 가 Read 로 본다).
- `--save`: 결정 검사(FR-004) → 글마다 최신 행 다시 읽기 → REVIEW 아니거나 이미 승인이면 skipped → 반영(FR-005·006) → 기록 파일 → 요청 done + summary.
- `--fail`, `--undo`.

## 화면

- `frontend/src/app/admin/inbox/AutoJudge.tsx`: 버튼 + 상태 줄. 최신 요청 1건을 읽고, queued/running 이면 60초마다 다시 읽는다.
- `page.tsx`: 제목 블록 아래 끼워 넣기. 완료되면 목록 다시 읽기.
- `JudgeCard.tsx`: `content.auto_judge` 한 줄(note 자리).

## 예약작업

`pick-art-auto-judge` — `*/30 * * * *`. 지시문 파일을 읽고 따르라는 짧은 프롬프트. 요청 없으면 한 줄로 끝.

## 헌장 확인

spec.md «헌장 확인» 참고. IV 의 «사람 확인 없는 공개»와 부딪치는 자리는 운영자의 명시 지시(버튼)로 시작하고, 공개는 검증 규칙을 거치며, 되돌리기·상한을 둔다.

## 확인

- 파이썬 테스트 `collector/tests/test_auto_judge.py`(가짜 Store): 검사 실패·동의 필요 공개 거절·skipped·반영 키.
- `npx tsc --noEmit`, 브라우저로 버튼·상태 줄 확인(로컬 로그인은 운영으로 넘어가므로 화면 모양은 로컬, 동작은 DB 로 확인).
- 실제 요청 1건을 DB 에 넣고 예약작업 지시문대로 이 세션에서 한 번 돌려 실제 글 1건 이상 판단 → DB 확인.
