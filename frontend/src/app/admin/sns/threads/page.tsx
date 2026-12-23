"use client";

// SNS 관리 › 쓰레드 (2026-12-23 운영자 «피카앱에서 예정된 쓰레드 글을 볼 수 있도록 공개판단 옆에 sns관리를 만들고»).
// 12/24 운영자 «쓰레드탭 ui도 조금더 개선해»(시안 docs/insta/쓰레드탭_시안.html): 계정 숫자 한 띠, 글은 카드 대신 흰 목록의 줄,
//   «올라갈 것»에 글 없는 날 줄, 게시함은 날짜별 줄·건수 거르기·정렬(최근/답글/좋아요)·20건씩 더 보기. 색은 화면 팔레트만.
// 12/24 운영자 «인스타그램 처럼 올라갈것 게시함 등 탭으로 구분해야지. 지난 자료도 넣고»: 탭 «초안 / 올라갈 것 / 게시함»(처음은 올라갈 것).
//   게시함 = 실제로 올라간 글(sns_threads.data.history, 없으면 posts 의 posted). 시각이 지났는데 올라간 기록이 없는 글은 «올라갈 것» 맨 위.
// 12/24 관리자 화면 통일: 짜임·문구는 위 시안 그대로, 부품(제목·탭·숫자 띠·목록·배지·더 보기)과 켜진 색만 components/admin/ui.tsx 것으로
// 오늘부터 예정된 글을 날짜·시각 순으로, 글 전문과 이어지는 글까지. 바꿀 문구(proposal)가 있으면 «지금 예약된 글»과 나눠 보인다.
// 초안(drafts)은 «예약 안 함». 자료: ops_snapshots sns_threads(lib/snsPlan.ts)
// 12/23 운영자 «수동버튼 추가해서 저장하면 수정 반영하도록», «업로드 된건 업로드 됐다고. 표시.», «이 기능 앱 내의 쓰레드 페이지에 넣어»:
//   예정 글 «수정» → «저장하고 Threads에 반영» = insta_now_requests(kind=threads_edit, payload={before,after}) 한 줄.
//   PC(now_requests.py 10분마다 → threads_edit.py)가 Threads 예약 글을 고치고 자료를 다시 올린다. 올라간 글은 posts[].posted 로 «업로드됨».
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@mantine/core";
import { supabase } from "@/lib/supabase";
import { clearAdminReadCache } from "@/lib/adminReadCache";
import { dayTime, md, mdw, weekday } from "@/lib/adminTime";
import { useAdmin } from "@/components/admin/AdminShell";
import { Chips, Empty, ErrorNote, Fold, Inset, LinkPill, List, Loading, MoreButton, PageHead, Pill, SectionHead, StageTabs, StatBand, Table } from "@/components/admin/ui";
import {
    charCount, checkEdit, dayDiff, editTitle, foldBody, kstNow, pickEdit, postedItems, readThreads, requestFor, sortHistory, sourceCounts,
    splitByTime, toPost, uploadState, withGaps, THREADS_LIMIT,
    type EditFields, type EditRequest, type HistoryFilter, type HistorySort, type ThreadHistory, type ThreadPost, type ThreadResult,
} from "@/lib/snsPlan";
import { basisLabel, useSnapshot } from "../snapshot";

/** 쓰레드 수정 요청 줄들. 반영을 기다리는 줄이 있으면 1분마다 다시 읽는다(PC 가 바꾼 것을 보려고 관리자 읽기 기억을 비우고) */
function useEditRequests() {
    const [reqs, setReqs] = useState<EditRequest[]>([]);
    const [err, setErr] = useState("");
    const [loaded, setLoaded] = useState(false);
    const [tick, setTick] = useState(0);
    const reload = useCallback(() => setTick(t => t + 1), []);
    useEffect(() => {
        let cancelled = false;
        void supabase.from("insta_now_requests").select("id,status,requested_at,done_at,result,payload")
            .eq("kind", "threads_edit").order("requested_at", { ascending: false }).limit(60)
            .then(({ data, error }) => {
                if (cancelled) return;
                setErr(error ? error.message : "");
                if (data) { setReqs(data as EditRequest[]); setLoaded(true); }
            });
        return () => { cancelled = true; };
    }, [tick]);
    const waiting = reqs.some(r => r.status === "pending" || r.status === "running");
    useEffect(() => {
        if (!waiting) return;
        const t = setInterval(() => { clearAdminReadCache(); reload(); }, 60_000);
        return () => clearInterval(t);
    }, [waiting, reload]);
    return { reqs, err, loaded, reload };
}

