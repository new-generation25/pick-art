import { snapshotRows, type Snaps } from "./data";

// 피카 앱 날짜별 숫자(수집기 app_daily, 2026-11-29 운영자 «활동리포트도 피카앱으로»): 제보·리플렛·협약·카카오 친구·출처
type AppDay = { date: string; tips_new?: number | null; leaflets_new?: number | null; partners_new?: number | null; partners_total?: number | null; kakao_friends?: number | null; sources_total?: number | null; sources_new?: number | null };

export function appDays(snaps: Snaps, period: number) {
    const rows = snapshotRows<AppDay>(snaps.app_daily).filter(r => r?.date).sort((a, b) => a.date.localeCompare(b.date)).slice(-period);
    const nv = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null);
    const sumOf = (k: keyof AppDay, list = rows) => list.reduce((t, r) => t + (nv(r[k]) || 0), 0);
    return {
        intake: rows.map(r => ({ day: r.date, v: nv(r.tips_new) == null && nv(r.leaflets_new) == null ? null : (nv(r.tips_new) || 0) + (nv(r.leaflets_new) || 0) })),
        partners: rows.map(r => ({ day: r.date, v: nv(r.partners_total) })),
        kakao: rows.map(r => ({ day: r.date, v: nv(r.kakao_friends) })),
        sources: rows.map(r => ({ day: r.date, v: nv(r.sources_total) })),
        sourcesNew: sumOf("sources_new"), sources7: sumOf("sources_new", rows.slice(-7)),
        tips: sumOf("tips_new"), leaflets: sumOf("leaflets_new"), partnersNew: sumOf("partners_new"),
        updated: snaps.app_daily?.updated_at,
    };
}
