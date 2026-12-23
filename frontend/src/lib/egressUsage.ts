/**
 * 관리자 «현황 › 전송량» 계산 (2026-12-23 운영자 «이 내용을 '현황' 아래에 메뉴로 추가해 넣어»).
 * 자료: ops_snapshots.supabase_usage (collector/tools/publish_supabase_usage.py). 시험에서 바로 부르도록 다른 모듈을 import 하지 않는다.
 */
export type UsageDay = { day: string; egress_mb: number | null; postgrest_mb?: number | null; storage_mb?: number | null; checked_at?: string | null };
export type UsageCycle = { start: string | null; egress_gb: number | null; cached_egress_gb?: number | null; checked_at: string | null };
export type UsageFix = { date: string; where: string; what: string; effect?: string; commit?: string; main?: string; deploy?: string };
export type UsageMeta = {
    quota_gb: number; daily_quota_mb: number; target_mb: number; grace_until?: string; warning?: string; cycle_days: number; dashboard?: string; plan?: string;
    prev_cycle?: { start: string; end: string; egress_gb: number; cached_egress_gb?: number };
};
export type UsageData = { meta: UsageMeta; days: UsageDay[]; cycle: UsageCycle | null; fixes: UsageFix[]; causes: { date: string; text: string }[]; remaining: string[] };

export function readUsage(raw: unknown): UsageData | null {
    const d = raw as Partial<UsageData> | null;
    if (!d || typeof d !== "object" || !d.meta) return null;
    return { meta: d.meta, days: Array.isArray(d.days) ? d.days : [], cycle: d.cycle || null, fixes: Array.isArray(d.fixes) ? d.fixes : [],
        causes: Array.isArray(d.causes) ? d.causes : [], remaining: Array.isArray(d.remaining) ? d.remaining : [] };
}

/** 주기 시작(UTC 0시)부터 읽은 때까지 지난 날 수(소수) */
export function elapsedDays(cycle: UsageCycle): number | null {
    if (!cycle.start || !cycle.checked_at) return null;
    const ms = Date.parse(cycle.checked_at) - Date.parse(`${cycle.start}T00:00:00Z`);
    return Number.isFinite(ms) && ms > 0 ? ms / 864e5 : null;
}

/** 지금까지의 평균 속도로 주기 끝 예상(GB) */
export function projectByCycle(cycle: UsageCycle | null, cycleDays: number): number | null {
    if (!cycle || cycle.egress_gb == null) return null;
    const el = elapsedDays(cycle);
    return el ? (cycle.egress_gb / el) * cycleDays : null;
}

/** 주기 안의 최근 n일 평균(MB). 주기 시작 전 날은 뺀다 */
export function recentAvgMb(days: UsageDay[], n: number, cycleStart?: string | null): number | null {
    const xs = days.filter(d => d.egress_mb != null && (!cycleStart || d.day >= cycleStart)).slice(-n);
    return xs.length ? xs.reduce((t, d) => t + (d.egress_mb as number), 0) / xs.length : null;
}

/** 최근 n일 속도가 남은 날 동안 이어질 때 주기 끝 예상(GB) = 지금 누계 + 평균 × 남은 날 */
export function projectByRecent(days: UsageDay[], cycle: UsageCycle | null, cycleDays: number, n = 3): number | null {
    if (!cycle || cycle.egress_gb == null) return null;
    const el = elapsedDays(cycle), avg = recentAvgMb(days, n, cycle.start);
    if (el == null || avg == null) return null;
    return cycle.egress_gb + (avg / 1000) * Math.max(0, cycleDays - el);
}

export type Verdict = "in" | "over" | "unknown";
export function verdictOf(projectedGb: number | null, quotaGb: number): Verdict {
    return projectedGb == null ? "unknown" : projectedGb <= quotaGb ? "in" : "over";
}

/** 하루 막대 색 판정: 목표(100MB) 아래 · 한도 속도(160MB) 아래 · 넘음 */
export function dayTone(mb: number | null, meta: Pick<UsageMeta, "target_mb" | "daily_quota_mb">): "good" | "near" | "over" | "none" {
    if (mb == null) return "none";
    return mb < meta.target_mb ? "good" : mb <= meta.daily_quota_mb ? "near" : "over";
}
