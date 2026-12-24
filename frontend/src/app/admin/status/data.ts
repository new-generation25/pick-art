import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { dayTime, md } from "@/lib/adminTime";
import { onAdminCacheClear } from "@/lib/adminReadCache";
import { collectorAlertKey, fetchAlertAcks, fetchSurveyRejects, missedRunKey } from "@/lib/alertAcks";
import { surveyRejectAlerts } from "@/lib/surveyRejects";
import { SURVEY_V2 } from "@/lib/venueSurveyDefV2";
import { itemById } from "@/lib/venueSurveyV2";
import {
    ALERT_RULES, checkMissedRun, computeSupply, daysBetween, lastNewByKind, splitCollectorAlerts,
    type Alert, type CollectorAlert, type CollectorRun, type OpsEvent,
} from "@/lib/opsStats";
import { GN_REGIONS } from "@/lib/regions";
import { todayKST } from "@/lib/utils";
import type { SiteVisits } from "@/components/admin/SiteVisitsPanel";
import type { Activity } from "@/components/admin/MemberActivityPanel";

// 운영 현황의 읽기와 경고 계산. 보기(한눈에·이용자·행사·수집)마다 그 보기에 쓰는 것만 읽는다(2026-12-24 화면 통일: 예전에는 한 화면이 전부 읽었다).
// 같은 주소의 읽기는 관리자 읽기 기억(adminReadCache)이 다시 쓰므로 보기를 오가도 다시 받지 않는다.
// 읽지 못한 것은 null 로 남기고 errors 에 적는다. null 을 0건으로 그리지 않는다.

export type MetricRow = {
    kind: string; id: string; group?: string; name?: string; value?: number | null; unit?: string;
    target?: string; status?: string; what?: string; date?: string;
};
export type Snapshot = { name: string; data: { rows?: unknown[] }; updated_at: string };
export type Snaps = Record<string, Snapshot>;

// 이 화면이 쓰는 묶음만(2026-12-23 전송량: 전부 읽으면 약 2.4MB — insta_activity 776KB 등은 다른 화면 것).
// collector_runs 전체(약 1.5MB)는 «수집» 보기를 열 때만, 한눈에의 실행 누락은 메뉴 숫자와 같은 collector_runs_last 로 본다
const BASE_SNAPS = ["insta_metrics", "site_visits", "collector_runs_last", "collector_alerts"];

// 이 화면의 자료를 처음 읽은 시각. 기억을 비우면(새로고침·저장) 다음에 읽는 때로 다시 잡는다
let readAt: Date | null = null;
onAdminCacheClear(() => { readAt = null; });
export const readTime = () => dayTime((readAt ??= new Date()).toISOString());

function reader() {
    const errors: string[] = [];
    const safe = async <T,>(p: Promise<T>): Promise<T | null> => {
        try { return await p; } catch (e) { errors.push((e as Error).message); return null; }
    };
    return { errors, safe };
}

async function readEvents(): Promise<OpsEvent[]> {
    const out: OpsEvent[] = [];
    for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase
            .from("events")
            .select("event_date_start,event_date_end,region,category,poster_image_url,source,created_at,venue_id")
            .eq("status", "PUBLISHED")
            .range(from, from + 999);
        if (error) throw new Error(`행사: ${error.message}`);
        out.push(...((data || []) as OpsEvent[]));
        if (!data || data.length < 1000) return out;
    }
}

async function readSnaps(names: string[]): Promise<Snaps> {
    const { data, error } = await supabase.from("ops_snapshots").select("name,data,updated_at").in("name", names);
    if (error) throw new Error(`수집기가 올린 숫자: ${error.message}`);
    return Object.fromEntries(((data || []) as Snapshot[]).map(s => [s.name, s]));
}

async function readLastRaw(): Promise<string | null> {
    const { data, error } = await supabase.from("raw_posts").select("collected_at")
        .order("collected_at", { ascending: false }).limit(1);
    if (error) throw new Error(`수집분: ${error.message}`);
    return (data?.[0]?.collected_at as string) || null;
}

/** 수집기가 올린 묶음의 rows. 모양이 다르면 빈 목록(contracts/ops-snapshots.md) */
export function snapshotRows<T>(snap: Snapshot | undefined): T[] {
    const rows = snap?.data?.rows;
    return Array.isArray(rows) ? (rows as T[]) : [];
}
export const visitsOf = (snaps: Snaps | null) => snaps?.site_visits?.data as unknown as SiteVisits | undefined;
export const summaryOf = (snaps: Snaps | null) => snapshotRows<MetricRow>(snaps?.insta_metrics).filter(r => r.kind === "summary");

// ───────────────────────── 보기마다 읽는 것 ─────────────────────────

