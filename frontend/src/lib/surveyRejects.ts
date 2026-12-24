import type { CollectorAlert } from "./opsStats";

/**
 * 공간 설문 제출 거절 → 운영 현황 경고 (2026-12-24 운영자 «경고 만들어»). 순수 함수만 둔다.
 * 설문 화면(SurveyLiveV2)이 거절을 받으면 rejectOf 로 까닭과 문항 id 만 뽑아 DB 함수 log_venue_survey_reject 에 보낸다.
 * 적은 답·링크 토큰·공간 이름은 보내지 않는다. 표: venue_survey_rejects_daily(20261224200000)
 */
export type SurveyRejectRow = { day: string; part: number; code: string; item: string; n: number; first_at: string; last_at: string };

/** 이 날수 안의 거절을 경고로 보인다(오늘 포함) */
export const REJECT_DAYS = 7;

/** 제출 오류 → 남길 까닭·문항 id. 인터넷이 끊겨 서버에 닿지 못한 것은 거절이 아니라 null */
export function rejectOf(error: { message?: string; code?: string } | null | undefined): { code: string; item: string } | null {
    if (!error) return null;
    const m = (error.message || "").trim();
    // 브라우저가 응답을 못 받으면 오류 번호 없이 «TypeError: …»·«AbortError: …» 로 온다(글귀는 브라우저마다 달라 앞머리로 가린다)
    if (!error.code && /^(typeerror|aborterror|networkerror|fetcherror)\b|failed to fetch|load failed/i.test(m)) return null;
    // 함수가 내는 모양은 «까닭» 또는 «까닭:문항id» 뿐이다. 그 밖의 글은 답이 섞였을 수 있어 보내지 않고 오류 번호만 남긴다
    const hit = m.match(/^([a-z0-9_]{1,40})(?::([a-z0-9_]{1,40}))?$/);
    if (hit) return { code: hit[1], item: hit[2] || "" };
    return { code: "other", item: /^[a-z0-9]{1,10}$/i.test(error.code || "") ? error.code!.toLowerCase() : "" };
}

const WHY: Record<string, string> = {
    unknown_item: "DB 문항 목록에 없는 문항", bad_value: "DB가 받지 않는 답", too_long: "DB 글자 수를 넘음", not_supported: "DB가 받지 못하는 문항 종류",
    bad_answers: "답 전체의 모양이나 크기", bad_confirm: "«피카가 찾은 정보» 확인 값", bad_part: "1부·2부 구분", bad_photos: "사진 경로", bad_insta: "인스타 계정 모양",
    type_required: "공간 유형 없음", respondent_required: "답한 분 없음", contact_required: "연락처 없음", consent_required: "동의 없음",
    venue_name_required: "공간 이름 없음", venue_address_required: "공간 주소 없음", part1_first: "1부보다 2부를 먼저 보냄",
    invalid_token: "맞지 않거나 끊긴 설문 링크", daily_limit: "하루 제출 횟수 넘음",
};

/**
 * 거절 줄 → 경고. 같은 부·까닭·문항은 며칠이든 한 줄로 묶는다.
 * since 는 마지막 거절 시각이라 «확인»한 뒤 또 거절되면 열쇠(collectorAlertKey)가 바뀌어 다시 보인다.
 */
export function surveyRejectAlerts(rows: SurveyRejectRow[], label?: (item: string) => string | undefined): CollectorAlert[] {
    const by = new Map<string, SurveyRejectRow>();
    for (const r of rows) {
        const k = `${r.part}|${r.code}|${r.item}`;
        const cur = by.get(k);
        by.set(k, cur ? { ...cur, n: cur.n + r.n, last_at: Date.parse(r.last_at) > Date.parse(cur.last_at) ? r.last_at : cur.last_at } : { ...r });
    }
    return [...by.entries()]
        .sort((a, b) => Date.parse(b[1].last_at) - Date.parse(a[1].last_at))
        .map(([k, r]) => {
            const q = r.item && label?.(r.item);
            const why = r.code === "other" ? `그 밖의 서버 오류${r.item ? ` ${r.item.toUpperCase()}` : ""}` : (WHY[r.code] || r.code);
            return {
                rule: "survey_reject", target: k, level: "bad", since: r.last_at,
                text: `공간 설문 ${r.part}부 제출이 최근 ${REJECT_DAYS}일 동안 ${r.n.toLocaleString("ko-KR")}번 거절됐습니다: ${why}${r.code !== "other" && r.item ? ` — ${q ? `«${q}»` : r.item}` : ""}`,
            };
        });
}
