# Feature Specification: 공개 판단 «자동판단» — 버튼으로 Claude에게 판단 맡기기

**Feature Branch**: `revive/2026-10` (명세 폴더 `specs/025-auto-judge`)

**Created**: 2026-11-29

**Status**: 구현·실데이터 확인 끝(2026-11-29, 요청 01927fa9: 공개 승인 1·제외 1·보류 3). 운영 배포 전

**Input**: 운영자 원문(2026-11-29) «공개판단 메뉴 아래쪽으로 '자동판단' 버튼을 만들어서. '수동으로 claude가 판단할 수 있도록' 해.»
운영자가 고른 것(2026-11-29, 이 세션의 선택 창):
- 판단 방식 «A. 요청→이 PC 예약작업» — 버튼은 DB에 판단 요청만 남기고, 이 PC의 Claude 예약작업(30분마다 확인, 요청이 없으면 바로 끝)이 판단한다. API 키를 서버에 두지 않는다.
- **바뀜(2026-11-29 운영자 «api만 작동하도록해»)**: 판단 방식을 «서버 API»로 바꾼다. 버튼을 누르면 그 화면에서 `/api/admin/auto-judge`(start → judge 글마다 → finish)가 Claude API(ANTHROPIC_API_KEY, Vercel 환경 변수)로 바로 판단한다. PC 예약작업 `pick-art-auto-judge` 는 꺼 둠. 판단 기준은 그대로(`collector/prompts/auto_judge.md`), 저장 검사는 `frontend/src/lib/autoJudge.ts`(= `auto_judge.py`). 웹 검색은 정식 공연만, 글마다 2번까지(부산 공공 누리집·다봄은 검색에서 뺌). 운영자 코멘트 읽음 표시(`review/notes_read.json`)는 서버에서 하지 않는다 — 다른 글의 최근 운영자 코멘트 40개를 기준으로 함께 넘긴다.
- 버튼 자리 «공개 판단 화면 안» — 제목 아래, 갈래 탭 위.
- 판단 대상 «공개 후보·사람 판단 + 동의 필요는 제외만».

**지금 상태 (코드로 확인함, 2026-11-29)**

- 공개 판단(`/admin/inbox`)은 `raw_posts.status='REVIEW'` 인 인스타 후보를 `content.review_bucket`(candidate·human·consent)으로 나눠 보여 준다. 웹·블로그·KOPIS 수집분(`COLLECTED`)은 «자동 공개 대기» 탭.
- 운영자의 «공개 승인»은 `content.publish_approved_at`·`publish_approved_by` 를 쓰는 것뿐이다. 다음 정기 실행(08:20·15:00, `collector/main.py` → `publish_verified.publish_approved`)이 날짜·링크·중복·포스터를 검증한 뒤 공개한다. 걸리면 REVIEW 로 남고 `publish_failed_at`·`review_reason` 이 남는다.
- «반영 안 함»은 `status='REJECTED'`(지우지 않음, «반영 안 한 것» 탭에서 되돌리기 가능). 자세히 보기는 `content.rejected_reason` 이 있으면 이유로 보여 준다.
- 이 저장소에는 Anthropic API 키가 없다. 리플렛 읽기(specs/013)가 같은 «DB 대기열 → 이 PC 클로드 예약작업» 방식이다.
- 11/29 판단 대기: 공개 후보 13(승인 1) · 사람 판단 20 · 동의 필요 95 · 자동 공개 대기 142.

## 공개 기준 (판단 지시문이 따르는 것)

운영자 지시와 문서에서 모은 것. 지시문 `collector/prompts/auto_judge.md` 가 이 순서대로 본다.

1. **제외(reject)**: 행사 안내가 아닌 글(후기·홍보·모집 공고만·상품 판매 등), 부산·경남 밖 행사, 이미 끝난 행사, 이미 공개된 행사와 같은 행사(중복).
2. **포스터**: 포스터가 없거나 안내 그림뿐이면 공개하지 않는다(운영자 11/27 «포스터가 없는건 기본적으로 올리지 않는걸로»). 포스터가 원문에 올라올 수 있으면 보류, 행사가 아니면 제외.
3. **정식 공연은 공연명을 먼저 검색한다**(운영자 지시). 공식 안내(KOPIS·기관 누리집·예매처)가 있으면 근거 주소를 남긴다. 검색 결과가 글과 다르면(날짜·장소) 보류.
4. **날짜**: 시작일·끝나는 날이 글·포스터에 **인쇄·게시된 대로** 있어야 공개한다. 없는 연도·종료일은 추측하지 않는다(헌장 I·IV). 읽은 날짜는 근거 원문과 함께 남긴다. 못 읽으면 보류.
5. **동의 필요(작가·단체 계정)**: 허락이 없으므로 **공개하지 않는다**. 1번(제외)에 해당하는 것만 제외, 나머지는 손대지 않는다(보류 기록도 남기지 않음 — 허락 요청 흐름이 따로 있다).
6. Threads·제3자 글은 출처가 아니다(단서로만).
7. 확신이 없으면 보류. 보류는 아무 상태도 바꾸지 않고 이유만 남긴다.