const isDay = (s?: string | null) => /^\d{4}-\d{2}-\d{2}$/.test(s || "");

function Count({ text }: { text: string }) {
    const n = charCount(text.trim());
    return <span className={`pica-num text-[11.5px] ${n > THREADS_LIMIT ? "font-bold text-bad" : "text-ink-soft"}`}>{n}/{THREADS_LIMIT}</span>;
}

const FIELD = "w-full rounded-lg border border-line bg-paper px-2.5 py-1.5 text-[14px] text-ink";

/** 카드 안 편집 칸. 이어지는 글의 개수는 바꿀 수 없다 */
function EditForm({ p, posts, onDone, onCancel }: { p: ThreadPost; posts: ThreadPost[]; onDone: () => void; onCancel: () => void }) {
    const { email } = useAdmin();
    const before = useMemo(() => pickEdit(p), [p]);
    const [f, setF] = useState<EditFields>(before);
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState("");
    const check = checkEdit(posts, before, f);
    const save = async () => {
        const c = checkEdit(posts, before, f);   // 누르는 순간의 시각으로 다시 본다
        if (!c.ok) { setErr(c.why); return; }
        setBusy(true); setErr("");
        const after = pickEdit(f);
        const { error } = await supabase.from("insta_now_requests").insert({
            kind: "threads_edit", title: editTitle(before), requested_by: email || "운영자", payload: { before, after },
        });
        setBusy(false);
        if (error) setErr(`요청하지 못했습니다: ${error.message}`); else onDone();
    };
    return (
        <div className="grid min-w-0 gap-2.5">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                <label className="grid gap-1 text-[12px] font-semibold text-ink-soft">날짜
                    <input type="date" className={FIELD} value={f.date} onChange={e => setF({ ...f, date: e.target.value })} /></label>
                <label className="grid gap-1 text-[12px] font-semibold text-ink-soft">시각(한국)
                    <input type="time" className={FIELD} value={f.time} onChange={e => setF({ ...f, time: e.target.value.slice(0, 5) })} /></label>
                <label className="col-span-2 grid gap-1 text-[12px] font-semibold text-ink-soft sm:col-span-1">태그
                    <input type="text" className={FIELD} value={f.tag} onChange={e => setF({ ...f, tag: e.target.value })} /></label>
            </div>
            <label className="grid gap-1 text-[12px] font-semibold text-ink-soft">
                <span className="flex justify-between">본문 <Count text={f.body} /></span>
                <textarea rows={6} className={`${FIELD} leading-[1.55]`} value={f.body} onChange={e => setF({ ...f, body: e.target.value })} />
            </label>
            {f.more.map((m, i) => (
                <label key={i} className="grid gap-1 border-l-2 border-line pl-3 text-[12px] font-semibold text-ink-soft">
                    <span className="flex justify-between">이어지는 글 {i + 1} <Count text={m} /></span>
                    <textarea rows={4} className={`${FIELD} leading-[1.55]`} value={m}
                        onChange={e => setF({ ...f, more: f.more.map((x, j) => (j === i ? e.target.value : x)) })} />
                </label>
            ))}
            <div className="flex flex-wrap items-center gap-2">
                <Button size="xs" radius="xl" disabled={busy || !check.ok} onClick={save}>
                    {busy ? "요청하는 중…" : "저장하고 Threads에 반영"}</Button>
                <Button variant="default" size="xs" radius="xl" disabled={busy} onClick={onCancel}>닫기</Button>
                {!check.ok && <span className="text-[12.5px] font-semibold text-warn">{check.why}</span>}
            </div>
            {err && <ErrorNote className="">{err}</ErrorNote>}
            <p className="text-[11.5px] text-ink-soft">저장하면 10분 안에 PC가 Threads 예약 글을 고칩니다. 이어지는 글의 개수는 Threads에서 바꿉니다.</p>
        </div>
    );
}

