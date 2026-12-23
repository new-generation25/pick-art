"use client";

// 출처·단체 › 출처 (specs/019 A0·A5). 정기 실행(매일 10:00·16:00)이 읽는 곳의 목록. 출처마다 수집 주기(whitelist.schedule)가 있어 그날 차례인 곳만 읽는다.
//   건강 상태: 마지막 회차 결과, 발견 0건이 이어진 횟수, 정의 만료 의심, 켜진 경고 → «살펴볼 것»에 모은다
//   동의 단계(인스타 계정): 없음·임시·상시·철회 — 소규모 단체·예술인 게시물을 싣는 조건
//   쉬게 함(웹·블로그): 이유를 적으면 정기 실행이 건너뛰고 경고를 켜지 않는다
// 운영 주소에서는 이 PC의 수집기를 직접 돌릴 수 없어 «지금 실행»은 두지 않는다.
// 탭 «통계»(#stats): 예전 docs/plan/sources_db.html 의 숫자·그래프를 여기로 옮겼다(운영자 2026-11-29). 막대를 누르면 «목록»이 걸러진다.

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { Plus, Trash2, Edit2 } from "lucide-react";
import { ActionIcon, Button, Select, TextInput } from "@mantine/core";
import { AdminModal, Chip, Chips, Empty, ErrorNote, FilterBar, Fold, List, Loading, MoreButton, PageHead, Pill, ResultLine, Row, SearchBox, SectionHead, SelectPill, Tabs, useNotice } from "@/components/admin/ui";
import { runStatusTone, splitCollectorAlerts, type CollectorAlert, type CollectorRun } from "@/lib/opsStats";
import { dayTime } from "@/lib/adminTime";
import { todayKST } from "@/lib/utils";
import { CONSENT_HINT, CONSENT_LABEL, type Consent } from "../inbox/ConsentGroups";
import { consentRank, fetchSiteConsents, instaHandle, SITE_CONSENT_HINT, SITE_CONSENT_LABEL, type SiteConsent } from "@/lib/siteConsent";
import { BIG_ORDER, FIELDS, GN, ROLE_KO, TYPE_KO, bigOf, fieldLabel, fieldOf, matchField, matchRegion, regionLabel, roleOf, scheduleLabel } from "@/lib/sourceStats";
import { normName, sourceSpace } from "@/lib/orgClass";
import { readAll } from "@/lib/readAll";
import { SourceVsOrg } from "../orgs/OrgDirectory";
import SourceStatsView, { type SourcePick } from "./SourceStatsView";

interface SourceItem {
    id: string;
    name?: string;
    value: string;
    type: string;
    created_at: string;
    role?: string | null;          // official 기관 · group 단체 · artist 예술인 · informant 정보 계정 · dormant 휴면
    score?: number | null;         // 인스타그램 계정 채점(100점)
    score_detail?: string | null;  // 채점 근거
    consent: Consent;
    consent_at: string | null;
    consent_evidence: string | null;
    paused_reason: string | null;
    field?: string | null;         // 분야(연극·전시…). 통계·거르기는 lib/sourceStats.ts 규칙으로 읽는다
    region?: string | null;        // 부산 / 경남 시·군 / «경남»(시군 미상) — collector/tools/fill_source_region.py
    district?: string | null;      // 부산 구·군
    schedule?: string | null;      // 수집 주기(collector/schedule_due.py): daily · mon,thu · monthly · off
}

