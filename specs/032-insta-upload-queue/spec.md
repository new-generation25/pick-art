# 인스타 업로드 대기열 — 피카 관리자에서 검토·배정 (specs/032)

운영자 2026-12-05 «인스타 업로드 대기열 기능을 피카에 넣어 거기서 검토하고 배정할수 있도록».
미배정 카드 처리: 운영자 선택 «자동 배정, 바꿀 수 있게» — 만든 쪽이 날짜·순서를 미리 채우고, 운영자가 화면에서 바꾸거나 뺄 수 있다.
**2026-12-06 운영자 «승인한 줄만 게시»**: 「게시」는 운영자가 «승인»한 줄(`approved`)만 올린다. 자동 배정만 된 줄(`queued`)은 날짜가 와도 올라가지 않는다(12/6 호랑소가 대기열에 들어간 지 13분 만에 승인 없이 올라갔다).

## 지금(바꾸기 전)
- 카드는 제작 세션·1회차 「카드」가 `make_insta_cards.py` 로 PC 에 만들고, 대기열은 `docs/insta/<날짜>/queue.json`(PC 전용, git 제외)에만 있다.
- 1회차 「게시」가 그 파일 위에서부터 피드 하루 8건까지 올린다. 운영자는 대기열을 볼 곳이 없고, 세션마다 «언제 올릴지» 채팅으로 묻는다(12/5 드리운·디 올드맨 카드).

## 끝 조건 (이것을 확인하면 끝)
1. 관리자 «인스타 › 업로드 대기열»에서 날짜별로 배정된 카드(장 넘겨 보기)·캡션·근거·경고를 본다.
2. 운영자가 날짜·순서를 바꾸고, 캡션을 고치고, 보류·반려할 수 있다. 바꾼 값은 PC 가 덮어쓰지 않는다.
3. 제작 쪽이 카드를 만들면 PC 명령 하나로 대기열(DB)에 올라가고 자동 배정된다.
4. 1회차 「게시」는 DB 대기열에서 그날 배정분만 순서대로 올리고 결과(게시 주소·건너뜀 사유)를 DB 에 적는다.

## DB — `insta_queue` (「피카 앱 개선」이 마이그레이션)
| 칸 | 뜻 |
|---|---|
| id uuid pk | |
| event_id uuid → events.id | 행사 |
| kind text | `feed` · `story` |
| title, region text | 보기용 |
| source_account text | 출처 계정(@…). 같은 출처 피드 7일 1건 규칙이 이것으로 센다 |
| mentions text[] | 캡션 태그 |
| caption text | 캡션 원문(운영자가 고칠 수 있음) |
| card_urls text[] | 카드 그림 공개 주소(순서대로). 저장소 `posters` 버킷 `insta-cards/<만든 날>/<slug>/NN.jpg` |
| why text | 만든 쪽 한 줄(급한 이유 등) |
| consent_basis text | 올려도 되는 근거(`insta_state.py can-post` 의 why: 허락 DM·협약·운영자 선택) |
| consent_type text | 동의 종류: `standing`(상시 동의 — /partners 협약 확정) · `temporary`(임시 동의 — DM·댓글 허락, 그 행사 한 건) · `operator_pick`(운영자 선택) · `manual`(운영자 직접 등록) |
| origin text | 행사 출처(events.source: 인스타그램·KOPIS·누리집·공공데이터 …) |
| venue text, event_start date, event_end date | 장소·행사 기간 |
| scale text | 소규모·공공 |
| urgency text | 남은 날 설명(«시작 D-3», «진행 중 · 종료 D-1», «오늘 끝남») — 화면은 event_start/end 로 다시 계산해도 된다 |
| status text | `queued`(자동 배정, 검토 전 — 게시 안 됨) · `approved`(운영자 승인 — 이것만 게시) · `hold`(보류, 배정 없음) · `rejected` · `posted` · `skipped` |
| planned_date date, slot int | 배정한 날과 그날 순서(1부터) |
| assigned_by text | `auto` 또는 운영자. 운영자가 바꾸면 PC 자동 배정이 다시 건드리지 않는다 |
| note text | 운영자 메모 |
| skipped_reason, posted_url text, posted_at timestamptz | 게시 결과 |
| created_by text, created_at, updated_at, updated_by | |
- 같은 행사·같은 kind 는 살아 있는(`rejected` 아닌) 줄이 하나만(부분 unique).
- RLS: 관리자만 읽고 쓰기. PC 는 service role.

