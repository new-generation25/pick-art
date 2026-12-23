"use client";

// SNS 관리 › 쓰레드 (2026-12-23 운영자 «피카앱에서 예정된 쓰레드 글을 볼 수 있도록 공개판단 옆에 sns관리를 만들고»).
// 12/24 운영자 «쓰레드탭 ui도 조금더 개선해»(시안 docs/insta/쓰레드탭_시안.html): 계정 숫자 한 띠, 글은 카드 대신 흰 목록의 줄,
//   «올라갈 것»에 글 없는 날 줄, 게시함은 날짜별 줄·건수 거르기·정렬(최근/답글/좋아요)·20건씩 더 보기. 색은 화면 팔레트만.
// 12/24 운영자 «인스타그램 처럼 올라갈것 게시함 등 탭으로 구분해야지. 지난 자료도 넣고»: 탭 «초안 / 올라갈 것 / 게시함»(처음은 올라갈 것).
//   게시함 = 실제로 올라간 글(sns_threads.data.history, 없으면 posts 의 posted). 시각이 지났는데 올라간 기록이 없는 글은 «올라갈 것» 맨 위.
// 오늘부터 예정된 글을 날짜·시각 순으로, 글 전문과 이어지는 글까지. 바꿀 문구(proposal)가 있으면 «지금 예약된 글»과 나눠 보인다.
// 초안(drafts)은 «예약 안 함». 자료: ops_snapshots sns_threads(lib/snsPlan.ts)
// 12/23 운영자 «수동버튼 추가해서 저장하면 수정 반영하도록», «업로드 된건 업로드 됐다고. 표시.», «이 기능 앱 내의 쓰레드 페이지에 넣어»:
//   예정 글 «수정» → «저장하고 Threads에 반영» = insta_now_requests(kind=threads_edit, payload={before,after}) 한 줄.
//   PC(now_requests.py 10분마다 → threads_edit.py)가 Threads 예약 글을 고치고 자료를 다시 올린다. 올라간 글은 posts[].posted 로 «업로드됨».
import { useCallback, useEffect, useMemo, useState } from "react";
import { ExternalLink } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAdmin } from "@/components/admin/AdminShell";
import {
    charCount, checkEdit, dayDiff, editTitle, foldBody, kstNow, pickEdit, postedItems, readThreads, requestFor, sortHistory, sourceCounts,
    splitByTime, toPost, uploadState, withGaps, THREADS_LIMIT,
    type EditFields, type EditRequest, type HistoryFilter, type HistorySort, type ThreadHistory, type ThreadPost, type ThreadResult,
} from "@/lib/snsPlan";
import { basisLabel, useSnapshot } from "../snapshot";

const BTN = "h-8 rounded-full px-3 text-[13px] font-semibold disabled:opacity-50";

/** 쓰레드 수정 요청 줄들. 반영을 기다리는 줄이 있으면 1분마다 다시 읽는다 */
function useEditRequests() {
    const [reqs, setReqs] = useState<EditRequest[]>([]);
    const [tick, setTick] = useState(0);
    const reload = useCallback(() => setTick(t => t + 1), []);
    useEffect(() => {
        let cancelled = false;
        void supabase.from("insta_now_requests").select("id,status,requested_at,done_at,result,payload")
            .eq("kind", "threads_edit").order("requested_at", { ascending: false }).limit(60)
            .then(({ data }) => { if (!cancelled && data) setReqs(data as EditRequest[]); });
        return () => { cancelled = true; };
    }, [tick]);
    const waiting = reqs.some(r => r.status === "pending" || r.status === "running");
    useEffect(() => {
        if (!waiting) return;
        const t = setInterval(reload, 60_000);
        return () => clearInterval(t);
    }, [waiting, reload]);
    return { reqs, reload };
}

const hm = (iso?: string | null) => {
    if (!iso) return "";
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Seoul" });
};
const isDay = (s?: string | null) => /^\d{4}-\d{2}-\d{2}$/.test(s || "");
/** «12/24» */
const md = (date: string) => (isDay(date.slice(0, 10)) ? `${+date.slice(5, 7)}/${+date.slice(8, 10)}` : date);
/** «목» */
const wd = (date: string) => { const [y, m, d] = date.slice(0, 10).split("-").map(Number); return "일월화수목금토"[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]; };

