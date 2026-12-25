/**
 * 개인정보 처리방침 판과 시행일 (2026-12-23 운영자 «재방문 카운트는 로그인 사용자 계정으로 … 머문 시간이나 검색어 같은것도 로그로 남기고»).
 * 지금 판 /privacy 136행 약속: «이 방침을 바꾸면 시행 7일 전부터 서비스 화면에 알립니다».
 *
 * ▶ 시행일 정하는 법: 새 판과 안내 띠를 실제로 배포한 날 + 7일을 POLICY_EFFECTIVE 에 적는다. 이 상수 하나만 바꾸면
 *   처리방침의 «회원 방문 기록» 시행일·안내 띠(시행일 전까지 보임)·브라우저와 서버 길의 회원 방문 기록 막기가 함께 바뀐다.
 *   (배포하는 날 자체는 POLICY_REVISED — 새 판을 올린 날로 처리방침 머리에 쓴다)
 *   DB 쪽 막기는 supabase/migrations/20261224100000_usage_log.sql 의 public.usage_log_start() 가 같은 날을 돌려줘야 한다(적용 전에 같이 고친다).
 *
 * 순수 함수만 둔다(시험: src/lib/__tests__/privacyVersion.test.mjs). 다른 lib 을 값으로 가져오지 않는다.
 */

/**
 * 회원 방문 기록(A, 회원별 날짜·초) 시행일(한국 날짜) = 안내 배포일 + 7일. 2026-12-24 에 안내를 배포한다고 보고 넣은 값이다 — 배포일이 바뀌면 고친다.
 * 새 판의 나머지(행사 화면에 머문 시간·검색어·로그인 권유 창 숫자 — 계정과 잇지 않는 합계)는 배포하는 날(POLICY_REVISED)부터 시행한다
 * (2026-12-23 운영자 «검색어와 머문 시간은 배포되는 즉시 기록을 시작한다»).
 */
export const POLICY_EFFECTIVE = "2026-12-31";

/** 새 판을 올리는 날 = 머문 시간·검색어 숫자를 세기 시작하는 날. 배포일이 바뀌면 고친다(lib/usageRules COUNT_RULE_CHANGED 와 보통 같은 날) */
export const POLICY_REVISED = "2026-12-24";

/** 이전 판: 2026-11-02 제정, 2026-12-02 마지막으로 고친 판. 새 판을 올리는 날(POLICY_REVISED) 전까지 적용된다 */
export const POLICY_PREVIOUS = { revised: "2026-12-02", href: "/privacy/2026-12-02" } as const;

