# Implementation Plan: 관리자 행사 카드 한 규격 · 누르면 자세히 보기

**Branch**: `revive/2026-10` | **Date**: 2026-11-29 | **Spec**: [spec.md](spec.md)

## Summary

공개 판단의 카드(`app/admin/inbox/JudgeCard.tsx`) 모양을 그대로 떼어 공통 틀(`components/admin/AdminEventCard.tsx`)로 옮기고,
JudgeCard 는 수집 글 → 틀의 칸으로 옮겨 담는 얇은 껍데기로 남긴다(공개 판단 화면의 결과 모양은 같다).
행사 › 행사(`app/admin/events/page.tsx`)와 세부 갈래(`components/admin/GenrePending.tsx`)는 같은 틀을 쓰고,
카드를 누르면 공통 자세히 보기 창(`components/admin/AdminEventDetail.tsx`)이 같은 화면 위에 열린다.
피카 안 화면으로 가는 `target="_blank"`는 없앤다.

## Technical Context

- Next.js 16 App Router, Mantine 8 + Tailwind 4 종이 테마, 관리자 화면(클라이언트 컴포넌트)
- 저장소: Supabase `events` — 읽는 칸만 늘린다(세부 갈래 목록에 poster·venue·region·source·original_url·description·price_info). 쓰는 값은 그대로
- 시험: `npx tsc --noEmit`, 로컬 운영 빌드 + 가짜 관리자 세션 playwright(운영 DB 사본, 쓰기 차단)
- 끝 조건: spec SC-001~005

## Constitution Check

- I 확인한 정보만: 표시만 바꾼다. 값 추측 없음 — 통과
- II 브랜드: 기존 관리자 종이 테마 그대로 — 통과
- III 보안: RLS·쓰기 경로 그대로, 비밀값 없음 — 통과
- IV 수집: 해당 없음
- V 끝 조건: SC 를 캡처·숫자로 확인 — 통과

## 구조

```
components/admin/AdminEventCard.tsx   공통 카드 틀(모양만): 포스터 | 출처 줄 → 제목 → 날짜·장소 → 갈래 → 이유 → 상태 → 입력 → 본문 두 줄 → 코멘트 수 → 아래 줄
components/admin/AdminEventDetail.tsx 공개·숨김 행사 한 건 자세히 보기 창(포스터 크게·모든 칸·처리 단추는 children)
app/admin/inbox/JudgeCard.tsx         틀을 쓰는 껍데기(수집 글 칸 옮기기). DateFields 는 그대로
app/admin/events/page.tsx             한 줄 목록 → 카드 + 창
components/admin/GenrePending.tsx     한 줄 목록 → 카드 + 창, 제목 새 탭 링크 삭제
```

데이터 모델·외부 계약 변경 없음(data-model.md·contracts/ 생략).