function Count({ text }: { text: string }) {
    const n = charCount(text.trim());
    return <span className={`pica-num text-[11.5px] ${n > THREADS_LIMIT ? "font-bold text-red-700" : "text-ink-soft"}`}>{n}/{THREADS_LIMIT}</span>;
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
                <button type="button" className={`${BTN} bg-accent text-white`} disabled={busy || !check.ok} onClick={save}>
                    {busy ? "요청하는 중…" : "저장하고 Threads에 반영"}</button>
                <button type="button" className={`${BTN} bg-paper text-ink`} disabled={busy} onClick={onCancel}>닫기</button>
                {!check.ok && <span className="text-[12.5px] font-semibold text-[#8a4b00]">{check.why}</span>}
                {err && <span className="text-[12.5px] font-semibold text-red-700">{err}</span>}
            </div>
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
    const box = "mt-3 flex flex-wrap items-center gap-2 rounded-xl px-3 py-2 text-[13px] font-semibold";
    if (r.status === "pending") return (
        <div className={`${box} bg-accent-soft text-accent`}>반영 요청함 · 10분 안에 PC가 시작
            <button type="button" className={`${BTN} h-7 bg-card text-ink`} disabled={busy} onClick={cancel}>요청 취소</button>
            {msg && <span className="text-red-700">{msg}</span>}
        </div>);
    if (r.status === "running") return <div className={`${box} bg-accent-soft text-accent`}>Threads에 반영 중</div>;
    if (r.status === "done") return <div className={`${box} bg-accent-soft text-accent`}>반영됨{r.done_at ? ` · ${hm(r.done_at)}` : ""}{r.result ? <span className="font-normal"> — {r.result}</span> : null}</div>;
    if (r.status === "failed") return <div className={`${box} bg-paper text-red-700`}>반영하지 못함: <span className="font-normal">{r.result || "이유가 적히지 않음"} — «수정»을 눌러 다시 저장할 수 있습니다</span></div>;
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
        <article className="grid gap-2.5 border-t border-line px-4 py-4 first:border-t-0 md:grid-cols-[84px_minmax(0,1fr)_230px] md:gap-5 md:px-5 md:py-[18px]">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 md:block">
                <b className="pica-num block text-[18px] leading-tight text-ink md:text-[22px]">{isDay(p.date) ? md(p.date as string) : "날짜 미정"}</b>
                {isDay(p.date) && <span className="block text-[13px] text-ink-soft">{wd(p.date as string)}요일{p.time ? ` ${p.time.slice(0, 5)}` : ""}</span>}
                {!draft && !unconfirmed && (k === 0 || k === 1) && <em className="inline-block rounded-full bg-accent px-2 text-[12px] font-semibold not-italic leading-[1.7] text-white md:mt-1.5">{k ? "내일" : "오늘"}</em>}
                {unconfirmed && <em className="inline-block rounded-full bg-paper px-2 text-[12px] font-semibold not-italic leading-[1.7] text-ink md:mt-1.5">예약 시각 지남 · 업로드 확인 전</em>}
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
                    {draft ? <span className="rounded-full bg-paper px-3 py-1.5 text-[13px] font-bold text-ink">초안 · 예약 안 함</span>
                        : canEdit && <button type="button" className="order-2 h-[34px] rounded-full bg-accent-soft px-4 text-[13px] font-bold text-accent disabled:opacity-50 md:order-none"
                            disabled={locked} onClick={() => setEditing(true)} title={locked ? "반영을 기다리는 요청이 있어 잠겼습니다" : "이 예약 글을 고칩니다"}>수정</button>}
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
        <article className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 border-t border-line px-3.5 py-3 first:border-t-0 md:grid-cols-[48px_minmax(0,1fr)_170px_62px] md:items-start md:gap-4 md:px-[18px]">
            <div className="pica-num col-span-2 text-[13.5px] leading-snug text-ink-soft md:col-span-1 md:leading-[1.7]">{showDate ? md(h.at || "") : (h.at || "").slice(11, 16)}</div>
            <div className="col-span-2 min-w-0 md:col-span-1">
                <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="block w-full text-left">
                    {open
                        ? <span className="block whitespace-pre-wrap break-words text-[14.5px] leading-[1.6] text-ink">{[h.body || "", ...(h.more || [])].join("\n\n")}</span>
                        : <span className={`block whitespace-pre-line break-words text-[14.5px] leading-[1.6] ${insta ? "line-clamp-1 text-ink-soft" : "line-clamp-2 text-ink"}`}>{foldBody(h.body || "") || "(글 없음)"}</span>}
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
        <div className="flex items-center gap-3 border-t border-dashed border-line bg-paper/50 px-4 py-3 text-[13.5px] text-ink-soft md:gap-5 md:px-5">
            <span className="pica-num font-bold md:w-[84px]">{md(date)} {wd(date)}</span>예약된 글 없음
            {hasDraft && <button type="button" className="font-bold text-accent" onClick={onDraft}>초안 보기</button>}
        </div>
    );
}

