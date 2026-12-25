import { supabase } from "@/lib/supabase";
import { checkMissedRun, latestRunRows, splitCollectorAlerts, type CollectorAlert, type CollectorRun, type MissedRun } from "@/lib/opsStats";
import { todayKST } from "@/lib/utils";
import { SHOW_SUBCATEGORY } from "@/lib/categories";
import { collectorAlertKey, fetchAlertAcks, fetchSurveyRejects, missedRunKey } from "@/lib/alertAcks";
import { surveyRejectAlerts, type SurveyRejectRow } from "@/lib/surveyRejects";
import { POSTER_HOLDS } from "@/lib/collectedKind";

/**
 * 관리자 «오늘 할 일»과 메뉴 숫자에 쓰는 대기 건수 (specs/019 A1·A2).
 * 사람 몫만 센다: 자동화(정기 실행)가 판단하지 못해 넘긴 것과 사람이 보낸 것.
 * 건수는 count 질의로 세므로 1,000줄 한계에 걸리지 않는다. 한 종류가 실패해도 나머지는 보여 준다(errors).
 */
export type QueueGroup = "publish" | "received" | "refine" | "sources";
export type QueueItem = {
    key: string;
    group: QueueGroup;
    label: string;
    hint: string;            // 무엇인지 한 줄
    count: number;
    oldest: string | null;   // 가장 오래 기다린 것의 날짜(ISO). 모르면 null
    href: string;
};
export type RoutineLine = {
    missed: MissedRun;            // 마지막 정기 실행이 언제였는지
    openAlerts: CollectorAlert[]; // 켜진 경고(수집기 경고 + 공간 설문 제출 거절)
    lastRunFailed: number;        // 마지막 회차에서 실패한 출처 수
    lastRunSources: number;       // 마지막 회차에서 본 출처 수
};
export type AdminCounts = { loadedAt: string; items: QueueItem[]; routine: RoutineLine; errors: string[] };

export const GROUP_LABEL: Record<QueueGroup, string> = { publish: "공개 판단", received: "받은 것", refine: "정보 다듬기", sources: "출처·단체" };

type Counted = { count: number; oldest: string | null };

async function reviewBucket(bucket: string): Promise<Counted> {
    // 공개 승인해 다음 실행을 기다리는 글은 세지 않는다(승인 뒤 검증에 걸린 글은 센다) — 공개 판단 목록과 같은 기준
    const base = () => supabase.from("raw_posts").select("collected_at", { count: "exact" }).eq("status", "REVIEW").eq("content->>review_bucket", bucket)
        .or("content->>publish_approved_at.is.null,content->>publish_failed_at.not.is.null");
    const { data, count, error } = await base().order("collected_at", { ascending: true }).limit(1);
    if (error) throw new Error(error.message);
    return { count: count || 0, oldest: (data?.[0]?.collected_at as string) || null };
}

/** 사람 판단에 들어가는 웹·블로그·KOPIS 수집분: 공개일만 기다리는 것(ready_waiting_date)·이미 끝난 것·아직 검사 전(60일 뒤 행사)은 빼고
 *  (화면 lib/collectedKind.ts kindOf·needsHuman 과 같은 기준, 운영자 2026-12-06) */
async function collectedHuman(today: string): Promise<Counted> {
    const edge = new Date(Date.parse(`${today}T00:00:00Z`) + 60 * 86400000).toISOString().slice(0, 10);   // 공개 범위 끝(오늘+60일)
    const { data, count, error } = await supabase.from("raw_posts").select("collected_at", { count: "exact" })
        .in("status", ["COLLECTED", "PENDING"])
        .or("content->publish_hold->>reason.is.null,content->publish_hold->>reason.neq.ready_waiting_date")
        .or(`content->ai_suggestion->>date_end.is.null,content->ai_suggestion->>date_end.gte.${today}`)
        // 아직 때가 아님 = 시작이 60일 뒤이고 멈춘 이유가 없거나 «쉬는 출처»·«포스터 없음»(승인한 글은 셈)
        .or(`content->ai_suggestion->>date_start.is.null,content->ai_suggestion->>date_start.lte.${edge},and(content->publish_hold->>reason.not.is.null,content->publish_hold->>reason.not.in.(paused_source,${POSTER_HOLDS.join(",")})),and(content->publish_hold->>reason.in.(${POSTER_HOLDS.join(",")}),content->>publish_approved_at.not.is.null)`)
        .order("collected_at", { ascending: true }).limit(1);
    if (error) throw new Error(error.message);
    return { count: count || 0, oldest: (data?.[0]?.collected_at as string) || null };
}