## User Scenarios & Testing *(mandatory)*

### User Story 1 — 버튼 하나로 판단을 맡긴다 (Priority: P1)

운영자는 공개 판단 화면 제목 아래 «자동판단»을 누른다. 확인 창에서 무엇을 판단하는지(공개 후보 N · 사람 판단 N · 동의 필요 N은 제외만)와 언제 끝나는지(30분 안, 이 PC가 켜져 있어야 함)를 보고 «확인»을 누른다. 버튼 옆 한 줄이 «요청함 — 30분 안에 Claude가 판단합니다»로 바뀐다.

**Independent Test**: 버튼을 누르면 `auto_judge_requests` 에 `queued` 줄이 하나 생기고, 그사이 버튼은 다시 누를 수 없다.

**Acceptance Scenarios**:
1. **Given** 대기·진행 중 요청이 없음, **When** «자동판단» → 확인, **Then** `queued` 요청 1줄이 생기고 상태 줄이 «요청함»으로 바뀐다.
2. **Given** `queued`·`running` 요청이 있음, **When** 화면을 본다, **Then** 버튼은 눌리지 않고 상태 줄에 요청 시각·진행 상태가 보인다.
3. **Given** 요청이 끝남(`done`), **When** 화면을 연다, **Then** 상태 줄에 «마지막 자동판단 11/29 15:30 · 공개 승인 N · 제외 N · 보류 N»이 보인다.
4. **Given** 판단이 실패함(`failed`), **When** 화면을 연다, **Then** 실패 이유가 보이고 버튼을 다시 누를 수 있다.

### User Story 2 — Claude가 기준대로 공개·제외·보류하고 이유를 남긴다 (Priority: P1)

예약작업이 요청을 집어 판단 대상(공개 후보·사람 판단 중 아직 승인하지 않은 글, 동의 필요 글)을 읽고, 글마다 공개·제외·보류를 정해 이유와 함께 쓴다.

**Independent Test**: 실제 판단 대기 글 1건 이상이 판단된 뒤 DB에서 `content.auto_judge`(결정·이유·시각·요청 id)를 확인한다.

**Acceptance Scenarios**:
1. **Given** 공개 기준을 모두 통과한 글, **When** «공개»로 판단, **Then** `publish_approved_at`·`publish_approved_by='claude:auto_judge'` 와 `auto_judge` 가 쓰이고 status 는 REVIEW 그대로 — 다음 정기 실행이 검증 뒤 공개한다. 날짜를 글에서 읽어 채웠으면 `ai_suggestion.date_start/date_end` 와 근거 원문(`auto_judge.evidence`)이 남는다.
2. **Given** 제외 기준에 걸린 글, **When** «제외», **Then** status REJECTED, `rejected_reason` 에 «Claude 자동판단: <이유>».
3. **Given** 확신이 없는 글, **When** «보류», **Then** status·승인은 그대로이고 `auto_judge` 에 이유만 남는다.
4. **Given** 동의 필요 글, **When** Claude가 «공개»를 내도, **Then** 저장 도구가 거절해 보류로 바꾸고(허락 없이 공개 금지) 그 사실을 이유에 적는다.
5. **Given** 판단 사이 운영자가 같은 글을 처리함(상태가 REVIEW 가 아님, 또는 이미 승인), **When** 저장, **Then** 그 글은 건너뛴다.

### User Story 3 — 판단 이유를 카드에서 보고 되돌린다 (Priority: P2)

운영자는 카드마다 «Claude 자동판단: 보류 — <이유>» 한 줄을 본다. 제외된 글은 «반영 안 한 것»에서 이유와 함께 보이고 «되돌리기»로 돌린다. 공개 승인된 글은 «최근 결과»에서 «claude:auto_judge» 승인으로 보인다.