function ResultsTable({ results }: { results: ThreadResult[] }) {
    if (!results.length) return null;
    return (
        <details className="mt-3 rounded-2xl bg-card p-4">
            <summary className="cursor-pointer text-[14px] font-bold text-ink">글 종류별 반응</summary>
            <div className="mt-3 overflow-x-auto">
                <table className="w-full text-[13px]">
                    <thead><tr className="text-left text-ink-soft"><th className="py-1 pr-2">날짜</th><th className="pr-2">글</th><th className="pr-2 text-right">조회</th><th className="pr-2 text-right">프로필 방문</th><th className="text-right">팔로우</th></tr></thead>
                    <tbody>{results.map((r, i) => (
                        <tr key={i} className="border-t border-line"><td className="py-1.5 pr-2">{r.date}</td><td className="pr-2">{r.name}{r.kind ? <span className="text-ink-soft"> · {r.kind}</span> : null}</td>
                            <td className="pica-num pr-2 text-right">{r.views ?? ""}</td><td className="pica-num pr-2 text-right">{r.profile ?? ""}</td><td className="pica-num text-right">{r.follows ?? ""}</td></tr>
                    ))}</tbody>
                </table>
                {results[0]?.checked && <p className="mt-1 text-[11.5px] text-ink-soft">확인한 때: {results[0].checked}</p>}
            </div>
        </details>
    );
}

