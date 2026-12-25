# 계획: 공간 고치기 (036)

## 얼개

- 표시: `lib/venuePublic.ts` `applyEdits`가 `buildVenueProfile`의 결과 위에 고친 칸을 얹는다. 설문이 없는 공간은 빈 바탕에서 시작한다.
- 읽기: DB 함수 `public_space_edits(공간)`이 열려 있는지(open)와 고친 값을 돌려준다. `lib/venueProfileServer.ts` `readSpace`가 설문 함수와 함께 읽는다.
- 칸 규칙(길이·연락처·주소 모양): `lib/spaceEdit.ts`(화면)와 DB `_space_clean`(최종). 같은 규칙인지 시험이 같은 보기로 견준다.
- 화면: `/venues/<id>/edit`(고치기, 등록 안내), 관리자 «공간 설문 › 고치기».
- 캐시: 공간마다 표시(`venue:<id>`)를 달고, `POST /api/space/refresh`가 그 사람의 권한을 DB에 물어본 뒤 그 표시만 비운다.
- 사진: 브라우저가 1600px JPEG로 다시 그려(위치 정보 빠짐) 저장을 누를 때 올린다. DB가 먼저 무작위 이름을 내주고, 저장소 규칙은 내준 이름에만 넣기를 허락한다. 같은 파일을 비공개 `venue-survey-photos/space/<이름>`(원본)과 공개 `venue-photos/<이름>`(사본)에 둔다. 저장이 끝나면 빠진 사진의 공개 사본을 지운다. 관리자가 되돌릴 때 원본에서 사본을 다시 만든다.

## 자료 (`supabase/migrations/20261225200000_space_edit.sql`, `20261225230000_space_owner.sql`)

| 표 | 내용 |
|---|---|
| `space_account_cuts` | 운영자가 그 공간을 고치지 못하게 한 회원 |
| `space_requests` | «다른 것이 달라요»에 적은 글 |
| `space_page_edits` | 지금 고친 값 {칸: {v, at}}과 판 번호(rev) |
| `space_edits` | 고친 기록. 칸마다 전 줄과 새 줄 |
| `space_photos` | 내준 사진 이름 |

누가 고치는지는 표로 두지 않는다. DB 함수 `_space_owner(공간)`이 협약에서 읽는다.

모두 RLS를 켜고 관리자만 읽는다. 쓰기는 함수로만 한다.

## 시행일

`lib/privacyVersion.ts` `SPACE_REVISED`·`SPACE_EFFECTIVE`와 DB `space_edit_start()`가 같은 날이어야 한다(시험이 대조). 관리자는 시행일 전에도 쓸 수 있다. **배포일이 바뀌면 세 곳을 고친 뒤 배포한다.**

## 헌장 확인

| 원칙 | 확인 |
|---|---|
| I 확인한 정보만 | 운영자가 협약을 확인한 계정만 고친다. 페이지에 «직접 알려 준 정보»와 날짜를 적는다 |
| II 같은 무게 | 모든 공간 페이지에 같은 입구 |
| III 보안 | 새 표는 규칙과 함께. 서버에 서비스 열쇠를 두지 않는다. |
| IV AI 최소 | AI 없음 |
| V 끝 조건 먼저 | DB 규칙·칸 합치기 시험을 먼저 쓴다 |

## 배포 순서 (운영자가 «배포해»라고 할 때)

1. 날짜 세 곳을 그날에 맞춘다
2. `20261225230000_space_owner.sql` 적용(db_sql.py. 쓰인 줄이 있으면 스스로 멈춘다) → 익명·회원으로 표를 읽을 수 없는지 확인
3. 화면 배포(2와 3 사이에는 옛 화면의 관리자 «고치기» 보기가 열리지 않는다. 시행일 전이라 공간에는 영향이 없다)