async function collectedWaiting(): Promise<Counted> {
    const { data, count, error } = await supabase.from("raw_posts").select("collected_at", { count: "exact" })
        .in("status", ["COLLECTED", "PENDING"])
        // «자동 공개 대기» = 검사(링크·중복·포스터)를 통과하고 공개일만 기다리는 글만(운영자 2026-11-29) — 공개 판단 탭 숫자와 같은 기준
        .eq("content->publish_hold->>reason", "ready_waiting_date")
        .order("collected_at", { ascending: true }).limit(1);
    if (error) throw new Error(error.message);
    return { count: count || 0, oldest: (data?.[0]?.collected_at as string) || null };
}

async function byCreated(table: string, apply: (q: any) => any): Promise<Counted> {   // eslint-disable-line @typescript-eslint/no-explicit-any
    const { data, count, error } = await apply(supabase.from(table).select("created_at", { count: "exact" }))
        .order("created_at", { ascending: true }).limit(1);
    if (error) throw new Error(error.message);
    return { count: count || 0, oldest: (data?.[0]?.created_at as string) || null };
}

async function countOnly(table: string, apply: (q: any) => any): Promise<number> {   // eslint-disable-line @typescript-eslint/no-explicit-any
    const { count, error } = await apply(supabase.from(table).select("id", { count: "exact", head: true }));
    if (error) throw new Error(error.message);
    return count || 0;
}

export async function fetchAdminCounts(): Promise<AdminCounts> {
    const errors: string[] = [];
    const safe = async <T,>(name: string, p: Promise<T>, fallback: T): Promise<T> => {
        try { return await p; } catch (e) { errors.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); return fallback; }
    };
    const zero: Counted = { count: 0, oldest: null };
    const today = todayKST();

    const [candidate, human, consent, collected, leaflets, reports, partners, spaces, genre, venuesPending, venuesFailed, placeholders, snaps, rejects] = await Promise.all([
        safe("공개 후보", reviewBucket("candidate"), zero),
        safe("사람 판단", Promise.all([reviewBucket("human"), collectedHuman(today)]).then(([a, b]) => ({ count: a.count + b.count, oldest: [a.oldest, b.oldest].filter(Boolean).sort()[0] || null })), zero),
        safe("동의 필요", reviewBucket("consent"), zero),
        safe("자동 공개 대기", collectedWaiting(), zero),
        safe("리플렛", byCreated("leaflet_submissions", q => q.in("status", ["uploaded", "read"])), zero),
        safe("신고·제보", byCreated("reports", q => q.eq("status", "new")), zero),
        safe("협약 신청", byCreated("partner_agreements", q => q.or("status.eq.new,and(withdraw_requested_at.not.is.null,status.neq.withdrawn)")), zero),
        safe("공간 고치기", (async () => {
            const { data, error } = await supabase.rpc("admin_space_todo");
            if (error) throw new Error(error.message);
            return data as Counted;
        })(), zero),
        safe("세부 갈래", countOnly("events", q => q.eq("status", "PUBLISHED").eq("subcategory_pending", true).gte("event_date_end", today)), 0),
        safe("장소 확인", countOnly("venues", q => q.eq("geo_status", "pending")), 0),
        safe("장소 찾지 못함", countOnly("venues", q => q.eq("geo_status", "failed")), 0),
        safe("안내 그림 후보", (async () => {
            const { data, error } = await supabase.rpc("poster_dup_candidates", { p_min: 4 });
            if (error) throw new Error(error.message);
            return ((data || []) as { marked: boolean }[]).filter(r => !r.marked).length;
        })(), 0),
        safe("실행 기록", (async () => {
            // 마지막 회차만 담은 collector_runs_last 를 읽는다(2026-12-23 전송량: collector_runs 전체 약 1.5MB 를 관리자 화면을 열 때·승인할 때마다 읽었다).
            // 메뉴 숫자는 마지막 회차 줄과 그 시각만 쓴다(latestRunRows·checkMissedRun)
            const { data, error } = await supabase.from("ops_snapshots").select("name,data").in("name", ["collector_runs_last", "collector_alerts"]);
            if (error) throw new Error(error.message);
            return Object.fromEntries((data || []).map(r => [r.name as string, (r.data as { rows?: unknown[] } | null)?.rows || []]));
        })(), {} as Record<string, unknown[]>),
        safe("공간 설문 거절", fetchSurveyRejects(), [] as SurveyRejectRow[]),
    ]);

    const runs = (snaps["collector_runs_last"] || []) as CollectorRun[];
    const alerts = (snaps["collector_alerts"] || []) as CollectorAlert[];
    const last = latestRunRows(runs).filter(r => r.kind !== "publish");
    // 운영자가 «확인»한 경고는 세지 않는다(운영자 2026-11-28 «확인 하면 없어지는 걸로»)
    const acks = await fetchAlertAcks();
    const missedRaw = checkMissedRun(runs, Date.now());
    const routine: RoutineLine = {
        missed: missedRaw.state === "missed" && acks.has(missedRunKey(missedRaw)) ? { ...missedRaw, state: "ok" } : missedRaw,
        openAlerts: [...surveyRejectAlerts(rejects), ...splitCollectorAlerts(alerts, Date.now(), 7).open].filter(a => !acks.has(collectorAlertKey(a))),
        lastRunFailed: last.filter(r => (r.status || "").toUpperCase().includes("FAIL")).length,
        lastRunSources: last.length,
    };

    const items: QueueItem[] = [
        { key: "candidate", group: "publish", label: "공개 후보", hint: "인스타 · 기관 계정이고 날짜·장소가 있는 것", ...candidate, href: "/admin/inbox?tab=candidate" },
        { key: "human", group: "publish", label: "사람 판단", hint: "인스타 글(날짜 없음·정보 계정)과 자동으로 공개되지 않는 누리집·블로그·KOPIS 수집분(날짜 없음·포스터 없음·검증에서 멈춤). 60일 뒤 행사(아직 검사 전)는 세지 않음", ...human, href: "/admin/inbox?tab=human" },
        { key: "consent", group: "publish", label: "동의 필요", hint: "소규모 단체·예술인 게시물 — 허락을 받아야 실림", ...consent, href: "/admin/inbox?tab=consent" },
        { key: "collected", group: "publish", label: "자동 공개 대기", hint: "검사를 통과하고 공개일만 기다리는 것 — 할 일 없음", ...collected, href: "/admin/inbox?tab=pending" },
        { key: "leaflets", group: "received", label: "리플렛", hint: "사이트·카카오톡으로 받은 리플렛", ...leaflets, href: "/admin/leaflets" },
        { key: "reports", group: "received", label: "신고·제보", hint: "오류 신고와 행사 제보", ...reports, href: "/admin/reports" },
        { key: "partners", group: "received", label: "협약 신청", hint: "단체 동의 양식과 철회 요청", ...partners, href: "/admin/partners" },
        { key: "spaces", group: "sources", label: "공간 고치기", hint: "공간이 보낸 «다른 것이 달라요»와 아직 보지 않은 고침", ...spaces, href: "/admin/venue-survey#edits" },
        { key: "genre", group: "refine", label: "세부 갈래", hint: "규칙으로 정하지 못한 진행 중 행사", count: genre, oldest: null, href: "/admin/refine#genre-pending" },
        { key: "venues", group: "refine", label: "장소 확인", hint: `후보에서 고르기${venuesFailed ? ` · 찾지 못함 ${venuesFailed}곳은 따로` : ""}`, count: venuesPending, oldest: null, href: "/admin/venues" },
        { key: "placeholders", group: "refine", label: "안내 그림 후보", hint: "여러 행사에 같은 그림 — 포스터가 아닐 수 있음", count: placeholders, oldest: null, href: "/admin/refine#placeholder-images" },
    ];
    return { loadedAt: new Date().toISOString(), items, routine, errors };
}