const TYPE_OPTIONS = [
    { value: "webpage", label: "누리집(행사 게시판)" },
    { value: "naver_blog", label: "네이버 블로그" },
    { value: "instagram", label: "인스타그램" },
];
type Filter = "watch" | "webpage" | "naver_blog" | "instagram" | "all";
// 보기(운영자 2026-11-29 «출처를 공연장, 전시장, 단체, 개인 그리고 분야별로 볼수 있도록»): 구분(whitelist.role)과 공간(이름·장소 목록, lib/orgClass sourceSpace)
type KindView = "" | "공연장" | "전시장" | "기관" | "단체" | "작가" | "제보" | "field";
const KIND_ORDER: Exclude<KindView, "" | "field">[] = ["공연장", "전시장", "기관", "단체", "작가", "제보"];
const KIND_LABEL: Record<string, string> = { 작가: "개인(작가)", 제보: "제보 계정" };
const SHOW = 60;
const FIELD_SHOW = 10;   // 분야별 보기에서 분야마다 먼저 보이는 수
/** 찾기가 되는 고르기(Mantine Select)를 SelectPill 과 같은 모양으로 */
const searchPill = (on: boolean) => `[&_input]:!text-[13.5px] [&_input::placeholder]:!text-ink [&_input::placeholder]:!opacity-100 ${on ? "[&_input]:!border-accent [&_input]:!font-semibold" : "[&_input]:!border-line"}`;
type Health = { last?: CollectorRun; zeroStreak: number; alert?: string };

/** 출처 이름별 건강 상태: 마지막 회차 줄, 발견 0건이 최근 몇 회 이어졌는지 */
function healthBySource(runs: CollectorRun[], alerts: CollectorAlert[]): Map<string, Health> {
    const by = new Map<string, CollectorRun[]>();
    for (const r of runs) if (r?.source && r.run_at) by.set(r.source, [...(by.get(r.source) || []), r]);
    const open = splitCollectorAlerts(alerts, Date.now(), 7).open;
    const out = new Map<string, Health>();
    for (const [name, list] of by) {
        list.sort((a, b) => Date.parse(b.run_at) - Date.parse(a.run_at));
        let zero = 0;
        for (const r of list) { if (runStatusTone(r.status) === "ok" && (r.found ?? 0) === 0 && !(r.note || "").includes("일시 중지")) zero++; else break; }
        // collector_runs_by_source 는 출처마다 마지막 줄 하나에 연속 횟수(zero_streak)를 담아 온다(collector/ops_log.by_source_rows, 같은 계산)
        const pre = (list[0] as CollectorRun & { zero_streak?: number }).zero_streak;
        out.set(name, { last: list[0], zeroStreak: typeof pre === "number" ? pre : zero, alert: open.find(a => a.target === name)?.text });
    }
    return out;
}

/** 실행 기록은 출처 이름으로 남는다. 인스타 계정은 계정별 기록이 없어(한 묶음으로 수집) 같은 이름의 웹 출처 기록을 붙이지 않는다 */
const healthOf = (health: Map<string, Health>, i: { type: string; name?: string }) => i.type === "instagram" ? undefined : health.get(i.name || "");

const needsLook = (h: Health | undefined, paused: boolean) => !!h && !paused && (runStatusTone(h.last?.status) === "bad" || !!h.last?.expired_def || h.zeroStreak >= 2 || !!h.alert);