**Acceptance Scenarios**:
1. **Given** `auto_judge` 가 있는 글, **When** 어느 탭이든 카드를 본다, **Then** 결정·이유·판단 시각 한 줄이 보인다.
2. **Given** 잘못 제외된 글, **When** «반영 안 한 것» → 되돌리기, **Then** REVIEW 로 돌아온다(기존 기능).
3. **Given** 한 번의 판단, **When** 수집기에서 `python tools/auto_judge.py --undo <기록 파일>`, **Then** 그 판단으로 바뀐 줄이 이전 상태·content 로 돌아간다(그사이 바뀐 줄은 건너뜀).

### Edge Cases

- PC가 꺼져 있으면 요청은 `queued` 로 남고, 다음에 예약작업이 돌 때 처리된다. 화면은 요청 시각과 «대기 중»을 보여 준다.
- `running` 이 2시간 넘게 이어지면(세션이 중간에 멈춤) 다음 예약작업이 그 요청을 `failed`(«시간 초과»)로 닫고 새 요청을 받을 수 있게 한다.
- 대상이 0건이면 요청을 `done`(0·0·0)으로 닫는다.
- 한 번에 판단하는 수는 최대 40건(오래 걸려 세션이 끊기지 않게). 남은 것은 상태 줄에 «남은 N건 — 다시 누르세요».

## Requirements *(mandatory)*

- **FR-001**: 공개 판단 화면 제목 아래에 «자동판단» 버튼과 상태 한 줄을 둔다. 브랜드 가이드의 알약 버튼 모양.
- **FR-002**: 버튼은 `auto_judge_requests` 에 요청을 넣는다. 관리자만 읽고 넣을 수 있다(RLS `is_admin()`). `queued`·`running` 이 있으면 새 요청을 넣지 않는다(DB 유일 인덱스로도 막는다).
- **FR-003**: 수집기 도구 `collector/tools/auto_judge.py` — `--pending`(요청 집기 + 대상 목록 JSON + 미리 계산한 확인값: 만료·중복 후보·포스터 유무·안내 그림 여부), `--save <요청 id> --file <결정 JSON>`(엄격 검사 후 반영, 기록 파일 남김, 요청 닫기), `--fail <요청 id> --reason`, `--undo <기록 파일>`.
- **FR-004**: 결정 JSON 은 글마다 `{id, decision: publish|reject|hold, reason, date_start?, date_end?, evidence?, official_url?}` 만 받는다. 이유는 비울 수 없다. 날짜는 YYYY-MM-DD.
- **FR-005**: 공개 결정은 «공개 승인»과 같은 키만 쓴다 — 공개 자체는 정기 실행의 검증(`publish_verified`)이 한다(헌장 I). 동의 필요 글의 공개 결정은 보류로 바꾼다.
- **FR-006**: 모든 판단에 `content.auto_judge = {decision, reason, at, request_id, by:'claude'}` 를 남긴다(헌장 IV «누가 채웠는지·근거»).
- **FR-007**: 예약작업 «피카 자동판단 요청 확인»(30분마다)이 지시문 `collector/prompts/auto_judge.md` 를 따른다. 요청이 없으면 아무것도 하지 않고 끝낸다.
- **FR-008**: 카드(JudgeCard)에 `auto_judge` 한 줄을 보인다.

## 헌장 확인

- I(확인한 정보만 공개): 공개는 정기 실행의 검증 규칙을 그대로 거친다. 추측 날짜 금지·근거 원문 기록.
- IV(AI가 하지 않는 것 «사람 확인 없는 공개·대량 상태 변경»): 운영자가 버튼으로 직접 맡긴 판단만 한다(사람의 지시). 공개는 검증 규칙을 거치고, 모든 판단은 이유를 남기며 되돌릴 수 있다(제외 = REJECTED, 지우지 않음 · `--undo`). 한 번에 40건 상한. 동의 필요 글은 공개하지 않는다.
- III(보안): API 키를 서버에 두지 않는다. 새 테이블은 처음부터 RLS.

## Success Criteria

- **SC-001**: 버튼을 누른 뒤 예약작업 1회 안에 요청이 `done` 이 되고, 실제 판단 대기 글 1건 이상이 공개(승인)·제외·보류 중 하나로 정리된다.
- **SC-002**: 판단된 글 100%에 `auto_judge.reason` 이 비어 있지 않다.
- **SC-003**: 동의 필요 글 중 Claude 판단으로 승인된 것 0건.