/** 수정 요청 상태 줄 */
function RequestLine({ r, onChanged }: { r: EditRequest; onChanged: () => void }) {
    const [busy, setBusy] = useState(false);
    const [msg, setMsg] = useState("");
    const cancel = async () => {
        setBusy(true);
        const { data, error } = await supabase.from("insta_now_requests").update({ status: "cancelled" })
            .eq("id", r.id).eq("status", "pending").select("id");
        setBusy(false);
        if (error) setMsg(`취소하지 못했습니다: ${error.message}`);
        else if (!data?.length) setMsg("PC가 이미 시작해 취소하지 못했습니다");
        onChanged();
    };
    const box = "mt-3 flex max-w-[44em] flex-wrap items-center gap-2";
    if (r.status === "pending") return (
        <Inset className={box}><Pill tone="ok">반영 요청함 · 10분 안에 PC가 시작</Pill>
            <Button variant="default" size="xs" radius="xl" disabled={busy} onClick={cancel}>요청 취소</Button>
            {msg && <span className="font-semibold text-bad">{msg}</span>}
        </Inset>);
    if (r.status === "running") return <Inset className={box}><Pill tone="ok">Threads에 반영 중</Pill></Inset>;
    if (r.status === "done") return <Inset className={box}><Pill tone="ok">반영됨{r.done_at ? ` · ${dayTime(r.done_at)}` : ""}</Pill>{r.result}</Inset>;
    if (r.status === "failed") return <Inset className={box}><Pill tone="bad">반영하지 못함</Pill><span className="min-w-0">{r.result || "이유가 적히지 않음"} — «수정»을 눌러 다시 저장할 수 있습니다</span></Inset>;
    return null;
}

function Body({ text }: { text?: string | null }) {
    return <p className="max-w-[36em] whitespace-pre-wrap break-words text-[14.5px] leading-[1.6] text-ink">{text || "(글 없음)"}</p>;
}

function Poll({ items }: { items?: string[] | null }) {
    if (!items?.length) return null;
    return (
        <ul className="mt-2 grid max-w-[38.5em] gap-1">
            {items.map((o, i) => <li key={i} className="rounded-[10px] bg-paper px-3.5 py-1.5 text-[13.5px] text-ink">{o}</li>)}
        </ul>
    );
}

/** «올라갈 것»·«초안»의 한 줄: 왼쪽 날짜, 가운데 본문, 오른쪽 수정·답을 쓸 곳·태그·글자 수 */
function PostRow({ p, draft = false, now, edit }: {
    p: ThreadPost; draft?: boolean; now: string;
    /** 예정 글만: 고치기에 필요한 것 */
    edit?: { posts: ThreadPost[]; req: EditRequest | null; onChanged: () => void };
}) {
    const [editing, setEditing] = useState(false);
    const locked = edit?.req?.status === "pending" || edit?.req?.status === "running";
    const unconfirmed = !draft && uploadState(p, now)?.kind === "unconfirmed";
    const k = isDay(p.date) ? dayDiff(p.date as string, now.slice(0, 10)) : 99;
    const canEdit = !!edit && !uploadState(p, now);
    return (
        <article className="grid gap-2.5 px-4 py-4 md:grid-cols-[84px_minmax(0,1fr)_230px] md:gap-5 md:px-5 md:py-[18px]">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 md:block">
                <b className="pica-num block text-[18px] leading-tight text-ink md:text-[22px]">{isDay(p.date) ? md(p.date) : "날짜 미정"}</b>
                {isDay(p.date) && <span className="block text-[13px] text-ink-soft">{weekday(p.date)}요일{p.time ? ` ${p.time.slice(0, 5)}` : ""}</span>}
                {!draft && !unconfirmed && (k === 0 || k === 1) && <span className="md:mt-1.5 md:block"><Pill tone="ok">{k ? "내일" : "오늘"}</Pill></span>}
                {unconfirmed && <span className="md:mt-1.5 md:block"><Pill tone="warn" title="예약 시각이 지났는데 올라간 기록이 없습니다">
                    <span><span className="md:hidden">예약 </span>시각 지남<span className="md:hidden"> · </span><span className="md:block md:text-[11px] md:font-semibold">업로드 확인 전</span></span></Pill></span>}
            </div>
            {editing && edit ? (
                <div className="min-w-0 md:col-span-2">
                    <EditForm p={p} posts={edit.posts} onCancel={() => setEditing(false)} onDone={() => { setEditing(false); edit.onChanged(); }} />
                </div>
            ) : <>
                <div className="min-w-0">
                    {p.proposal ? (
                        <div className="grid gap-3 lg:grid-cols-2">
                            <div><p className="mb-1 text-[12.5px] font-bold text-ink-soft">지금 예약된 글</p><Body text={p.body} /></div>
                            <div className="rounded-[10px] border-2 border-dashed border-accent/50 p-3">
                                <p className="mb-1 text-[12.5px] font-bold text-accent">바꿀 문구{p.proposal.tag && p.proposal.tag !== p.tag ? ` · #${p.proposal.tag}` : ""}</p>
                                <Body text={p.proposal.body} />
                            </div>
                        </div>
                    ) : <Body text={p.body || p.text} />}
                    <Poll items={p.poll} />
                    {(p.more || []).map((m, i) => (
                        <div key={i} className="mt-3 max-w-[38.5em] rounded-[10px] bg-paper px-3.5 py-2.5">
                            <p className="text-[12px] font-semibold text-ink-soft">이어지는 글 {i + 1}</p>
                            <p className="whitespace-pre-wrap break-words text-[13.5px] leading-[1.6] text-ink">{m}</p>
                            {i === 0 && <Poll items={p.more_poll} />}
                        </div>
                    ))}
                    {edit?.req && <RequestLine r={edit.req} onChanged={edit.onChanged} />}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-ink-soft md:flex-col md:flex-nowrap md:items-start md:justify-start">
                    {draft ? <Pill>초안 · 예약 안 함</Pill>
                        : canEdit && <Button variant="light" size="xs" radius="xl" className="order-2 md:order-none"
                            disabled={locked} onClick={() => setEditing(true)} title={locked ? "반영을 기다리는 요청이 있어 잠겼습니다" : "이 예약 글을 고칩니다"}>수정</Button>}
                    {p.hold && !draft && <span className="font-semibold text-ink">{p.hold}</span>}
                    {p.use && <div>답을 쓸 곳<strong className="block text-[13px] font-semibold leading-normal text-ink">{p.use}</strong></div>}
                    <span className="pica-num whitespace-nowrap">{p.tag ? `#${p.tag} · ` : ""}{charCount((p.body || "").trim())}자</span>
                </div>
            </>}
        </article>
    );
}

