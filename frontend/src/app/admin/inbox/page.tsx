"use client";

// 대기함 › 공개 판단 (specs/019 A3). 자동화가 공개하지 못하고 사람에게 넘긴 것:
//   공개 후보·사람 판단·동의 필요 = 인스타 후보(raw_posts REVIEW)의 무더기, 자동 공개 대기 = 웹·블로그·KOPIS 수집분 중 검증에서 빠진 것.
//   최근 결과 = 승인한 것이 다음 정기 실행에서 어떻게 됐는지. 반영 안 한 것 = 되돌릴 수 있는 거절 목록.
// 승인하면 서버가 그 자리에서 날짜·중복·포스터·링크를 확인해 공개한다(specs/031). 고치기만 한 것은 다음 정기 실행(매일 10:00·16:00)이 확인한다.
// 첫 카드 앞은 네 덩어리뿐이다(2026-12-24): 제목(오른쪽 «판단 기준») → Claude 띠(판별·자동판단) → 갈래 탭 → 한 줄 안내·거르기.
// 갈래의 자세한 뜻은 «판단 기준» 창(Criteria.tsx)에만 둔다. 다시 읽기는 머리 줄 «새로고침» 하나.
// (예전 «발행하기»·«예약 발행»·«현재 노출 삭제»는 없앴다. 공개된 행사는 «행사» 메뉴에서 찾고 고치고 숨긴다.)

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Info, Undo2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { todayKST } from "@/lib/utils";
import { dayTime } from "@/lib/adminTime";
import { useAdmin } from "@/components/admin/AdminShell";
import { Card, Chips, Empty, ErrorNote, Loading, PageHead, Pill, ResultLine, Tabs, useNotice, type Tone } from "@/components/admin/ui";
import { waited } from "@/components/admin/RoutineCard";
import { ReviewQueue, approvalState, type ReviewChange, type ReviewContent, type ReviewPost, NOT_COVERED } from "./ReviewQueue";
import { ConsentGroups } from "./ConsentGroups";
import { CardList, CollectedCard, CollectedQueue, kindOf, needsHuman, type CollectedPost } from "./CollectedQueue";
import { PostDetailModal } from "./PostDetail";
import { CriteriaModal } from "./Criteria";
import { JudgeCard } from "./JudgeCard";
import { AutoJudge } from "./AutoJudge";
import { ScreenRunner } from "./ScreenRunner";
import { withEdits } from "./rejectReason";
import { NoteSavedContext } from "./CardNote";
import { Button } from "@mantine/core";
import { groupSameEvent } from "@/lib/sameEvent";
import { SameEventContext, type SameEventCtx } from "./sameEventContext";

type Tab = "candidate" | "human" | "consent" | "pending" | "results" | "rejected";
const TABS: { key: Tab; label: string }[] = [
    { key: "candidate", label: "공개 후보" },
    { key: "human", label: "사람 판단" },
    { key: "consent", label: "동의 필요" },
    { key: "pending", label: "자동 공개 대기" },
    { key: "results", label: "최근 결과" },
    { key: "rejected", label: "반영 안 한 것" },
];

// 탭 아래 한 줄. 동의 필요는 목록 첫 줄이 설명하고, 최근 결과·반영 안 한 것은 목록 앞에 따로 적는다
const TAB_HINT: Partial<Record<Tab, string>> = {
    candidate: "기관·상시 동의 계정의 인스타 글 — 피카 앱에 허락 없이 공개할 수 있습니다",
    human: "자동으로 정하지 못해 원문을 보고 정할 글",
    pending: "검사를 통과하고 공개일만 기다리는 글 — 할 일 없음",
};

type Row = ReviewPost;
type ResultRow = Row & { event_id?: string | null };

