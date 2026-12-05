# 031 공개 승인 즉시 공개 · 서버 판별

- 근거: 운영자 2026-12-05 «공개 승인하면 바로 승인하면 되지, 다음 회차에 공개 하도록 하지 말고», «실시간 처리를 해야하면 api를 사용해»,
  «py로 잘 걸러지지 않는 부분이 있고», «먼저 중복 확인하고 승인하도록», 「문화정보 수집」 세션 점검 문서
  `docs/plan/publish_flow_audit_2026-12-05.md` 5절 A·B, 운영자 «둘 다 맡겨».
- 헌장: I 확인한 정보만(원문·포스터에 있는 것만, 지어내지 않음) · III 비밀값(서버 ANTHROPIC_API_KEY, 관리자 로그인 토큰으로만 DB) · IV AI 최소(정한 칸만) · V 끝 조건 먼저.

## A. «공개 승인» = 그 자리에서 공개

관리자 «공개 판단»의 공개 승인(공개 후보·사람 판단·동의 필요 카드, 수집분 «검증에서 멈춤»·«날짜 없음» 카드, 자동판단의 «공개»)이
승인을 적은 뒤 서버 경로 `/api/admin/publish-approved` 를 불러 바로 events 에 넣는다.

서버 검사(정기 실행 `collector/tools/publish_verified.py` 와 같은 기준, 걸리면 공개하지 않고 이유를 돌려준다):
1. 승인 기록(content.publish_approved_at)이 있는 REVIEW·COLLECTED·PENDING 글만.
2. 동의 필요(review_bucket=consent) 글은 허락 기록(consent_confirmed_by_admin 또는 상시 동의)이 있어야.
3. 날짜: YYYY-MM-DD, 끝나는 날 ≥ 오늘. 시작일이 오늘+60일보다 뒤면 공개하지 않고 «공개 범위 밖 — 정기 실행이 공개일에 공개».
4. 중복(먼저): 공개 행사(숨김 포함) — 같은 시작일 + 같은 행사 제목(lib/dupRules sameEvent = dedupe.py loose·similar·words)이면
   글을 DUPLICATE(dup_of)로. 운영자가 «다른 행사»로 확인한 행사(dup_checked_by_admin.not_same_as)는 빼고 본다.
   공개 전 수집분(COLLECTED·PENDING)·다른 승인 글과 같으면 공개하지 않고 이유만(어느 쪽을 공개할지 운영자가 정함).
5. 지역: ai_suggestion.region 이 없으면 공개하지 않음(정기 실행이 주소로 정한다).
6. 포스터: 저장해 둔 그림(image_urls) → poster_url. 받아서 그림인지·8KB·짧은 변 200px 이상·안내 그림 지문 아님.
   쉬는 출처(다봄·부산 공공 누리집)는 받지 않고 저장소 그림만 쓴다. 저장소에 없는 인스타 그림은 서버에서 받아 저장소에 올린다.
7. 원문 링크: 열리는지(HTTP < 400). 인스타그램·쉬는 출처·다봄 API 글(link_ok_at)은 운영자가 보고 승인했으므로 열지 않는다.
8. 공개: 제목 노출 규칙(title_rules.clean_title), 장소 꼬리표 빼기(clean_venue), 분야 이름 바꾸기, 휴대전화 가리기, raw_post_id 연결,
   글은 PUBLISHED, 공개 보류 이유(publish_hold) 지움.
서버가 못 한 것(지역 없음·포스터 받기 실패·링크 실패 등)은 승인을 그대로 두고 이유를 content.publish_now 에 남긴다 →
PC 정기 실행의 승인 공개(publish_approved)가 보충한다.

## B. 판별(screen_review)을 서버 Claude API 로

`/api/admin/screen` — list(판별 대기 id) · judge(글 하나). Claude(claude-opus-5-5)가 본문·포스터(그림)·같은 날 공개 행사 후보·
운영자 반려 사유(최근 것)를 읽고 event·reject(code)·duplicate(dup_of) + 제목·날짜·장소·지역·갈래 바로잡기를 낸다.
저장 검사·반영은 `collector/tools/screen_review.py` validate·apply_one 과 같다(event 는 끝남·중복·같은 장소 기간·무더기 규칙으로 갈래를 정한다).
관리자 «공개 판단» 화면을 열면 판별 대기가 있을 때 자동으로 돌고(«판별» 버튼으로도), PC 예약 세션의 판별은 보충으로 남는다.
판별 기준: `collector/prompts/screen_review.md` 의 기준을 서버 지시문에 옮기고, 운영자가 대기함에서 반려하며 남긴 사유(최근 60개)를 함께 준다.

## 끝 조건
- A: 승인 버튼 → 몇 초 안에 결과(공개됨 / 중복 / 공개 안 함 + 이유)가 카드·알림에 보인다. node 시험(lib/publishRules) 통과, tsc 통과.
- B: 판별 대기 글이 화면을 여는 것만으로 줄고, 결과가 content.screen 에 by=api 로 남는다. 저장 검사 시험 통과.
- 흐름도(frontend/src/content/pipeline_flow.html) 승인·판별 부분 고침.
- 배포는 운영자가 「피카 앱 개선」 세션에서 «배포해» 했을 때만.