/** 게시함의 한 줄: 시각 | 본문(누르면 전체) | 답글·좋아요 | 글 보기 */
function HistoryRow({ h, showDate }: { h: ThreadHistory; showDate: boolean }) {
    const [open, setOpen] = useState(false);
    const insta = h.source === "insta";
    const N = (label: string, v?: number | null) => (typeof v === "number" ? (
        <span className="flex items-baseline gap-1 md:block"><b className={`pica-num block text-[14px] leading-snug md:text-[16px] ${v ? "text-ink" : "font-medium text-ink-soft/60"}`}>{v.toLocaleString("ko-KR")}</b>{label}</span>
    ) : null);
    const facts = [insta ? "인스타 공유" : "Threads 글", h.tag ? `#${h.tag}` : "",
        typeof h.views === "number" ? `조회 ${h.views.toLocaleString("ko-KR")}` : "", typeof h.profile === "number" ? `프로필 방문 ${h.profile}` : "",
        typeof h.follows === "number" ? `팔로우 ${h.follows}` : ""].filter(Boolean).join(" · ");
    return (
        <article className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 px-3.5 py-3 md:grid-cols-[48px_minmax(0,1fr)_170px_62px] md:items-start md:gap-4 md:px-[18px]">
            <div className="pica-num col-span-2 text-[13.5px] leading-snug text-ink-soft md:col-span-1 md:leading-[1.7]">{showDate ? md(h.at) : (h.at || "").slice(11, 16)}</div>
            <div className="col-span-2 min-w-0 md:col-span-1">
                <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="block w-full text-left">
                    {open
                        ? <span className="block whitespace-pre-wrap break-words text-[14.5px] leading-[1.6] text-ink">{[h.body || "", ...(h.more || [])].join("\n\n")}</span>
                        : <span className={`whitespace-pre-line break-words text-[14.5px] leading-[1.6] ${insta ? "line-clamp-1 text-ink-soft" : "line-clamp-2 text-ink"}`}>{foldBody(h.body || "") || "(글 없음)"}</span>}
                </button>
                <span className={`mt-1 inline-block text-[12px] font-semibold ${insta ? "text-ink-soft" : "text-accent"}`}>{facts}</span>
            </div>
            <div className="flex gap-3 text-[12px] text-ink-soft md:grid md:grid-cols-2 md:gap-x-3 md:text-right">
                {(h.replies || h.likes) ? <>{N("답글", h.replies)}{N("좋아요", h.likes)}</> : null}
            </div>
            {h.url ? <a href={h.url} target="_blank" rel="noreferrer" className="text-right text-[13px] font-semibold leading-[1.8] text-accent no-underline">글 보기</a> : <span />}
        </article>
    );
}