async function readAll(apply: (from: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>): Promise<Row[]> {
    const out: Row[] = [];
    for (let from = 0; ; from += 1000) {   // 1,000건씩 끝까지 읽는다
        const { data, error } = await apply(from);
        if (error) throw new Error(error.message);
        out.push(...((data || []) as Row[]));
        if (!data || data.length < 1000) return out;
    }
}

const plus = (n: number | null, d: number) => n == null ? null : Math.max(0, n + d);   // 건수를 못 읽었으면(null) 그대로 모름

export default function AdminInboxPage() {
    return <Suspense fallback={null}><AdminInbox /></Suspense>;   // 주소의 ?tab= 을 읽는다
}

function AdminInbox() {
    const router = useRouter();
    const wanted = useSearchParams().get("tab") as Tab | null;
    const tab: Tab = wanted && TABS.some(t => t.key === wanted) ? wanted : "candidate";
    const { email, reload: reloadCounts, counts: adminCounts } = useAdmin();
    const notice = useNotice();

    const [review, setReview] = useState<Row[]>([]);
    const [collected, setCollected] = useState<Row[]>([]);
    const [rejected, setRejected] = useState<Row[]>([]);
    const [rejectedTotal, setRejectedTotal] = useState<number | null>(null);
    // «수집 단계에서 거름»(판별·규칙·정기 실행이 뺀 것)은 운영자가 뺀 것과 따로 센다(운영자 2026-12-05 «수집 단계에서 충분히 검증하고 …»)
    const [autoRejected, setAutoRejected] = useState<Row[]>([]);
    const [autoRejectedTotal, setAutoRejectedTotal] = useState<number | null>(null);
    const [rejKind, setRejKind] = useState<"op" | "auto">("op");
    const [results, setResults] = useState<ResultRow[]>([]);
    const [loading, setLoading] = useState(true);
    // 읽기 오류는 목록마다 따로 둔다 — 읽지 못한 목록을 «0건»이나 끝없는 «불러오는 중»으로 보이지 않게
    const [loaded, setLoaded] = useState(false);
    const [errors, setErrors] = useState<{ list?: string; results?: string; rejected?: string }>({});
    const [detailId, setDetailId] = useState<string | null>(null);   // 자세히 보기 창에 띄운 글
    const [criteria, setCriteria] = useState(false);

    // «최근 결과»·«반영 안 한 것» 목록은 그 탭을 열 때만 읽는다(2026-12-23 Supabase 전송량, 운영자 «고쳐»):
    // 화면을 열 때마다 다섯 목록을 모든 열로 읽어 한 번에 약 1.2MB, 하루 15번쯤이었다 — 그중 최근 결과(200건 읽어 40건만 씀)가 약 530KB,
    // 반영 안 한 것 두 목록이 약 360KB. 탭 옆 건수는 행 없이 건수만 읽는다
    const [extra, setExtra] = useState<{ results: boolean; rejected: boolean }>({ results: false, rejected: false });

    const loadResults = useCallback(async () => {
        const res = await supabase.from("raw_posts").select("*").not("content->>publish_approved_at", "is", null)
            .order("content->>publish_approved_at", { ascending: false }).limit(40);
        if (res.error) { setErrors(x => ({ ...x, results: `읽지 못했습니다: ${res.error.message}` })); return; }
        const approved = ((res.data || []) as ResultRow[])
            .sort((a, b) => String(b.content?.publish_approved_at || "").localeCompare(String(a.content?.publish_approved_at || "")));
        // 공개된 것은 행사 주소를 붙인다
        const pubIds = approved.filter(r => r.status === "PUBLISHED").map(r => r.id);
        if (pubIds.length) {
            const { data: evs } = await supabase.from("events").select("id,raw_post_id").in("raw_post_id", pubIds);
            const byRaw = new Map((evs || []).map(e => [e.raw_post_id as string, e.id as string]));
            for (const r of approved) r.event_id = byRaw.get(r.id) || null;
        }
        setResults(approved);
        setErrors(x => ({ ...x, results: undefined }));
        setExtra(x => ({ ...x, results: true }));
    }, []);

    const loadRejected = useCallback(async () => {
        const [rej, auto] = await Promise.all([
            // 운영자가 뺀 것: rejected_by 가 관리자 이메일
            supabase.from("raw_posts").select("*", { count: "exact" }).eq("status", "REJECTED").like("content->>rejected_by", "%@%").order("collected_at", { ascending: false }).limit(60),
            // 수집 단계에서 거름: Claude 판별(claude:*)·정기 실행 규칙(collector:*, 기록 없음)
            supabase.from("raw_posts").select("*", { count: "exact" }).eq("status", "REJECTED").or("content->>rejected_by.is.null,content->>rejected_by.not.like.*@*").order("collected_at", { ascending: false }).limit(60),
        ]);
        const err = rej.error || auto.error;
        if (err) { setErrors(x => ({ ...x, rejected: `읽지 못했습니다: ${err.message}` })); return; }
        setRejected((rej.data || []) as Row[]); setRejectedTotal(rej.count || 0);
        setAutoRejected((auto.data || []) as Row[]); setAutoRejectedTotal(auto.count || 0);
        setErrors(x => ({ ...x, rejected: undefined }));
        setExtra(x => ({ ...x, rejected: true }));
    }, []);

    const load = useCallback(async () => {
        try {
            const [rv, col, rejN, autoN] = await Promise.all([
                readAll(from => supabase.from("raw_posts").select("*").eq("status", "REVIEW").order("collected_at", { ascending: false }).range(from, from + 999)),
                readAll(from => supabase.from("raw_posts").select("*").in("status", ["COLLECTED", "PENDING"]).order("collected_at", { ascending: false }).range(from, from + 999)),
                supabase.from("raw_posts").select("id", { count: "exact", head: true }).eq("status", "REJECTED").like("content->>rejected_by", "%@%"),
                supabase.from("raw_posts").select("id", { count: "exact", head: true }).eq("status", "REJECTED").or("content->>rejected_by.is.null,content->>rejected_by.not.like.*@*"),
            ]);
            setReview(rv); setCollected(col);
            setRejectedTotal(rejN.error ? null : rejN.count || 0); setAutoRejectedTotal(autoN.error ? null : autoN.count || 0);
            setLoaded(true); setErrors(x => ({ ...x, list: undefined }));
        } catch (e) {
            setErrors(x => ({ ...x, list: `읽지 못했습니다: ${e instanceof Error ? e.message : String(e)}` }));
        }
        setLoading(false);
    }, []);

    useEffect(() => { (async () => { await load(); })(); }, [load]);
    useEffect(() => {
        (async () => {
            if (tab === "results" && !extra.results) await loadResults();
            if (tab === "rejected" && !extra.rejected) await loadRejected();
        })();
    }, [tab, extra, loadResults, loadRejected]);

    const refresh = async () => {
        setLoading(true);
        await Promise.all([load(), extra.results ? loadResults() : null, extra.rejected ? loadRejected() : null]);
        await reloadCounts();
    };

    // 인스타 후보에서 바뀐 줄 반영: REVIEW 면 내용만 바꾸고, 아니면(반영 안 함) 목록에서 빼 «반영 안 한 것»에 넣는다
    const onReviewChanged = (changes: ReviewChange[]) => {
        if (!changes.length) return;
        const by = new Map(changes.map(c => [c.id, c]));
        const left = review.filter(p => by.has(p.id) && by.get(p.id)!.status !== "REVIEW").map(p => ({ ...p, status: by.get(p.id)!.status, content: by.get(p.id)!.content }));
        // 바로 공개된 글(specs/031)은 «반영 안 한 것»이 아니라 «최근 결과»로
        const published = left.filter(p => p.status === "PUBLISHED");
        const gone = left.filter(p => p.status !== "PUBLISHED");
        setReview(prev => prev.filter(p => !by.has(p.id) || by.get(p.id)!.status === "REVIEW").map(p => by.has(p.id) ? { ...p, content: by.get(p.id)!.content } : p));
        if (gone.length) { setRejected(prev => [...gone, ...prev]); setRejectedTotal(n => plus(n, gone.length)); }
        if (published.length) setResults(prev => [...published, ...prev.filter(r => !published.some(x => x.id === r.id))]);
        // 공개 승인한 글은 «최근 결과» 맨 위로 (갈래 목록에서는 아래 bucket() 이 뺀다)
        const approved = review.filter(p => by.has(p.id) && by.get(p.id)!.status === "REVIEW" && approvalState(by.get(p.id)!.content) === "waiting" && approvalState(p.content) !== "waiting")
            .map(p => ({ ...p, content: by.get(p.id)!.content }));
        if (approved.length) setResults(prev => [...approved, ...prev.filter(r => !approved.some(a => a.id === r.id))]);
        reloadCounts();
    };

    const onCollectedChanged = (id: string, next: CollectedPost | null) => {
        if (next && next.status !== "COLLECTED" && next.status !== "PENDING") {
            // 바로 공개·중복·만료로 바뀐 수집분(specs/031): 목록에서 빼고, 공개된 것은 «최근 결과»로
            setCollected(prev => prev.filter(p => p.id !== id));
            if (next.status === "PUBLISHED") setResults(prev => [next as unknown as ResultRow, ...prev.filter(r => r.id !== id)]);
            else { setRejected(prev => [next as unknown as Row, ...prev]); setRejectedTotal(n => plus(n, 1)); }
        } else if (next) setCollected(prev => prev.map(p => p.id === id ? (next as Row) : p));
        else {
            const moved = collected.find(p => p.id === id);
            setCollected(prev => prev.filter(p => p.id !== id));
            if (moved) { setRejected(prev => [{ ...moved, status: "REJECTED" }, ...prev]); setRejectedTotal(n => plus(n, 1)); }
        }
        reloadCounts();
    };

    // 되돌리기: 인스타 후보였던 것(무더기가 있음)은 REVIEW 로, 그 밖은 COLLECTED 로(다음 정기 실행이 다시 검증한다)
    const restore = async (p: Row): Promise<boolean> => {
        const back = p.content?.review_bucket ? "REVIEW" : "COLLECTED";
        // 누가 언제 되돌렸는지와 그때의 반려 이유를 admin_edits 에 남긴다(운영자 2026-11-29 반려·수정 기록)
        const { data: cur } = await supabase.from("raw_posts").select("content").eq("id", p.id).eq("status", "REJECTED").maybeSingle();
        const prev = ((cur?.content || p.content || {}) as Record<string, unknown>);
        const content = { ...withEdits(prev, email || undefined, [{ field: "status", before: { status: "REJECTED", reason_code: prev.rejected_reason_code ?? null, reason: prev.rejected_reason ?? null, by: prev.rejected_by ?? null }, after: back }]),
            restored_at: new Date().toISOString(), restored_by: email || null };
        const { data, error: err } = await supabase.from("raw_posts").update({ status: back, content }).eq("id", p.id).eq("status", "REJECTED").select("id");
        if (err || !data?.length) { notice.bad(`되돌리지 못했습니다: ${err?.message || "상태가 바뀜"}`); return false; }
        if (autoRejected.some(x => x.id === p.id)) { setAutoRejected(prev => prev.filter(x => x.id !== p.id)); setAutoRejectedTotal(n => plus(n, -1)); }
        else { setRejected(prev => prev.filter(x => x.id !== p.id)); setRejectedTotal(n => plus(n, -1)); }
        if (back === "REVIEW") setReview(prev => [{ ...p, status: back, content: content as Row["content"] }, ...prev]); else setCollected(prev => [{ ...p, status: back, content: content as Row["content"] }, ...prev]);
        reloadCounts();
        return true;
    };

    // 자세히 보기: 어느 목록에 있든 id 로 찾는다(코멘트를 쓰면 목록의 content 가 바뀌므로 창도 함께 바뀐다)
    const detail = useMemo(() => detailId ? [...review, ...collected, ...rejected, ...autoRejected, ...results].find(p => p.id === detailId) || null : null,
        [detailId, review, collected, rejected, autoRejected, results]);
    const open = (p: { id: string }) => setDetailId(p.id);
    const onNoteSaved = (id: string, content: ReviewContent) => {
        const put = <T extends Row>(list: T[]): T[] => list.map(p => p.id === id ? ({ ...p, content } as T) : p);
        setReview(put); setCollected(put); setRejected(put); setAutoRejected(put); setResults(put);
    };

    // 갈래 목록에는 아직 판단하지 않은 글만 둔다: 공개 승인해 다음 정기 실행을 기다리는 글은 «최근 결과»로 간다
    // (운영자 2026-11-28 «공개 승인되면 리스트에서 없어져야지». 승인 뒤 검증에 걸린 글은 다시 판단하도록 남긴다)
    // 같은 계정이 같은 행사를 여러 게시물로 올린 글은 한 묶음(대표 카드 한 장)으로 (specs/029, 운영자 2026-12-01 «모두 같은 행사잖아»).
    // 묶음은 승인 대기 글까지 넣어 만든다: 하나를 승인해 둔 행사의 나머지 게시물이 따로 남지 않게. 묶음은 가장 엄한 갈래에 보인다.
    const [repPick, setRepPick] = useState<Record<string, string>>({});
    const [unlinked, setUnlinked] = useState<Set<string>>(() => new Set());
    const groups = useMemo(() => groupSameEvent(review, repPick, unlinked), [review, repPick, unlinked]);
    const sameEvent = useMemo<SameEventCtx>(() => {
        const byRep = new Map(groups.filter(g => g.others.length).map(g => [g.rep.id, { key: g.key, others: g.others }]));
        return {
            groupOf: id => byRep.get(id) || null,
            setRep: (key, id) => setRepPick(m => ({ ...m, [key]: id })),
            unlink: key => setUnlinked(s => new Set([...s, key])),
        };
    }, [groups]);
    const bucket = useCallback((b: string) => groups
        .filter(g => g.bucket === b && [g.rep, ...g.others].some(p => approvalState(p.content || {}) !== "waiting"))
        .map(g => g.rep), [groups]);
    // 포스터 때문에 멈춘 수집분은 «자동 공개 대기»에서 빼 «포스터 없음»에 둔다(운영자 2026-11-29)
    // 웹·블로그·KOPIS 수집분: 검사를 다 통과하고 공개일만 기다리는 것만 «자동 공개 대기», 나머지(끝난 것 빼고)는 «사람 판단» 아래쪽에
    // (운영자 2026-11-29 «자동 공개 대기의 뜻은 자동으로 공개될 예정이라는 뜻», «그러면 사람판단으로 가야 하는거 아니야?»)
    const split = useMemo(() => {
        const t = todayKST(); let ready = 0, human = 0;
        for (const p of collected as unknown as CollectedPost[]) { const k = kindOf(p, t); if (k === "ready") ready++; else if (needsHuman(k)) human++; }
        return { ready, human };
    }, [collected]);
    const counts = useMemo<Record<Tab, number | null>>(() => ({
        candidate: bucket("candidate").length, human: bucket("human").length + split.human, consent: bucket("consent").length,
        pending: split.ready, results: null, rejected: rejectedTotal,
    }), [bucket, split, rejectedTotal]);

    const go = (t: Tab) => router.replace(`/admin/inbox?tab=${t}`, { scroll: false });

    // 가장 오래 기다린 것(관리자 첫 화면이 이 화면이 되며 «오늘 할 일»의 «N일째»를 여기로 — 운영자 2026-11-29). 건수는 탭에 있다
    const oldest = tab === "candidate" || tab === "human" || tab === "consent" ? !loading && counts[tab] ? adminCounts?.items.find(i => i.key === tab)?.oldest : null : null;
    const failed = !loading && !loaded;   // 처음부터 읽지 못함 — 목록·건수를 그리지 않는다
    const tabError = errors.list || (tab === "results" ? errors.results : tab === "rejected" ? errors.rejected : undefined);

    return (
        <div>
            <PageHead title="공개 판단" desc="승인하면 검사한 뒤 바로 공개합니다."
                right={<Button variant="default" size="xs" leftSection={<Info size={14} aria-hidden />} onClick={() => setCriteria(true)}>판단 기준</Button>} />

            {/* Claude 띠. 판별(specs/031 B): 새로 수집한 «판별 대기» 글을 서버 Claude API 가 읽고 갈래에 넣는다. 화면을 열면 바로 돈다(대기가 있을 때만 보임).
                자동판단(specs/025): 제목 아래·갈래 탭 위. 판단 대상 수는 갈래 목록과 같은 기준(승인 대기 뺌) */}
            <Card className="mt-3 grid gap-2 px-3 py-2.5" label="Claude 판별·자동판단">
                <ScreenRunner waiting={review.filter(p => p.content?.review_bucket === "screen").length} loading={loading} onDone={refresh} />
                <AutoJudge counts={{ candidate: bucket("candidate").length, human: bucket("human").length, consent: bucket("consent").length }}
                    actor={email} onDone={refresh} />
            </Card>

            <Tabs label="공개 판단 갈래" value={tab} onChange={go}
                items={TABS.map(t => ({ ...t, n: counts[t.key] == null || failed ? null : loading ? "…" : counts[t.key] }))} />

            {(TAB_HINT[tab] || oldest) && (
                <p className="mt-1 px-1 text-[13px] leading-relaxed text-ink-soft">
                    {TAB_HINT[tab]}{TAB_HINT[tab] && oldest ? " · " : ""}{oldest && <>가장 오래 기다린 것 <b className="text-ink">{waited(oldest)}</b></>}
                </p>
            )}

            {tabError && <ErrorNote>{tabError}</ErrorNote>}

            <NoteSavedContext.Provider value={(id, content) => onNoteSaved(id, content as ReviewContent)}>
            <SameEventContext.Provider value={sameEvent}>
            {/* «최근 결과»·«반영 안 한 것»은 따로 읽으므로 갈래 목록을 못 읽어도 보인다 */}
            {(!failed || tab === "results" || tab === "rejected") && <div className="mt-3">
                {tab === "candidate" && <ReviewQueue bucket="candidate" posts={bucket("candidate")} loading={loading} onChanged={onReviewChanged} actor={email} onOpen={open} />}
                {tab === "human" && <>
                    <ReviewQueue bucket="human" posts={bucket("human")} loading={loading} onChanged={onReviewChanged} actor={email} onOpen={open} />
                    <CollectedQueue mode="human" posts={collected as unknown as CollectedPost[]} loading={loading} onChanged={onCollectedChanged} onOpen={open} />
                </>}
                {/* 동의 필요 화면(ConsentGroups)은 운영자 승인 없이 고치지 않는다 — 감싸서 색만 맞춘다(globals.css .pica-consent) */}
                {tab === "consent" && (bucket("consent").length === 0 ? (loading ? <Loading /> : <Empty>동의를 기다리는 글이 없습니다.</Empty>) : (
                    <div className="pica-consent"><ConsentGroups posts={bucket("consent")} loading={loading} onChanged={onReviewChanged} actor={email} onOpen={open} /></div>
                ))}
                {tab === "pending" && <CollectedQueue mode="ready" posts={collected as unknown as CollectedPost[]} loading={loading} onChanged={onCollectedChanged} onOpen={open} />}

                {tab === "results" && (
                    !extra.results ? (errors.results ? null : <Loading />)
                        : loading ? <Loading />
                            : results.length === 0 ? <Empty>아직 승인한 후보가 없습니다. «공개 후보»에서 골라 승인하면 여기에 결과가 보입니다.</Empty>
                                : (
                                    <CardList items={results} render={r => {
                                        const c = r.content || {};
                                        const failed = c.publish_failed_at && String(c.publish_failed_at) >= String(c.publish_approved_at);
                                        const state: { text: string; tone: Tone } = r.status === "PUBLISHED" ? { text: "공개됨", tone: "ok" }
                                            : r.status === "REVIEW" && failed ? { text: `검증에 걸림 — ${String(c.review_reason || "").replace("publish_failed: ", "")}`, tone: "bad" }
                                                : r.status === "REVIEW" ? { text: "다음 정기 실행 대기", tone: "plain" }
                                                    : { text: r.status === "DUPLICATE" ? "이미 공개된 행사와 같음" : r.status === "EXPIRED" ? "기간이 지나 만료" : r.status === "REJECTED" ? "반영 안 함" : "그 밖의 상태", tone: "plain" };
                                        // 아직 공개 안 된 승인 글은 갈래 카드와 같은 단추로(운영자 2026-12-07 «밖이나 안이나 똑같은 버튼»)
                                        const b = String(c.review_bucket || "");
                                        if (r.status === "REVIEW" && (b === "candidate" || b === "human" || b === "consent"))
                                            return <ReviewQueue key={r.id} compact bucket={b} posts={[r]} loading={false} onChanged={onReviewChanged} actor={email} onOpen={open} />;
                                        if (r.status === "COLLECTED" || r.status === "PENDING")
                                            return <CollectedCard key={r.id} p={r as unknown as CollectedPost} kind={kindOf(r as unknown as CollectedPost, todayKST())} today={todayKST()} showTodo onDone={onCollectedChanged} onOpen={open} />;
                                        return (
                                            <JudgeCard key={r.id} post={r} onOpen={() => open(r)}
                                                status={<p className="flex flex-wrap items-center gap-2">
                                                    <Pill tone={state.tone}>{state.text}</Pill>
                                                    <span className="text-[12.5px] text-ink-soft">승인 {dayTime(c.publish_approved_at)}{c.publish_approved_by ? ` · ${String(c.publish_approved_by).split("@")[0]}` : ""}</span>
                                                </p>}
                                                actions={r.event_id ? <Button component={Link} href={`/events/${r.event_id}`} variant="default" size="xs">행사 보기</Button> : undefined}
                                            />
                                        );
                                    }} />
                                )
                )}

                {tab === "rejected" && (<>
                    {/* 운영자가 뺀 것 / 수집 단계에서 거름(판별·규칙) — 섞지 않는다 */}
                    <Chips label="반영 안 한 것 갈래" value={rejKind} onChange={setRejKind}
                        items={[{ key: "op", label: "운영자가 뺀 것", n: loading ? null : rejectedTotal }, { key: "auto", label: "수집 단계에서 거름", n: loading ? null : autoRejectedTotal }]} />
                    {(() => { const list = rejKind === "op" ? rejected : autoRejected; const total = rejKind === "op" ? rejectedTotal : autoRejectedTotal; return (
                    !extra.rejected ? (errors.rejected ? null : <Loading />)
                        : loading ? <Loading />
                            : list.length === 0 ? <Empty>반영하지 않은 것이 없습니다.</Empty>
                                : (
                                    <>
                                        <p className="mt-2 px-1 text-[13px] leading-relaxed text-ink-soft">
                                            {rejKind === "op" ? "운영자가 «반영 안 함»으로 뺀 글입니다." : "운영자가 보기 전에 Claude 판별·다루지 않는 글 규칙·정기 실행이 거른 글입니다."}
                                            {" "}지우지 않고 남겨 두어 다시 수집되지 않습니다. 잘못 뺐으면 되돌리세요.
                                        </p>
                                        <ResultLine total={total ?? list.length} shown={list.length} right="최근 순" />
                                        <CardList key={rejKind} items={list} render={p => (
                                            <JudgeCard key={p.id} post={p} onOpen={() => open(p)}
                                                reason={NOT_COVERED[String(p.content?.review_reason || "")]
                                                    ? { text: `다루지 않음: ${NOT_COVERED[String(p.content?.review_reason)]} — 정기 실행이 자동으로 뺌${p.content?.review_note ? ` (${String(p.content.review_note)})` : ""}`, label: "뺀 이유" }
                                                    : p.content?.rejected_reason ? { text: String(p.content.rejected_reason), label: "뺀 이유" } : undefined}
                                                actions={<Button variant="default" size="xs" onClick={() => restore(p)} leftSection={<Undo2 size={14} />}>되돌리기</Button>}
                                            />
                                        )} />
                                    </>
                                )); })()}
                </>)}
            </div>}

            {/* 자세히 창도 같은 행사 묶음을 안다(대표 승인 → 나머지 중복 정리, specs/029) */}
            <PostDetailModal post={detail} actor={email} onClose={() => setDetailId(null)} onSaved={onNoteSaved}
                onReview={onReviewChanged} onCollected={onCollectedChanged} onRestore={p => restore(p as Row)} />
            </SameEventContext.Provider>
            </NoteSavedContext.Provider>
            <CriteriaModal opened={criteria} onClose={() => setCriteria(false)} />

            <p className="mt-6 px-1 text-[12.5px] text-ink-soft">공개된 행사를 찾아 고치거나 숨기려면 <Link href="/admin/events" className="text-ink underline underline-offset-4">행사</Link> 메뉴로 가세요.</p>
        </div>
    );
}