/** 시각(ms) → 한국 날짜 YYYY-MM-DD */
export function kstDay(now: number): string {
    return new Date(now + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

/** 회원 방문 기록(A)을 보내도 되는 날인가. 시행일 당일부터 */
export function usageLogOpen(today: string, effective: string = POLICY_EFFECTIVE): boolean {
    return /^\d{4}-\d{2}-\d{2}$/.test(effective) && today >= effective;
}

/** 안내 띠를 보일 날인가. 시행일 전날까지 */
export function policyNoticeVisible(today: string, effective: string = POLICY_EFFECTIVE): boolean {
    return /^\d{4}-\d{2}-\d{2}$/.test(effective) && today < effective;
}

/** «2026-12-31» → «12월 31일» */
export function effectiveLabel(day: string = POLICY_EFFECTIVE): string {
    const m = day.match(/^\d{4}-(\d{2})-(\d{2})$/);
    return m ? `${Number(m[1])}월 ${Number(m[2])}일` : day;
}

/** 안내 띠를 닫은 표시(이 기기 localStorage). 판마다 따로라 다음 판에는 다시 보인다 */
export const POLICY_NOTICE_KEY = `pica-policy-notice-${POLICY_EFFECTIVE}`;

/**
 * 우표첩 판 (specs/035, 2026-12-24 운영자 «우표첩부터 이 순서로 진행해»). 위의 회원 방문 기록 판(12/31 시행)과 따로 둔다.
 *   STAMPS_REVISED   새 판을 올리는 날 = 우표첩을 여는 날. 이날부터 우표는 이 기기에만 저장된다
 *   STAMPS_EFFECTIVE 계정 저장·옮기기를 켜는 날 = 올리는 날 + 7일
 * ▶ 배포일이 바뀌면 둘과 supabase/migrations/20261225100000_stamps.sql 의 stamps_start() 를 같이 고친 뒤 배포한다(시험이 대조한다).
 */
export const STAMPS_REVISED = "2026-12-25";
export const STAMPS_EFFECTIVE = "2027-01-01";
export const STAMPS_PREVIOUS = { revised: POLICY_REVISED, href: "/privacy/2026-12-24" } as const;

/** 우표를 계정에 저장해도 되는 날인가. 시행일 당일부터 */
export function stampsAccountOpen(today: string, effective: string = STAMPS_EFFECTIVE): boolean {
    return usageLogOpen(today, effective);
}

/**
 * 공간 고치기 판 (specs/036, 2026-12-25 운영자 «만들어»). 공간 관리 권한과 고친 기록을 새로 남긴다.
 *   SPACE_REVISED   새 판을 올리는 날
 *   SPACE_EFFECTIVE 공간이 고치기를 쓸 수 있는 날 = 올리는 날 + 7일. 그 전에는 입구가 보이지 않는다(관리자는 쓸 수 있다)
 * ▶ 배포일이 바뀌면 둘과 supabase/migrations/20261225200000_space_edit.sql 의 space_edit_start() 를 같이 고친 뒤 배포한다(시험이 대조한다).
 */
export const SPACE_REVISED = "2026-12-25";
export const SPACE_EFFECTIVE = "2027-01-02";
export const SPACE_PREVIOUS = { revised: STAMPS_REVISED, href: "/privacy/2026-12-25" } as const;
export function spaceEditOpen(today: string, effective: string = SPACE_EFFECTIVE): boolean {
    return usageLogOpen(today, effective);
}

/**
 * 지금 판 (2026-12-25 운영자 «최초 등록한 계정 인증 방식으로», «알림 먼저 만들기»): 공간을 고칠 수 있는 회원을 확인 링크·신청이 아니라 파트너십을 먼저 맺은 계정으로 정하고, 공연 다음 날 알림을 더한다.
 * 같은 날 휴대폰 알림 보낸 기록의 보관 기한을 20일로 줄였다(supabase/migrations/20261225250000_push_sent_cleanup.sql 과 같은 값, 시험 supabase/tests/usage_cleanup.mjs).
 * 쓰기 시작하는 날은 위의 SPACE_EFFECTIVE·STAMPS_EFFECTIVE 그대로다. ▶ 배포일이 바뀌면 LATEST_REVISED 만 고친다(공간 고치기 시행일까지 7일이 되는지 시험이 본다)
 */
export const LATEST_REVISED = "2026-12-25";
export const LATEST_PREVIOUS = { revised: SPACE_REVISED, href: "/privacy/2026-12-25-3" } as const;

/** 안내 띠에 올리는 판. 판마다 시행일 전날까지, 닫지 않은 것만 보인다. r2: 내용을 고쳐 다시 올렸으므로 앞 판에서 닫은 사람에게도 한 번 더 보인다 */
export const POLICY_NOTICES = [
    { key: POLICY_NOTICE_KEY, effective: POLICY_EFFECTIVE },
    { key: `pica-policy-notice-stamps-${STAMPS_EFFECTIVE}-r2`, effective: STAMPS_EFFECTIVE },
    { key: `pica-policy-notice-space-${SPACE_EFFECTIVE}-r2`, effective: SPACE_EFFECTIVE },
] as const;
export function openNotices(today: string, closed: (key: string) => boolean, notices: readonly { key: string; effective: string }[] = POLICY_NOTICES) {
    return notices.filter(n => policyNoticeVisible(today, n.effective) && !closed(n.key));
}