/** 글이 없는 날 줄 */
function GapRow({ date, hasDraft, onDraft }: { date: string; hasDraft: boolean; onDraft: () => void }) {
    return (
        <div className="flex items-center gap-3 border-dashed bg-paper/50 px-4 py-3 text-[13.5px] text-ink-soft md:gap-5 md:px-5">
            <span className="pica-num font-bold md:w-[84px]">{md(date)} {weekday(date)}</span>예약된 글 없음
            {hasDraft && <button type="button" className="font-bold text-accent" onClick={onDraft}>초안 보기</button>}
        </div>
    );
}

function ResultsTable({ results }: { results: ThreadResult[] }) {
    if (!results.length) return null;
    return (
        <Fold title="글 종류별 반응" n={results.length} className="mt-5">
            <Table caption="글 종류별 반응" minWidth={460} head={[{ label: "날짜" }, { label: "글" }, { label: "조회", num: true }, { label: "프로필 방문", num: true }, { label: "팔로우", num: true }]}>
                {results.map((r, i) => (
                    <tr key={i}><td className="pica-num whitespace-nowrap">{md(r.date) || r.date}</td><td>{r.name}{r.kind ? <span className="text-ink-soft"> · {r.kind}</span> : null}</td>
                        <td className="pica-num text-right">{r.views ?? ""}</td><td className="pica-num text-right">{r.profile ?? ""}</td><td className="pica-num text-right">{r.follows ?? ""}</td></tr>
                ))}
            </Table>
            {results[0]?.checked && <p className="mt-1.5 px-1 text-[12px] text-ink-soft">확인한 때: {results[0].checked}</p>}
        </Fold>
    );
}

type Tab = "draft" | "next" | "posted";
const PAGE = 20;