/** 메뉴 숫자 (운영자 2026-11-29 5개 메뉴): 공개 판단 = 공개 후보·사람 판단·동의 필요·자동 공개 대기, 받은 것 = 리플렛·신고·제보·협약 신청,
 *  행사 = 세부 갈래·장소 확인·안내 그림 후보, 출처·단체 = 공간 고치기(숫자는 그 내용이 있는 메뉴에만 붙인다 — 운영자 2026-12-25 «받은것이 1인데 들어가보면 내용이 없어»), 현황 = 켜진 경고 수 */
export type MenuBadges = { publish: number; received: number; events: number; sources: number; status: number };
export function menuBadges(c: AdminCounts | null): MenuBadges {
    if (!c) return { publish: 0, received: 0, events: 0, sources: 0, status: 0 };
    // 세부 갈래는 이용자에게 보이지 않을 때(SHOW_SUBCATEGORY=false) 할 일 숫자에 넣지 않는다. 목록·고치기는 그대로 둔다
    const sum = (g: QueueGroup) => c.items.filter(i => i.group === g && (SHOW_SUBCATEGORY || i.key !== "genre")).reduce((n, i) => n + i.count, 0);
    return {
        publish: sum("publish"), received: sum("received"), events: sum("refine"), sources: sum("sources"),
        status: c.routine.openAlerts.length + (c.routine.missed.state === "missed" ? 1 : 0),
    };
}