export default function SourcesPage() {
    const notice = useNotice();
    const [items, setItems] = useState<SourceItem[]>([]);
    const [health, setHealth] = useState<Map<string, Health>>(new Map());
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState("");
    const [runsRead, setRunsRead] = useState(true);   // 실행 기록을 읽었는지. 못 읽었으면 «살펴볼 것 0»으로 보이지 않는다
    const [searchTerm, setSearchTerm] = useState("");
    const [filter, setFilter] = useState<Filter>("watch");
    const [consentFilter, setConsentFilter] = useState<Consent | "">("");
    const [consentFirst, setConsentFirst] = useState(false);   // 동의 받은 계정을 위로
    const [site, setSite] = useState<Record<string, SiteConsent>>({});
    useEffect(() => { let off = false; (async () => { const m = await fetchSiteConsents(); if (!off) setSite(m); })(); return () => { off = true; }; }, []);
    const [shown, setShown] = useState(SHOW);
    const [tab, setTab] = useState<"list" | "stats">("list");
    const [regionFilter, setRegionFilter] = useState("");
    const [fieldFilter, setFieldFilter] = useState("");
    const [kindView, setKindView] = useState<KindView>("");
    // 공연장·전시장·분야별로 볼 때만 구분(기관·단체·작가·제보)을 한 번 더 거를 수 있다(구분 자체는 «보기»에서 고른다)
    const [roleFilter, setRoleFilter] = useState("");
    const crossRole = kindView === "공연장" || kindView === "전시장" || kindView === "field";
    const [openFields, setOpenFields] = useState<Set<string>>(new Set());   // 분야별 보기에서 모두 편 분야
    const [venueNames, setVenueNames] = useState<Set<string>>(new Set());
    useEffect(() => {
        const sync = () => setTab(window.location.hash === "#stats" ? "stats" : "list");
        sync();
        window.addEventListener("hashchange", sync);
        return () => window.removeEventListener("hashchange", sync);
    }, []);
    const goTab = (t: "list" | "stats") => {
        setTab(t);
        try { history.replaceState(null, "", t === "stats" ? "#stats" : window.location.pathname + window.location.search); } catch { /* 주소만 못 바꿈 */ }
    };
    /** 통계 막대를 누르면 목록을 그 조건만으로 연다(남아 있던 거르기는 비운다 — 막대 숫자와 목록 수가 같게) */
    const pick = (p: SourcePick) => {
        setFilter("all"); setConsentFilter(""); setSearchTerm(""); setShown(SHOW); setConsentFirst(false);
        setKindView(((p.role && ROLE_KO[p.role]) || "") as KindView); setRegionFilter(p.region || ""); setFieldFilter(p.field || "");
        goTab("list");
        window.scrollTo({ top: 0 });
    };

    const [isModalOpen, setIsModalOpen] = useState(false);
    const [editingItem, setEditingItem] = useState<SourceItem | null>(null);
    const [form, setForm] = useState({ name: "", value: "", type: "webpage", consent: "none" as Consent, consent_evidence: "", paused_reason: "" });
    const [deleting, setDeleting] = useState<SourceItem | null>(null);
    const [saveError, setSaveError] = useState("");

    const fetchItems = useCallback(async () => {
        const [w, snap, vn] = await Promise.all([
            // 1,000행씩 끝까지(12/23: 1,390곳 중 최신 1,000곳만 보였다). created_at 이 같은 줄이 있어 id 로 한 번 더 정렬
            readAll<SourceItem>((from, to) => supabase.from("whitelist").select("id,name,value,type,created_at,role,score,score_detail,consent,consent_at,consent_evidence,paused_reason,field,region,district,schedule")
                .order("created_at", { ascending: false }).order("id").range(from, to)),
            // 출처별 마지막 실행만 담은 작은 묶음(약 55KB)을 읽는다 — collector_runs 전체(약 1.5MB)를 열 때마다 읽었다(2026-12-23 전송량)
            supabase.from("ops_snapshots").select("name,data").in("name", ["collector_runs_by_source", "collector_alerts"]),
            supabase.from("venues").select("name,aliases").limit(3000),
        ]);
        setError(w.error ? `출처를 읽지 못했습니다: ${w.error}` : [snap.error && `실행 기록을 읽지 못해 «살펴볼 것»을 가를 수 없습니다: ${snap.error.message}`, vn.error && `장소 목록을 읽지 못해 공연장·전시장 수가 모자랄 수 있습니다: ${vn.error.message}`].filter(Boolean).join(" / "));
        setRunsRead(!snap.error);
        setItems(w.data);
        const rowsOf = (name: string) => ((snap.data || []).find(r => r.name === name)?.data as { rows?: unknown[] } | undefined)?.rows || [];
        let runs = rowsOf("collector_runs_by_source");
        if (!(snap.data || []).some(r => r.name === "collector_runs_by_source")) {   // PC 가 아직 작은 묶음을 쓰기 전이면 예전처럼 전체를 읽는다
            const full = await supabase.from("ops_snapshots").select("data").eq("name", "collector_runs").maybeSingle();
            runs = ((full.data?.data as { rows?: unknown[] } | undefined)?.rows) || [];
        }
        setHealth(healthBySource(runs as CollectorRun[], rowsOf("collector_alerts") as CollectorAlert[]));
        setVenueNames(new Set(((vn.data || []) as { name: string; aliases: string[] | null }[]).flatMap(v => [v.name, ...(v.aliases || [])]).filter(Boolean).map(normName)));
        setIsLoading(false);
    }, []);

    useEffect(() => { (async () => { await fetchItems(); })(); }, [fetchItems]);

    const openModal = (item?: SourceItem) => {
        setEditingItem(item || null);
        setForm(item
            ? { name: item.name || "", value: item.value || "", type: item.type || "webpage", consent: item.consent || "none", consent_evidence: item.consent_evidence || "", paused_reason: item.paused_reason || "" }
            : { name: "", value: "", type: filter === "all" || filter === "watch" ? "webpage" : filter, consent: "none", consent_evidence: "", paused_reason: "" });
        setSaveError("");
        setIsModalOpen(true);
    };

    const handleSave = async () => {
        if (!form.value.trim()) { setSaveError("주소를 넣어 주세요."); return; }
        const insta = form.type === "instagram";
        if (insta && form.consent !== "none" && !form.consent_evidence.trim()) { setSaveError("동의 근거(받은 댓글·DM 주소나 받은 날)를 적어 주세요."); return; }
        const payload: Record<string, unknown> = { name: form.name.trim(), value: form.value.trim(), type: form.type };
        if (insta) {
            const changed = !editingItem || editingItem.consent !== form.consent;
            payload.consent = form.consent;
            payload.consent_evidence = form.consent === "none" ? null : form.consent_evidence.trim().slice(0, 500);
            if (changed) payload.consent_at = form.consent === "none" ? null : todayKST();
        } else {
            payload.paused_reason = form.paused_reason.trim().slice(0, 300) || null;
        }
        const result = editingItem
            ? await supabase.from("whitelist").update(payload).eq("id", editingItem.id).select("id")
            : await supabase.from("whitelist").insert([payload]).select("id");
        if (result.error || !result.data?.length) { setSaveError(result.error?.message || "저장하지 못했습니다(권한 확인)"); return; }
        setIsModalOpen(false);
        fetchItems();
    };

    const handleDelete = async () => {
        if (!deleting) return;
        const { error: err } = await supabase.from("whitelist").delete().eq("id", deleting.id);
        if (err) notice.bad(`지우지 못했습니다: ${err.message}`);
        setDeleting(null);
        fetchItems();
    };

    /** 출처마다 공간·구분: 공간은 이름과 장소 목록으로(lib/orgClass), 구분은 whitelist.role(lib/sourceStats roleOf: 단체·작가·기관·제보·휴면·미분류) */
    const kindOf = useMemo(() => {
        const m = new Map<string, { space: "공연장" | "전시장" | null; role: string }>();
        for (const i of items) m.set(i.id, { space: sourceSpace(i.name || "", i.role, venueNames, bigOf(fieldOf(i)) === "전시"), role: roleOf(i) });
        return m;
    }, [items, venueNames]);
    const matchKind = useCallback((i: SourceItem) => {
        if (!kindView || kindView === "field") return true;
        const k = kindOf.get(i.id);
        return kindView === "공연장" || kindView === "전시장" ? k?.space === kindView : k?.role === kindView;
    }, [kindView, kindOf]);
    const kindCounts = useMemo(() => {
        const c: Record<string, number> = {};
        for (const i of items) {
            const k = kindOf.get(i.id);
            if (!k) continue;
            if (k.space) c[k.space] = (c[k.space] || 0) + 1;
            c[k.role] = (c[k.role] || 0) + 1;
        }
        return c;
    }, [items, kindOf]);

    const counts = useMemo(() => {
        const c: Record<string, number> = { watch: 0 };
        for (const i of items) {
            c[i.type] = (c[i.type] || 0) + 1;
            if (needsLook(healthOf(health, i), !!i.paused_reason)) c.watch++;
        }
        return c;
    }, [items, health]);

    const list = useMemo(() => {
        const s = searchTerm.trim().toLowerCase();
        const out = items
            .filter(i => filter === "all" || (filter === "watch" ? needsLook(healthOf(health, i), !!i.paused_reason) : i.type === filter))
            .filter(i => !consentFilter || (i.type === "instagram" && i.consent === consentFilter))
            .filter(i => matchRegion(i, regionFilter) && matchField(i, fieldFilter) && matchKind(i))
            .filter(i => !crossRole || !roleFilter || kindOf.get(i.id)?.role === roleFilter)
            .filter(i => !s || i.name?.toLowerCase().includes(s) || i.value?.toLowerCase().includes(s));
        if (!consentFirst) return out;
        // 동의 받은 계정 먼저: 확정 동의 → 상시 → 임시 → 사이트 신청 → 없음 → 철회 (인스타가 아닌 출처는 그 뒤, 원래 순서 유지)
        const rank = (i: typeof out[number]) => i.type === "instagram" ? consentRank(i.consent, site[instaHandle(i.value)]) : 9;
        return out.map((i, n) => ({ i, n })).sort((a, b) => rank(a.i) - rank(b.i) || a.n - b.n).map(x => x.i);
    }, [items, filter, consentFilter, searchTerm, health, consentFirst, site, regionFilter, fieldFilter, matchKind, crossRole, roleFilter, kindOf]);

    /** 분야별 보기: 출처 분야(lib/sourceStats FIELDS 순서) → 복합 → 분야 미기록 */
    const byField = useMemo(() => {
        if (kindView !== "field") return [];
        const g = new Map<string, SourceItem[]>();
        for (const i of list) { const f = fieldOf(i); g.set(f, [...(g.get(f) || []), i]); }
        const order = [...FIELDS.filter(f => f !== "복합"), "복합", ""];
        return order.filter(f => g.has(f)).map(f => ({ key: f || "-", label: f ? (f === "복합" ? "복합(여러 분야)" : `${bigOf(f) ? `${bigOf(f)} · ` : ""}${fieldLabel(f)}`) : "분야 미기록", rows: g.get(f)! }));
    }, [kindView, list]);

    // 거르기 칸의 고를 거리: 지금 목록에 있는 지역·분야만
    const regionOptions = useMemo(() => {
        const gus = [...new Set(items.filter(i => i.region === "부산" && i.district).map(i => i.district!))].sort((a, b) => a.localeCompare(b, "ko"));
        const cities = GN.filter(c => items.some(i => i.region === c));
        return [
            { group: "부산", items: [{ value: "b:", label: "부산 전체" }, ...gus.map(g => ({ value: `b:${g}`, label: `부산 ${g}` })), ...(items.some(i => i.region === "부산" && !i.district) ? [{ value: "b:-", label: "부산 구 미상" }] : [])] },
            { group: "경남", items: [{ value: "g:", label: "경남 전체" }, ...cities.map(c => ({ value: `g:${c}`, label: c })), ...(items.some(i => i.region === "경남") ? [{ value: "g:-", label: "경남 시군 미상" }] : [])] },
            ...(items.some(i => !i.region) ? [{ group: "그 밖", items: [{ value: "none", label: "지역 미상" }] }] : []),
        ];
    }, [items]);
    const fieldOptions = useMemo(() => {
        const have = new Set(items.map(fieldOf));
        const rest = [...(have.has("복합") ? [{ value: "f:복합", label: "복합(여러 분야)" }] : []), ...(have.has("") ? [{ value: "f:", label: "분야 미기록" }] : [])];
        return [
            ...BIG_ORDER.filter(b => FIELDS.some(f => bigOf(f) === b && have.has(f))).map(b => ({
                group: b, items: [{ value: `big:${b}`, label: `${b} 전체` }, ...FIELDS.filter(f => bigOf(f) === b && have.has(f)).map(f => ({ value: `f:${f}`, label: fieldLabel(f) }))],
            })),
            ...(rest.length ? [{ group: "그 밖", items: rest }] : []),
        ];
    }, [items]);

    const failed = !!error && !items.length;   // 출처를 읽지 못했을 때는 0을 보이지 않는다
    const n = (v: number | undefined) => isLoading || failed ? null : v || 0;
    const reset = () => setShown(SHOW);
    const withConsent = filter === "instagram" || filter === "all";

    const row = (item: SourceItem) => {
        const h = healthOf(health, item);
        const run = h?.last;
        const tone = run ? runStatusTone(run.status) : null;
        const st = item.type === "instagram" ? site[instaHandle(item.value)] : undefined;
        const role = item.role ? ROLE_KO[item.role] : "";
        return (
            <Row key={item.id} title={item.name || item.value}
                badges={<>
                    {st && <Pill tone={st.status === "confirmed" ? "ok" : "warn"} title={SITE_CONSENT_HINT[st.status]}>{SITE_CONSENT_LABEL[st.status]}</Pill>}
                    {item.type === "instagram" && item.consent !== "none" && (
                        <Pill tone={item.consent === "withdrawn" ? "plain" : "ok"} title={`${CONSENT_HINT[item.consent]}${item.consent_at ? ` (${item.consent_at})` : ""}`}>{CONSENT_LABEL[item.consent]}</Pill>
                    )}
                    {item.paused_reason && <Pill>쉬는 중</Pill>}
                    <span className="-my-1 ml-auto flex gap-1">
                        <ActionIcon variant="subtle" color="gray" aria-label="고치기" title="고치기" onClick={() => openModal(item)}><Edit2 size={15} /></ActionIcon>
                        <ActionIcon variant="subtle" color="red" aria-label="지우기" title="지우기" onClick={() => setDeleting(item)}><Trash2 size={15} /></ActionIcon>
                    </span>
                </>}
                meta={<>
                    <span title={item.value} className="line-clamp-2 sm:line-clamp-1">
                        {[TYPE_KO[item.type] || item.type, role, regionLabel(item), fieldOf(item) && fieldLabel(fieldOf(item)), `수집 ${scheduleLabel(item.schedule)}`, item.score != null && `${item.score}점`, item.value.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")].filter(Boolean).join(" · ")}
                    </span>
                    {item.paused_reason && <span className="block">쉬는 이유: {item.paused_reason}</span>}
                    {run && (
                        <span className={`block ${tone === "bad" ? "font-semibold text-bad" : needsLook(h, !!item.paused_reason) ? "font-semibold text-warn" : ""}`}>
                            마지막 실행 {dayTime(run.run_at)} · {tone === "ok" ? `발견 ${run.found ?? 0}건(새 ${run.new ?? 0})` : (run.note || run.status || "기록 없음")}
                            {run.expired_def ? " · 정의 만료 의심" : ""}
                            {h && h.zeroStreak >= 2 ? ` · 발견 0건 ${h.zeroStreak}회 연속` : ""}
                        </span>
                    )}
                </>}>
                {item.score_detail && <Fold title="채점 근거" className="mt-0" lazy><p className="text-[13px] leading-relaxed text-ink-soft [overflow-wrap:anywhere]">{item.score_detail}</p></Fold>}
            </Row>
        );
    };

    return (
        <div className="pb-10">
            <PageHead title="출처" desc="정기 실행(매일 10:00·16:00)이 읽는 곳입니다."
                right={tab === "list" && <Button size="xs" leftSection={<Plus size={14} />} onClick={() => openModal()}>출처 추가</Button>}
                help={<div className="grid gap-2">
                    <p>누리집·블로그는 1회차(10:00), 인스타 계정은 2회차(16:00)에 수집 주기가 그날 차례인 곳만 읽습니다. <b className="text-ink">«살펴볼 것»</b>은 마지막 회차에서 실패했거나 발견 0건이 2회 이어진 곳입니다.</p>
                    <SourceVsOrg />
                    <p>기관·단체·개인·제보는 출처마다 매긴 구분이고, 공연장·전시장은 이름(극장·홀·갤러리·미술관 등)이나 장소 목록으로 가른 것이라 구분과 겹칩니다. 재단·개인·제보 계정은 공간으로 보지 않습니다.</p>
                </div>} />

            {error && <ErrorNote>{error}</ErrorNote>}
            <Tabs label="출처 보기" items={[{ key: "list", label: "목록", n: n(items.length) }, { key: "stats", label: "통계" }]} value={tab} onChange={goTab} />

            {isLoading ? <Loading /> : failed ? null : tab === "stats" ? <SourceStatsView rows={items} onPick={pick} /> : <>
                <Chips<Filter> label="종류" value={filter} onChange={k => { setFilter(k); reset(); if (k !== "instagram" && k !== "all") setConsentFilter(""); }}
                    items={[{ key: "watch", label: "살펴볼 것", n: runsRead ? counts.watch : null }, ...(["webpage", "naver_blog", "instagram"] as const).map(k => ({ key: k, label: TYPE_KO[k], n: counts[k] || 0 })), { key: "all", label: "전체", n: items.length }]} />
                <FilterBar>
                    <SearchBox value={searchTerm} onChange={v => { setSearchTerm(v); reset(); }} placeholder="이름·주소로 찾기" />
                    {/* 운영자 11/29 «공연장, 전시장, 단체, 개인 그리고 분야별로»: 한 칸에서 고른다 */}
                    <SelectPill<KindView> label="보기" value={kindView} onChange={k => { setKindView(k); setRoleFilter(""); reset(); if (k) setFilter("all"); }}
                        options={[{ value: "", label: "보기: 전체" }, ...KIND_ORDER.map(k => ({ value: k, label: `${KIND_LABEL[k] || k} ${kindCounts[k] || 0}` })), { value: "field", label: "분야별" }]} />
                    {crossRole && <SelectPill<string> label="구분으로 거르기" value={roleFilter} onChange={v => { setRoleFilter(v); reset(); }}
                        options={[{ value: "", label: "구분 전체" }, ...["기관", "단체", "작가", "제보"].map(k => ({ value: k, label: KIND_LABEL[k as KindView] || k }))]} />}
                    <Select aria-label="지역으로 거르기" placeholder="지역 전체" clearable searchable radius="xl" w={140} className={searchPill(!!regionFilter)} data={regionOptions}
                        value={regionFilter || null} onChange={v => { setRegionFilter(v || ""); reset(); }} />
                    <Select aria-label="분야로 거르기" placeholder="분야 전체" clearable searchable radius="xl" w={140} className={searchPill(!!fieldFilter)} data={fieldOptions}
                        value={fieldFilter || null} onChange={v => { setFieldFilter(v || ""); reset(); }} />
                    {withConsent && <SelectPill<Consent | ""> label="동의 단계로 거르기" value={consentFilter} onChange={v => { setConsentFilter(v); reset(); }}
                        options={[{ value: "", label: "동의 단계 전체" }, ...(Object.keys(CONSENT_LABEL) as Consent[]).map(c => ({ value: c, label: CONSENT_LABEL[c] }))]} />}
                </FilterBar>

                {(runsRead || filter !== "watch") && <>
                    <ResultLine total={list.length} shown={kindView === "field" ? undefined : Math.min(shown, list.length)} unit="곳"
                        right={withConsent && <Chip on={consentFirst} onClick={() => { setConsentFirst(v => !v); reset(); }}>동의 받은 계정 먼저</Chip>} />
                    {list.length === 0 ? <Empty>{filter === "watch" ? "살펴볼 출처가 없습니다." : "조건에 맞는 출처가 없습니다."}</Empty> : kindView === "field" ? byField.map(g => {
                        const all = openFields.has(g.key);
                        return (
                            <section key={g.key} aria-label={g.label}>
                                <SectionHead title={g.label} n={g.rows.length} />
                                <List>{(all ? g.rows : g.rows.slice(0, FIELD_SHOW)).map(row)}</List>
                                {!all && g.rows.length > FIELD_SHOW && <Button className="mt-2" size="xs" variant="default" onClick={() => setOpenFields(prev => new Set(prev).add(g.key))}>모두 보기 · {g.rows.length.toLocaleString("ko-KR")}곳</Button>}
                            </section>
                        );
                    }) : <>
                        <List>{list.slice(0, shown).map(row)}</List>
                        <MoreButton left={list.length - shown} unit="곳" onClick={() => setShown(v => v + SHOW)} />
                    </>}
                </>}
            </>}

            <AdminModal opened={isModalOpen} onClose={() => setIsModalOpen(false)} title={editingItem ? "출처 고치기" : "출처 추가"} size="md" error={saveError}>
                <div className="grid gap-3">
                    <TextInput label="이름" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                    <TextInput label="주소" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} required />
                    <Select label="종류" data={TYPE_OPTIONS} value={form.type} onChange={(v) => setForm({ ...form, type: v || "webpage" })} allowDeselect={false} />
                    {form.type === "instagram" ? (
                        <>
                            <Select label="동의 단계" allowDeselect={false} description={CONSENT_HINT[form.consent]}
                                data={(Object.keys(CONSENT_LABEL) as Consent[]).map(c => ({ value: c, label: CONSENT_LABEL[c] }))}
                                value={form.consent} onChange={v => setForm({ ...form, consent: (v as Consent) || "none" })} />
                            {form.consent !== "none" && <TextInput label="동의 근거" placeholder="받은 댓글·DM 주소, 받은 날" value={form.consent_evidence} onChange={e => setForm({ ...form, consent_evidence: e.target.value })} maxLength={500} />}
                        </>
                    ) : (
                        <TextInput label="쉬게 함(이유)" placeholder="비워 두면 정기 실행이 읽습니다" value={form.paused_reason} onChange={e => setForm({ ...form, paused_reason: e.target.value })} maxLength={300}
                            description="이유를 적으면 다음 회차부터 건너뛰고 경고를 켜지 않습니다. 예: 누리집 개편 중, 행사 게시판 없음" />
                    )}
                    {form.type === "webpage" && !editingItem && <p className="text-[12.5px] leading-relaxed text-ink-soft">누리집 출처는 정의 파일(collector/sources)이 있어야 읽힙니다. 주소만 넣으면 다음 회차에 «정의 파일 없음» 경고가 켜집니다.</p>}
                    <div className="flex justify-end"><Button size="xs" onClick={handleSave}>저장</Button></div>
                </div>
            </AdminModal>

            <AdminModal opened={!!deleting} onClose={() => setDeleting(null)} title="출처 지우기" size="md">
                <p className="text-[14px] leading-relaxed text-ink">«{deleting?.name || deleting?.value}»를 출처 목록에서 지웁니다. 되돌릴 수 없습니다. 이미 수집·공개된 행사는 그대로 남습니다. 잠시 멈추려면 지우지 말고 «쉬게 함»을 쓰세요.</p>
                <div className="mt-4 flex justify-end gap-2">
                    <Button size="xs" variant="default" onClick={() => setDeleting(null)}>취소</Button>
                    <Button size="xs" color="red" variant="light" onClick={handleDelete}>지우기</Button>
                </div>
            </AdminModal>
        </div>
    );
}