## 자동 배정 규칙 (PC `insta_state.py queue-push`, 운영자가 손대지 않은 줄만)
- 피드 하루 8건 상한(2026-12-02 운영자). 같은 출처 계정 피드 7일에 1건(12/5). 행사 끝나는 날 뒤로는 배정하지 않는다(못 들어가면 `hold` + 사유).
- 급한 순: 오늘·내일 시작하거나 끝나는 행사 → 시작일 가까운 순 → 만든 순.
- 오늘 1회차 「게시」가 이미 끝났으면 내일부터(자동 배정만). 운영자는 관리자 대기열에서 10시가 지나도 오늘 날짜로 승인할 수 있다(2026-12-09 운영자 «당일이라도 업로드 승인할 수 있도록») — 그 카드는 오늘 다시 돌리는 게시 회차(`insta_queue.py today`)가 올린다.
- **올릴 시각** (2026-12-09 운영자 «업로드 시간도 설정할수 있도록 해», 방식 «Business Suite 예약»): `planned_time`(HH:MM, 한국 시각). 운영자가 대기열 카드의 «시각» −/+ 단추(한 시간 단위, 07~23시 — «예약 시간은 그냥 시간 단위로 +- 버튼으로»)로 정한다. **비우면 기본 11:00**(«시간 설정이 없으면(기본설정 오전11시) 업로드»). 자동 배정은 시각을 정하지 않는다.
  - 승인 줄은 게시 회차가 그 시각(기본 11:00)으로 Meta Business Suite 예약 게시(인스타 + 페이스북 페이지)를 건다 — 앞날 것도 미리(`today` 의 `schedule`). 지금부터 20분 안이거나 지난 시각이면 그날 회차가 바로 올린다(`late`).
  - 예약을 걸면 `mark --scheduled`: status=posted, posted_at=예약 시각, `scheduled_at`=건 때. 화면은 «④ 예약함». 올라간 뒤 회차가 `scheduled_due` 로 주소를 채운다(`mark --posted`).
  - 예약을 건 뒤에는 대기열에서 바꿀 수 없다 — Business Suite «콘텐츠 › 예약됨»에서 바꾼다. 절차: docs/INSTA_DAILY.md 4-0.
- 매 회차 다시 맞춘다: 건너뛴(skipped) 줄과 날짜가 지난 미게시 줄을 다음 빈 칸으로 옮긴다(운영자가 배정한 줄은 옮기지 않고 경고만).

## 관리자 화면 «인스타 › 업로드 대기열» (「피카 앱 개선」)
- 오늘부터 7일 날짜 칸. 칸마다 «피드 n/8 · 스토리 n/5», 배정 카드 목록(순서대로).
- 카드: 첫 장 썸네일(눌러 장 넘기기), 제목·지역·장소·기간, 상태.
- **게시 우선순위를 정하기 위한 정보를 함께 표시**(운영자 12/5 «상시동의, 임시동의, 출처 등. 게시 우선순위를 정하기 위한 정보도 같이 표시»):
  동의 종류 배지(상시 동의·임시 동의·운영자 선택·운영자 등록) · 근거 한 줄(누가 언제 허락했는지) · 출처 계정과 그 계정의 마지막 피드 게시일(7일 규칙) ·
  행사 출처(인스타그램·KOPIS 등) · 규모(소규모·공공) · 남은 날(시작 D-n / 종료 D-n, 급한 것 강조) · 만든 쪽 한 줄(why).
  날짜 칸 안에서 이 정보로 정렬·필터(동의 종류·지역)할 수 있으면 좋다.
- 경고 표시: 같은 출처 7일 겹침 · 그날 8건 넘음 · 행사 끝난 뒤 날짜 · 허락 근거 없음.
- 동작: 날짜 바꾸기·순서 올리기/내리기 · 캡션 고치기 · 승인 · 보류 · 반려(사유) · 메모. 동작하면 `assigned_by`/`updated_by` = 운영자.
- 아래에 «보류·배정 못 함» 묶음과 «지난 게시(posted·skipped)» 묶음.
- 브랜드: docs/BRAND_GUIDE.md. 카드 모양 자체는 바꾸지 않는다(보기만).

## PC 쪽 (「문화정보 수집」)
- `insta_state.py queue-push <queue.json> [--slug …]`: 카드 그림을 저장소에 올리고 줄을 넣은 뒤 자동 배정. can-post 가 ok 가 아니면 넣지 않는다.
- `insta_state.py queue-today [--date]`: 그날 배정분 가운데 `approved` 만(slot 순). 「게시」가 이것만 올린다. 그날 `queued` 줄은 `unapproved` 에 제목만(보고용).
- `insta_state.py queue-mark <id> --posted <주소> | --skipped <사유>`.
- `queue-arrange`: 매 회차 자동 재배정(위 규칙).
- 1회차 지시문(SKILL.md)의 「카드」「게시」를 DB 대기열 기준으로 바꾼다. queue.json 은 만든 쪽의 작업 파일로만 남는다.
