# 계획: 우표첩 1단계 (035)

## 얼개

- 규칙은 순수 함수 `lib/stamps.ts`(자격·날·열쇠·합치기·세 장 제한·연도·그림에 넘길 값)와 그 안의 `moveStamps`(옮기기 — DB를 부르는 부분을 밖에서 넣어 가짜 DB로 시험, `stampSync.test.mjs`).
- 상태는 `lib/stampStore.ts` 한 곳. 기기(localStorage `pica-stamps-v1`)와 계정(`stamps` 표) 중 어디에 두는지를 `accountOpen(오늘) && 로그인`으로 정한다. 화면은 `useStamps()`로만 읽는다.
- 화면: `components/stamps/`(우표·창·행사 카드·우표첩·큰 우표·올해 한 장), `/stamps`는 검색에 올리지 않는다. 보기 전환은 주소를 바꾸지 않는 방문 기록(history state)으로 해 뒤로 가기가 된다.
- 공개 중 목록 `GET /api/stamps/live`: 공개 행사 전부의 번호 앞 8자리를 이어 붙인 글(약 12KB, 1시간 캐시). 모두 같은 답이라 누가 무엇을 봤는지 드러나지 않는다. 받지 못하면 글자 우표로 그린다.
- 행사 화면의 «○○에서 했던 무대»는 끝난 행사에만, 장소별 1시간 캐시로 세 건까지.

## 자료

`stamps`(migration `20261225100000_stamps.sql`): id(기기에서 만든 번호 — 두 번 보내도 한 줄), user_id(탈퇴 시 함께 삭제), event_id(행사가 지워지면 비움), title 1~200자, venue 200자, seen_on, who solo·together, note 80자, made_at, created_at. (user_id, event_id, seen_on) 하나뿐.
RLS: 네 동작 모두 본인 행만, 넣기·고치기는 `stamps_open()`(시행일)과 오늘까지의 날만. 관리자 읽기 정책 없음.
같은 파일에서 `count_site`에 `stamp_added`, `push_sent`에 `favorite_ending`(다음 날 알림 `show_after`는 20261225240000), 합계만 주는 `admin_stamp_stats()`.

## 시행일

`lib/privacyVersion.ts`의 `STAMPS_REVISED`(배포일)와 `STAMPS_EFFECTIVE`(+7일), DB의 `stamps_start()`가 같은 날이어야 한다(시험이 두 파일을 대조). 12/25 배포로 2027-01-01을 넣어 둔다. **배포일이 바뀌면 세 곳을 고친 뒤 배포한다.** 잊고 늦게 배포하면 7일 약속을 어기므로 배포 확인 목록 첫 줄에 둔다.

## 헌장 확인

| 원칙 | 확인 |
|---|---|
| I 확인한 정보만 | 직접 적은 것은 행사 자료에 넣지 않는다. 숨긴 행사의 포스터를 되살리지 않는다 |
| II 같은 무게 | 별점·순위 없음. 화면 팔레트와 글꼴은 가이드 2·3절 |
| III 보안 | 새 표는 정책과 함께 만든다. 관리자도 내용은 못 본다 |
| IV AI 최소 | AI 없음 |
| V 끝 조건 먼저 | 규칙·옮기기·DB 규칙 시험을 먼저 쓴다 |

## 배포 순서 (운영자가 «배포해»라고 할 때)

1. `STAMPS_REVISED`·`STAMPS_EFFECTIVE`·`stamps_start()`를 그날에 맞춘다
2. 연말 특집의 DB 파일(`20261224220000`)이 먼저 적용됐는지 본다. 그다음 `20261225100000_stamps.sql`
3. 화면 배포
4. `collector/tools/send_push.py`를 운영 폴더에 옮긴다(표를 먼저 고치지 않으면 보낸 기록이 남지 않아 같은 알림이 되풀이된다)