type Tab = "draft" | "next" | "posted";
const PAGE = 20;
const LIST = "overflow-hidden rounded-2xl bg-card shadow-[0_1px_4px_rgba(30,26,21,.1)]";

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
    const { reqs, reload: reloadReqs } = useEditRequests();
    // PC 가 반영을 마치면(done) 고쳐진 글을 받으려고 자료를 다시 읽는다
    const doneKey = reqs.filter(r => r.status === "done").map(r => r.id).join(",");
    const { reload: reloadSnap } = snap;
    useEffect(() => { if (doneKey) reloadSnap(); }, [doneKey, reloadSnap]);

    const TABS: { k: Tab; t: string; n: number; d: string }[] = [
        { k: "draft", t: "초안", n: drafts.length, d: "아직 Threads에 예약하지 않은 글입니다." },
        { k: "next", t: "올라갈 것", n: next.length, d: "«수정»에서 고쳐 저장하면 10분 안에 PC가 Threads 예약 글을 고칩니다." },
        { k: "posted", t: "게시함", n: posted.length, d: "Threads에 실제로 올라간 글입니다." },
    ];
    const cur = TABS.find(x => x.k === tab) || TABS[1];
    const acc = plan.account;
    const odd = acc.length % 2 === 1;
    const pickFilter = (k: HistoryFilter) => { setFilter(k); setShown(PAGE); };
    const pickSort = (k: HistorySort) => { setSort(k); setShown(PAGE); };

    return (
        <div className="pt-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                    <h1 className="pica-display text-[25px] leading-tight text-ink">쓰레드</h1>
                    <p className="mt-0.5 text-[13px] text-ink-soft">새 예약·삭제는 Threads에서 합니다. {basisLabel(snap.updatedAt)}</p>
                </div>
                <div className="flex gap-2">
                    {plan.manage && <a href={plan.manage} target="_blank" rel="noreferrer" className="flex h-9 items-center gap-1.5 rounded-full bg-card px-3 text-[13px] font-semibold text-ink no-underline shadow-[0_1px_4px_rgba(30,26,21,.12)]">예약 관리 <ExternalLink size={14} aria-hidden /></a>}
                    {plan.profile && <a href={plan.profile} target="_blank" rel="noreferrer" className="flex h-9 items-center gap-1.5 rounded-full bg-card px-3 text-[13px] font-semibold text-ink no-underline shadow-[0_1px_4px_rgba(30,26,21,.12)]">프로필 <ExternalLink size={14} aria-hidden /></a>}
                </div>
            </div>
            {snap.error && <p className="mt-3 text-[14px] font-semibold text-red-700">읽지 못했습니다: {snap.error}</p>}

            {acc.length > 0 && (
                <dl className="mt-4 grid grid-cols-2 rounded-[14px] bg-card shadow-[0_1px_4px_rgba(30,26,21,.08)] md:flex">
                    {acc.map((a, i) => {
                        const lastOdd = odd && i === acc.length - 1;
                        return (
                            <div key={i} className={`min-w-0 px-3.5 py-2.5 md:flex-1 md:border-l md:border-line md:py-3 md:first:border-l-0 ${lastOdd ? "col-span-2 flex items-baseline gap-2 border-t border-line md:block md:border-t-0" : ""}`}>
                                <dt className="text-[12px] text-ink-soft">{a.label}</dt>
                                <dd className="pica-num m-0 text-[18px] font-bold leading-snug text-ink">{a.value}</dd>
                                {a.sub && <p className="hidden text-[11.5px] leading-snug text-ink-soft md:block">{a.sub}</p>}
                            </div>
                        );
                    })}
                </dl>
            )}

            <nav className="mt-5 grid grid-cols-3 gap-2" aria-label="단계">
                {TABS.map(x => (
                    <button key={x.k} type="button" aria-pressed={cur.k === x.k} onClick={() => setTab(x.k)}
                        className={`flex flex-col items-start rounded-[14px] px-3.5 py-2.5 text-left ${cur.k === x.k ? "bg-ink text-paper" : "bg-card text-ink shadow-[0_1px_4px_rgba(30,26,21,.08)]"}`}>
                        <span className="text-[13px] font-bold">{x.t}</span>
                        <span className="pica-num text-[22px] font-bold leading-tight">{snap.loading ? "…" : x.n}<span className="ml-0.5 text-[13px] font-semibold">건</span></span>
                    </button>
                ))}
            </nav>
            <p className="mx-0.5 my-3 text-[13px] text-ink-soft">{cur.d}</p>

            {snap.loading ? <p className="py-8 text-center text-ink-soft">불러오는 중…</p> : <>
                {cur.k === "draft" && (drafts.length === 0 ? <p className="py-6 text-[14px] text-ink-soft">초안이 없습니다.</p>
                    : <div className={LIST}>{drafts.map((p, i) => <PostRow key={`d-${i}`} p={p} now={now} draft />)}</div>)}

                {cur.k === "next" && (next.length === 0 ? <p className="py-6 text-[14px] text-ink-soft">올라갈 글이 없습니다.</p>
                    : <div className={LIST}>{nextItems.map((x, i) => x.kind === "gap"
                        ? <GapRow key={`g-${x.date}`} date={x.date} hasDraft={x.hasDraft} onDraft={() => setTab("draft")} />
                        : <PostRow key={`${x.p.date}-${x.p.time}-${i}`} p={x.p} now={now}
                            edit={x.p.date ? { posts: plan.posts, req: requestFor(reqs, x.p), onChanged: reloadReqs } : undefined} />)}</div>)}

                {cur.k === "posted" && (<>
                    <div className="mt-3.5 flex flex-wrap justify-between gap-x-4 gap-y-2">
                        <div className="flex flex-wrap gap-1.5" role="group" aria-label="거르기">
                            {([["", "전체"], ["text", "Threads 글"], ["insta", "인스타 공유"]] as [HistoryFilter, string][]).map(([k, t]) => (
                                <button key={k || "all"} type="button" aria-pressed={filter === k} onClick={() => pickFilter(k)}
                                    className={`h-[34px] rounded-full px-3 text-[13px] font-semibold ${filter === k ? "bg-ink text-paper" : "bg-card text-ink"}`}>{t} <span className="pica-num">{counts[k]}</span></button>
                            ))}
                        </div>
                        <div className="flex flex-wrap gap-1.5" role="group" aria-label="정렬">
                            {([["new", "최근"], ["replies", "답글 많은"], ["likes", "좋아요 많은"]] as [HistorySort, string][]).map(([k, t]) => (
                                <button key={k} type="button" aria-pressed={sort === k} onClick={() => pickSort(k)}
                                    className={`h-[34px] px-1.5 text-[13px] font-semibold ${sort === k ? "text-accent underline underline-offset-[5px]" : "text-ink-soft"}`}>{t}</button>
                            ))}
                        </div>
                    </div>
                    {sorted.length === 0 ? <p className="py-6 text-[14px] text-ink-soft">올라간 글이 없습니다.</p>
                        : sort === "new" ? days.map(g => (
                            <section key={g.date}>
                                <h3 className="pica-num mx-0.5 mb-2 mt-[22px] text-[14px] font-bold text-ink">{md(g.date)} ({wd(g.date)})<span className="ml-1.5 font-medium text-ink-soft">{dayTotal(g.date)}건</span></h3>
                                <div className={LIST}>{g.items.map((h, i) => <HistoryRow key={`${h.at}-${i}`} h={h} showDate={false} />)}</div>
                            </section>
                        )) : <div className={`${LIST} mt-3.5`}>{page.map((h, i) => <HistoryRow key={`${h.at}-${i}`} h={h} showDate />)}</div>}
                    {sorted.length > shown && (
                        <button type="button" onClick={() => setShown(shown + PAGE)}
                            className="mx-auto mt-4 block h-10 rounded-full bg-card px-[22px] text-[14px] font-bold text-ink shadow-[0_1px_4px_rgba(30,26,21,.12)]">{Math.min(PAGE, sorted.length - shown)}건 더 보기</button>
                    )}
                    <ResultsTable results={plan.results} />
                </>)}
            </>}
        </div>
    );
}