export async function loadOverview() {
    const { errors, safe } = reader();
    const [events, members, memberStamps, lastRawAt, snaps, activity, acks, rejects] = await Promise.all([
        safe(readEvents()),
        safe((async () => {
            const { count, error } = await supabase.from("profiles").select("*", { count: "exact", head: true });
            if (error) throw new Error(`가입 회원: ${error.message || "읽지 못함"}`);
            return count || 0;
        })()),
        safe((async () => {
            const { data, error } = await supabase.from("profiles").select("created_at").order("created_at").limit(5000);
            if (error) throw new Error(`회원 추이: ${error.message}`);
            return (data || []).map(r => r.created_at as string).filter(Boolean);
        })()),
        safe(readLastRaw()),
        safe(readSnaps(BASE_SNAPS)),
        safe((async () => {
            const { data, error } = await supabase.rpc("admin_member_activity");
            if (error) throw new Error(`이용자: ${error.message}`);
            if (!data) throw new Error("이용자: 받은 숫자가 비어 있습니다");
            return data as Activity;
        })()),
        fetchAlertAcks(),
        safe(fetchSurveyRejects().catch(e => { throw new Error(`공간 설문 거절: ${(e as Error).message}`); })),
    ]);
    return { today: todayKST(), nowMs: Date.now(), events, members, memberStamps, lastRawAt, snaps, activity, acks, rejects, errors };
}
export type Overview = Awaited<ReturnType<typeof loadOverview>>;

export async function loadUsers() {
    const { errors, safe } = reader();
    const [snaps, app] = await Promise.all([safe(readSnaps(BASE_SNAPS)), safe(readSnaps(["app_daily"]))]);
    return { snaps, app, errors };
}

export async function loadEvents() {
    const { errors, safe } = reader();
    const [events, districts, snaps, app] = await Promise.all([
        safe(readEvents()),
        safe((async () => {
            const { data, error } = await supabase.from("public_venues").select("id,district").not("district", "is", null).limit(3000);
            if (error) throw new Error(`장소 구·군: ${error.message}`);
            return Object.fromEntries((data || []).map(v => [v.id as string, v.district as string])) as Record<string, string>;
        })()),
        safe(readSnaps(BASE_SNAPS)),
        safe(readSnaps(["app_daily"])),
    ]);
    return { today: todayKST(), events, districts, snaps, app, errors };
}

export async function loadCollect() {
    const { errors, safe } = reader();
    // 수집 단계에서 거름(운영자 2026-12-05 «수집 단계에서 충분히 검증하고 피카데이터로 가져와야지»): 운영자가 보기 전에
    // 판별 대기에 있거나, 판별(Claude)·규칙·정기 실행이 뺀(REJECTED, 반려자가 관리자 이메일이 아님)·중복으로 닫은 글. 최근 7일 수집분
    const since = new Date(Math.floor(Date.now() / 36e5) * 36e5 - 7 * 864e5).toISOString();   // 시간 단위로 잘라 같은 주소가 되게(관리자 읽기 기억에 걸린다)
    const cnt = async (q: PromiseLike<{ count: number | null; error: { message: string } | null }>) => {
        const { count, error } = await q;
        if (error) throw new Error(`수집 단계에서 거름: ${error.message || "읽지 못함"}`);
        return count || 0;
    };
    const [runs, snaps, lastRawAt, screen, rejected7, dup7] = await Promise.all([
        safe(readSnaps(["collector_runs"])),
        safe(readSnaps(BASE_SNAPS)),
        safe(readLastRaw()),
        safe(cnt(supabase.from("raw_posts").select("id", { count: "exact", head: true }).eq("status", "REVIEW").eq("content->>review_bucket", "screen"))),
        safe(cnt(supabase.from("raw_posts").select("id", { count: "exact", head: true }).eq("status", "REJECTED").gte("collected_at", since)
            .or("content->>rejected_by.is.null,content->>rejected_by.not.like.*@*"))),
        safe(cnt(supabase.from("raw_posts").select("id", { count: "exact", head: true }).eq("status", "DUPLICATE").gte("collected_at", since))),
    ]);
    return { runs, snaps, lastRawAt, screen, rejected7, dup7, errors };
}

/** 보기를 열 때 한 번 읽는다. 다 읽으면 옛 주소(#site-visits 등)가 가리키는 묶음으로 옮겨 준다 */
export function useRead<T>(load: () => Promise<T>): T | null {
    const [v, setV] = useState<T | null>(null);
    useEffect(() => {
        let alive = true;
        load().then(r => { if (alive) setV(r); });
        return () => { alive = false; };
    }, [load]);
    useEffect(() => {
        const id = window.location.hash.slice(1);
        if (v && id) document.getElementById(id)?.scrollIntoView();
    }, [v]);
    return v;
}