export default function AdminSnsThreadsPage() {
    const snap = useSnapshot("sns_threads");
    const plan = useMemo(() => readThreads(snap.data), [snap.data]);
    const [now] = useState(() => kstNow());
    const next = useMemo(() => toPost(plan.posts, now), [plan.posts, now]);
    const drafts = useMemo(() => splitByTime(plan.drafts, "0000-00-00 00:00").upcoming, [plan.drafts]);
    const nextItems = useMemo(() => withGaps(next, drafts, now.slice(0, 10)), [next, drafts, now]);
    const posted = useMemo(() => postedItems(plan), [plan]);
    const counts = useMemo(() => sourceCounts(posted), [posted]);
    const [tab, setTab] = useState<Tab>("next");
    const [filter, setFilter] = useState<HistoryFilter>("");
    const [sort, setSort] = useState<HistorySort>("new");
    const [shown, setShown] = useState(PAGE);
    const sorted = useMemo(() => sortHistory(posted, filter, sort), [posted, filter, sort]);
    const page = sorted.slice(0, shown);
    const days = useMemo(() => {
        const g: { date: string; items: ThreadHistory[] }[] = [];
        for (const h of page) { const d = (h.at || "").slice(0, 10); const last = g[g.length - 1]; if (last && last.date === d) last.items.push(h); else g.push({ date: d, items: [h] }); }
        return g;
    }, [page]);
    const dayTotal = (d: string) => sorted.filter(h => (h.at || "").startsWith(d)).length;
    const { reqs, err: reqErr, loaded: reqLoaded, reload: reloadReqs } = useEditRequests();
    // PC 가 반영을 마치면(화면을 연 뒤 새로 done) 고쳐진 글을 받으려고 읽기 기억을 비우고 자료를 다시 읽는다
    const doneKey = reqs.filter(r => r.status === "done").map(r => r.id).join(",");
    const { reload: reloadSnap } = snap;
    const seenDone = useRef<string | null>(null);
    useEffect(() => {
        if (!reqLoaded) return;
        if (seenDone.current !== null && seenDone.current !== doneKey) { clearAdminReadCache(); reloadSnap(); }
        seenDone.current = doneKey;
    }, [reqLoaded, doneKey, reloadSnap]);

    const TABS: { key: Tab; label: string; n: number; d: string }[] = [
        { key: "draft", label: "초안", n: drafts.length, d: "아직 Threads에 예약하지 않은 글입니다." },
        { key: "next", label: "올라갈 것", n: next.length, d: "«수정»에서 고쳐 저장하면 10분 안에 PC가 Threads 예약 글을 고칩니다." },
        { key: "posted", label: "게시함", n: posted.length, d: "Threads에 실제로 올라간 글입니다." },
    ];
    const cur = TABS.find(x => x.key === tab) || TABS[1];
    const pickFilter = (k: HistoryFilter) => { setFilter(k); setShown(PAGE); };
    const pickSort = (k: HistorySort) => { setSort(k); setShown(PAGE); };

    return (
        <div>
            <PageHead title="쓰레드" desc={<>새 예약·삭제는 Threads에서 합니다. {snap.loading || snap.error ? "" : basisLabel(snap.updatedAt)}</>}
                right={<>
                    {plan.manage && <LinkPill external href={plan.manage}>예약 관리</LinkPill>}
                    {plan.profile && <LinkPill external href={plan.profile}>프로필</LinkPill>}
                </>} />
            {snap.error && <ErrorNote>쓰레드 자료를 읽지 못했습니다: {snap.error}</ErrorNote>}
            {reqErr && <ErrorNote>수정 요청 기록을 읽지 못했습니다 — 반영을 기다리는 글에도 «수정»이 열려 있을 수 있습니다: {reqErr}</ErrorNote>}

            {!snap.error && <>
                {/* 휴대폰: 작은 풀이는 숨기고, 개수가 홀수면 마지막 칸을 두 칸 폭으로(12/24 시안) */}
                {plan.account.length > 0 && (
                    <div className="mt-4 [&>div>:last-child:nth-child(odd)]:col-span-2 [&>div>div>span:nth-child(3)]:hidden md:[&>div>div>span:nth-child(3)]:block">
                        <StatBand items={plan.account.map(a => ({ label: a.label || "", value: a.value, sub: a.sub }))} />
                    </div>
                )}

                <StageTabs items={TABS} value={cur.key} onChange={setTab} label="단계" loading={snap.loading} />
                <p className="my-3 px-1 text-[13px] text-ink-soft">{cur.d}</p>

                {snap.loading ? <Loading /> : <>
                    {cur.key === "draft" && (drafts.length === 0 ? <Empty>초안이 없습니다.</Empty>
                        : <List>{drafts.map((p, i) => <PostRow key={`d-${i}`} p={p} now={now} draft />)}</List>)}

                    {cur.key === "next" && (next.length === 0 ? <Empty>올라갈 글이 없습니다.</Empty>
                        : <List>{nextItems.map((x, i) => x.kind === "gap"
                            ? <GapRow key={`g-${x.date}`} date={x.date} hasDraft={x.hasDraft} onDraft={() => setTab("draft")} />
                            : <PostRow key={`${x.p.date}-${x.p.time}-${i}`} p={x.p} now={now}
                                edit={x.p.date ? { posts: plan.posts, req: requestFor(reqs, x.p), onChanged: reloadReqs } : undefined} />)}</List>)}

                    {cur.key === "posted" && (<>
                        <Chips<HistoryFilter> label="거르기" value={filter} onChange={pickFilter}
                            items={[{ key: "", label: "전체", n: counts[""] }, { key: "text", label: "Threads 글", n: counts.text }, { key: "insta", label: "인스타 공유", n: counts.insta }]}
                            right={<div className="flex flex-wrap gap-1.5" role="group" aria-label="정렬">
                                {([["new", "최근"], ["replies", "답글 많은"], ["likes", "좋아요 많은"]] as [HistorySort, string][]).map(([k, t]) => (
                                    <button key={k} type="button" aria-pressed={sort === k} onClick={() => pickSort(k)}
                                        className={`h-8 px-1.5 text-[13px] font-semibold ${sort === k ? "text-accent underline underline-offset-[5px]" : "text-ink-soft"}`}>{t}</button>
                                ))}
                            </div>} />
                        {sorted.length === 0 ? <Empty>올라간 글이 없습니다.</Empty>
                            : sort === "new" ? days.map(g => (
                                <section key={g.date}>
                                    <SectionHead title={mdw(g.date)} sub={<span className="pica-num">{dayTotal(g.date)}건</span>} />
                                    <List>{g.items.map((h, i) => <HistoryRow key={`${h.at}-${i}`} h={h} showDate={false} />)}</List>
                                </section>
                            )) : <List className="mt-3.5">{page.map((h, i) => <HistoryRow key={`${h.at}-${i}`} h={h} showDate />)}</List>}
                        <MoreButton left={sorted.length - shown} onClick={() => setShown(shown + PAGE)} />
                        <ResultsTable results={plan.results} />
                    </>)}
                </>}
            </>}
        </div>
    );
}