// ───────────────────────── 경고 ─────────────────────────

/** 공간 설문 제출 거절 + 수집기 경고(켜진 것) + 실행 누락 — «확인»으로 끌 수 있는 줄. 메뉴의 «경고 n»이 세는 것과 같다. text 는 데이터라 글자로만 그린다 */
export function collectorAlerts(o: Overview): { lines: Alert[]; resolved: CollectorAlert[] } {
    const missed = checkMissedRun(snapshotRows<CollectorRun>(o.snaps?.collector_runs_last), o.nowMs);
    const { open, resolved } = splitCollectorAlerts(snapshotRows<CollectorAlert>(o.snaps?.collector_alerts), o.nowMs, 7);
    const lines: Alert[] = [];
    if (missed.state === "missed") {
        lines.push({ level: "bad", href: "#collect", text: `수집기 실행 누락: 마지막 실행 ${dayTime(missed.lastRunAt)} (${Math.round(missed.hours)}시간 전, 기준 ${ALERT_RULES.collectorRunMissHours}시간 · 정기 실행 10:00·16:00)`, ackKey: missedRunKey(missed) });
    }
    for (const c of surveyRejectAlerts(o.rejects || [], id => itemById(SURVEY_V2, id)?.q)) {
        lines.push({ level: "bad", href: "/admin/venue-survey", text: `${c.text} (마지막 ${dayTime(c.since!)})`, ackKey: collectorAlertKey(c) });
    }
    for (const c of open) lines.push({ level: c.level === "bad" ? "bad" : "warn", href: "/admin/sources", text: c.since ? `${c.text} (${dayTime(c.since)} 회차부터)` : c.text, ackKey: collectorAlertKey(c) });
    return { lines, resolved };
}

/** 지금 상태로 판정하는 줄 — 풀리면 저절로 사라져 «확인»이 없다. 읽지 못한 자료로는 판정하지 않는다 */
export function stateAlerts(o: Overview, supply: ReturnType<typeof computeSupply> | null): Alert[] {
    const a: Alert[] = [];
    const hoursSince = (iso: string) => (o.nowMs - new Date(iso).getTime()) / 3600000;
    if (o.events) {
        const lastNew = lastNewByKind(o.events);
        const kq = lastNew.KOPIS ? daysBetween(lastNew.KOPIS, o.today) : null;
        if (kq === null || kq > ALERT_RULES.kopisQuietDays) {
            a.push({ level: "bad", href: "#collect", text: kq === null ? "KOPIS에서 들어온 행사가 없습니다" : `KOPIS 새 공연이 ${kq}일째 0건입니다 (마지막 ${md(lastNew.KOPIS)})` });
        }
        const oq = lastNew["기관 공식"] ? daysBetween(lastNew["기관 공식"], o.today) : null;
        if (oq === null || oq > ALERT_RULES.officialQuietDays) {
            a.push({ level: "bad", href: "#collect", text: oq === null ? "기관 공식 게시판에서 들어온 행사가 없습니다" : `기관 공식 게시판 새 행사가 ${oq}일째 0건입니다` });
        }
    }
    if (o.lastRawAt && hoursSince(o.lastRawAt) > ALERT_RULES.rawQuietHours) {
        a.push({ level: "warn", href: "#collect", text: `마지막 새 수집분이 ${Math.round(hoursSince(o.lastRawAt))}시간 전입니다 (정기 실행 10:00·16:00)` });
    }
    if (supply?.emptyRegions.length) {
        a.push({ level: "warn", href: "#spread", text: `활성 행사가 없는 시군: ${supply.emptyRegions.join(", ")}` });
    }
    if (o.snaps) {
        const snap = o.snaps.insta_metrics;
        if (!snap) {
            a.push({ level: "warn", text: "인스타 운영 숫자가 아직 올라오지 않았습니다 (정기 실행의 «인스타 숫자 올리기»)" });
        } else if (hoursSince(snap.updated_at) > ALERT_RULES.snapshotStaleHours) {
            a.push({ level: "warn", href: "/admin/insta#metrics", text: `인스타 운영 숫자가 ${Math.round(hoursSince(snap.updated_at))}시간 전 것입니다` });
        }
    }
    for (const m of summaryOf(o.snaps).filter(m => m.status === "warn")) {
        a.push({ level: "warn", href: "/admin/insta#metrics", text: `인스타 ${m.name}: ${m.value}${m.unit || ""} (${m.target})` });
    }
    for (const e of o.errors) a.push({ level: "bad", text: `읽기 실패 — ${e}` });
    return a;
}

export const supplyOf = (events: OpsEvent[] | null, today: string) => events && computeSupply(events, today, GN_REGIONS);
