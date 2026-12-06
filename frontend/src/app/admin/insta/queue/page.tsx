"use client";

// 현황 › 인스타 업로드 대기열 (specs/032, 운영자 2026-12-05 «인스타 업로드 대기열 기능을 피카에 넣어 거기서 검토하고 배정할수 있도록»,
// 문화정보 수집 세션이 전달). 표 insta_queue(관리자만 읽고 고침, 마이그레이션 20261205120000).
// PC(insta_state.py queue-push)가 카드를 올리고 날짜·순서를 자동 배정(assigned_by='auto')한다. 여기서 바꾸면 assigned_by=운영자가 되어
// PC 자동 배정이 다시 건드리지 않는다. 1회차 「게시」는 그날 approved(승인한 줄)만 slot 순으로 올린다(2026-12-06 운영자 «승인한 줄만 게시»).
// 카드 그림은 보기만 한다(디자인은 make_insta_cards.py 몫). 경고 계산은 lib/instaQueue.ts.

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ExternalLink } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAdmin } from "@/components/admin/AdminShell";
import { todayKST } from "@/lib/utils";
import {
    CONSENT_LABEL, FEED_CAP, STORY_CAP, PENDING, dayRows, lastFeedPost, moveSlot, nextSlot, postedGroups, remain, warningsOf, ymd,
    type Consent, type ConsentType, type QEvent, type QRow, type QStatus,
} from "@/lib/instaQueue";

const COLS = "id,event_id,kind,title,region,source_account,mentions,caption,card_urls,why,consent_basis,status,planned_date,slot,assigned_by,note,skipped_reason,posted_url,posted_at,created_by,created_at,updated_at,updated_by,consent_type,origin,venue,event_start,event_end,scale,urgency";
const STATUS_LABEL: Record<QStatus, string> = { queued: "승인 기다림", approved: "승인함", hold: "보류", rejected: "반려", posted: "게시함", skipped: "건너뜀" };
const WD = ["일", "월", "화", "수", "목", "금", "토"];
const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
const dayLabel = (d: string, today: string) => `${md(d)} (${WD[new Date(`${d}T00:00:00Z`).getUTCDay()]})${d === today ? " 오늘" : ""}`;
const who = (s: string | null) => (!s ? "" : s === "auto" ? "자동 배정" : s.split("@")[0]);
const fmtAt = (iso: string | null) => iso ? new Date(iso).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Seoul" }) : "";
const btn = "h-8 rounded-full px-3 text-[13px] font-semibold disabled:opacity-50";
type AskedRaw = { id: string; status: string; source_url: string | null; consent: Consent | null; title: string | null; reason: string | null; dend: string | null };
type NoCard = { raw: AskedRaw; ev?: QEvent & { status?: string } };
const periodOf = (ev: QEvent | undefined, dend: string | null) => {
    const s = ymd(ev?.event_date_start), e = ymd(ev?.event_date_end) || ymd(dend);
    return s ? (e && e !== s ? `${md(s)}~${md(e)}` : md(s)) : e ? `~${md(e)}` : "";
};

function Slides({ urls, title }: { urls: string[]; title: string }) {
    const [i, setI] = useState(0);
    if (!urls.length) return <div className="flex aspect-[4/5] w-full items-center justify-center rounded-[10px] bg-paper text-[13px] text-ink-soft">카드 그림 없음</div>;
    const k = Math.min(i, urls.length - 1);
    return (
        <button type="button" onClick={() => setI((k + 1) % urls.length)} aria-label={`${title} 카드 ${k + 1}/${urls.length}장, 눌러서 다음 장`}
            className="relative block w-full overflow-hidden rounded-[10px] bg-paper">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={urls[k]} alt="" loading="lazy" className="aspect-[4/5] w-full object-contain" />
            <span className="pica-num absolute bottom-1.5 right-1.5 rounded-full bg-ink/75 px-2 py-0.5 text-[12px] font-bold text-paper">{k + 1}/{urls.length}</span>
        </button>
    );
}

const BACKFILL = "기록 옮김(posted.json)";
/** 카드 맨 위 한 줄: 지금 어느 단계이고 언제 올라가는지(운영자 2026-12-06 «어떻게 된 시스템인지 이해가 잘 되지 않아») */
function stageLine(r: QRow, today: string): string {
    const d = r.planned_date, when = d ? `${dayLabel(d, today)} 오전 10시` : "";
    switch (r.status) {
        case "queued": return d ? (d < today ? `② 승인 기다림 · 잡힌 날(${md(d)})이 지났습니다 — 다음 회차가 새 날을 잡습니다` : `② 승인 기다림 · 승인하면 ${when}에 올라갑니다`) : "② 승인 기다림 · 날짜가 아직 없습니다";
        case "approved": return d ? (d < today ? `③ 승인함 · ${md(d)}에 올라가지 못했습니다` : `③ 승인함 · ${when} 1회차가 올립니다`) : "③ 승인함 · 날짜를 정해 주세요";
        case "posted": return `④ 게시함 · ${fmtAt(r.posted_at) || (d ? md(d) : "")}`;
        case "hold": return "보류 · 날짜를 정하고 승인하면 다시 올라갈 수 있습니다";
        case "skipped": return `건너뜀 · ${r.skipped_reason || "게시 단계가 올리지 못함"}`;
        default: return STATUS_LABEL[r.status];
    }
}
const STAGE_TONE: Record<QStatus, string> = {
    queued: "bg-[#f6ead9] text-[#9a4b12]", approved: "bg-accent text-on-accent", posted: "bg-paper text-ink",
    hold: "bg-paper text-ink-soft", rejected: "bg-paper text-ink-soft", skipped: "bg-paper text-ink-soft",
};
const CH_LABEL: Record<string, string> = { DM: "DM", dm: "DM", comment: "댓글" };
/** 허락 받은 때 한 줄(운영자 2026-12-05 «대기열에는 언제 dm허락 받았는지») */
const consentLine = (c?: Consent) => c?.status === "yes" && c.at
    ? `${CH_LABEL[c.channel || ""] || c.channel || "허락"} ${fmtAt(c.at)}${c.first_at && c.first_at.slice(0, 10) !== c.at.slice(0, 10) ? ` (물은 때 ${fmtAt(c.first_at)})` : ""}`
    : "";

function QueueCard({ r, ev, rows, all, today, act, canMove = true, consent }: {
    r: QRow; ev?: QEvent; rows: QRow[]; all: QRow[]; today: string; canMove?: boolean; consent?: Consent;
    act: (ids: { id: string; patch: Partial<QRow> }[], done?: string) => Promise<boolean>;
}) {
    const [open, setOpen] = useState<"" | "caption" | "reject">("");
    const [caption, setCaption] = useState(r.caption || "");
    const [note, setNote] = useState(r.note || "");
    const [reason, setReason] = useState("");
    const [busy, setBusy] = useState(false);
    const run = async (ids: { id: string; patch: Partial<QRow> }[], done?: string) => { setBusy(true); const ok = await act(ids, done); setBusy(false); return ok; };
    const warns = warningsOf(r, rows, ev, today);
    const pending = PENDING.includes(r.status);
    const start = ymd(r.event_start) || ymd(ev?.event_date_start), end = ymd(r.event_end) || ymd(ev?.event_date_end);
    const left = remain(start, end, today);
    const lastPost = r.kind === "feed" ? lastFeedPost(all, r.source_account, r.id) : null;
    const period = start ? (end && end !== start ? `${md(start)}~${md(end)}` : md(start)) : "";
    const toDate = (d: string) => d && run([{ id: r.id, patch: { planned_date: d, slot: nextSlot(rows, d, r.kind, r.id), status: r.status === "approved" ? "approved" : "queued" } }], `${md(d)}로 옮겼습니다`);

    return (
        <article className="flex flex-col gap-2 rounded-[14px] bg-card p-3 shadow-[0_1px_4px_rgba(30,26,21,.08)]" aria-label={r.title || "카드"}>
            <p className={`rounded-[10px] px-2.5 py-1.5 text-[13px] font-bold leading-snug ${STAGE_TONE[r.status]}`} aria-label="단계">{stageLine(r, today)}</p>
            <Slides urls={r.card_urls || []} title={r.title || ""} />
            {r.created_by === BACKFILL && <p className="text-[12px] leading-snug text-ink-soft">대기열을 만들기 전(12/5 이전)에 올린 게시 기록을 옮긴 줄입니다. 실제 게시물은 아래 «게시» 주소에서 확인하세요.</p>}
            <div>
                <p className="text-[12px] font-bold text-ink-soft">
                    {r.kind === "feed" ? "피드" : "스토리"}{r.slot && r.status !== "posted" ? ` · 그날 ${r.slot}번째` : ""}
                    {r.assigned_by !== "auto" && r.status !== "posted" ? ` · ${who(r.assigned_by)}이(가) 고침` : ""}
                </p>
                <h3 className="mt-0.5 text-[15.5px] font-bold leading-snug text-ink">{r.title || ev?.title || "(제목 없음)"}</h3>
                <p className="text-[13px] text-ink-soft">{[r.region || ev?.region, period, r.venue || ev?.venue].filter(Boolean).join(" · ")}</p>
                <p className="mt-1 flex flex-wrap items-center gap-1 text-[12px] font-bold">
                    {r.consent_type && <span className={`rounded-full px-2 py-0.5 ${r.consent_type === "standing" ? "bg-accent text-on-accent" : "bg-paper text-ink"}`}>{CONSENT_LABEL[r.consent_type]}</span>}
                    {r.scale && <span className="rounded-full bg-paper px-2 py-0.5 text-ink">{r.scale}</span>}
                    {left && <span className={`rounded-full px-2 py-0.5 ${left.urgent ? "bg-[#f6ead9] text-[#9a4b12]" : "bg-paper text-ink-soft"}`}>{left.text}</span>}
                </p>
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 text-[13px] leading-snug">
                <dt className="text-ink-soft">출처</dt><dd className="break-all text-ink">{r.source_account || "—"}{r.kind === "feed" && r.source_account ? <span className="text-ink-soft"> · 마지막 피드 {lastPost ? md(lastPost) : "기록 없음"}</span> : null}</dd>
                {r.origin && <><dt className="text-ink-soft">행사 출처</dt><dd className="text-ink">{r.origin}</dd></>}
                <dt className="text-ink-soft">근거</dt><dd className="text-ink">{r.consent_basis || "—"}</dd>
                {consentLine(consent) && <><dt className="text-ink-soft">허락</dt><dd className="font-semibold text-ink">{consentLine(consent)}</dd></>}
                {r.why && <><dt className="text-ink-soft">한 줄</dt><dd className="text-ink">{r.why}</dd></>}
                {r.skipped_reason && <><dt className="text-ink-soft">건너뜀</dt><dd className="text-ink">{r.skipped_reason}</dd></>}
                {r.posted_url && <><dt className="text-ink-soft">게시</dt><dd><a href={r.posted_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 text-accent">{fmtAt(r.posted_at) || "게시물"} <ExternalLink size={12} aria-hidden /></a></dd></>}
            </dl>
            {warns.length > 0 && (
                <ul className="rounded-[10px] bg-[#f6ead9] px-2.5 py-1.5 text-[12.5px] font-semibold leading-snug text-[#9a4b12]" aria-label="경고">
                    {warns.map(w => <li key={w.code}>⚠ {w.text}</li>)}
                </ul>
            )}

            {(pending || r.status === "hold") && (
                <div className="flex flex-wrap items-center gap-1.5">
                    <label className="flex items-center gap-1 text-[13px] text-ink-soft">
                        {r.status === "hold" ? "배정" : "날짜"}
                        <input type="date" min={today} value={r.planned_date || ""} disabled={busy} onChange={e => toDate(e.currentTarget.value)}
                            className="h-8 rounded-[8px] border border-line bg-card px-1.5 text-[13px] text-ink" />
                    </label>
                    {pending && canMove && <>
                        <button type="button" disabled={busy} onClick={() => run(moveSlot(rows, r.id, -1).map(u => ({ id: u.id, patch: { slot: u.slot } })))} aria-label="순서 올리기" className={`${btn} bg-paper text-ink`}><ArrowUp size={14} aria-hidden /></button>
                        <button type="button" disabled={busy} onClick={() => run(moveSlot(rows, r.id, 1).map(u => ({ id: u.id, patch: { slot: u.slot } })))} aria-label="순서 내리기" className={`${btn} bg-paper text-ink`}><ArrowDown size={14} aria-hidden /></button>
                    </>}
                </div>
            )}
            {(pending || r.status === "hold") && (
                <div className="flex flex-wrap gap-1.5">
                    {r.status === "queued" && <button type="button" disabled={busy || !r.planned_date} onClick={() => run([{ id: r.id, patch: { status: "approved" } }], `승인했습니다 — ${r.planned_date ? `${md(r.planned_date)} 오전 10시에 올라갑니다` : "날짜를 정하면 올라갑니다"}`)} className={`${btn} bg-accent px-4 text-on-accent`}>승인 — {r.planned_date ? `${md(r.planned_date)}에 올리기` : "날짜 먼저"}</button>}
                    {r.status === "approved" && <button type="button" disabled={busy} onClick={() => run([{ id: r.id, patch: { status: "queued" } }], "승인을 취소했습니다 — 다시 승인하기 전에는 올라가지 않습니다")} className={`${btn} bg-paper text-ink`}>승인 취소</button>}
                    {pending && <button type="button" disabled={busy} onClick={() => run([{ id: r.id, patch: { status: "hold", planned_date: null, slot: null } }], "보류했습니다")} className={`${btn} bg-paper text-ink`}>보류</button>}
                    <button type="button" disabled={busy} onClick={() => setOpen(open === "reject" ? "" : "reject")} className={`${btn} bg-paper text-ink`}>반려</button>
                    <button type="button" onClick={() => setOpen(open === "caption" ? "" : "caption")} className={`${btn} bg-paper text-ink`}>캡션</button>
                </div>
            )}
            {!pending && r.status !== "hold" && r.caption && <button type="button" onClick={() => setOpen(open === "caption" ? "" : "caption")} className={`${btn} self-start bg-paper text-ink`}>캡션 보기</button>}

            {open === "reject" && (
                <div className="flex flex-col gap-1.5">
                    <input value={reason} onChange={e => setReason(e.currentTarget.value)} placeholder="반려 사유" aria-label="반려 사유"
                        className="h-9 rounded-[8px] border border-line bg-card px-2 text-[13.5px] text-ink" />
                    <button type="button" disabled={busy || !reason.trim()} onClick={async () => { if (await run([{ id: r.id, patch: { status: "rejected", planned_date: null, slot: null, note: `반려: ${reason.trim()}${r.note ? `\n${r.note}` : ""}` } }], "반려했습니다")) setOpen(""); }}
                        className={`${btn} self-start bg-ink text-paper`}>반려하기</button>
                </div>
            )}
            {open === "caption" && (
                <div className="flex flex-col gap-1.5">
                    <textarea value={caption} onChange={e => setCaption(e.currentTarget.value)} readOnly={!(pending || r.status === "hold")} rows={Math.min(14, Math.max(4, caption.split("\n").length + 1))} aria-label="캡션"
                        className="w-full rounded-[10px] border border-line bg-card px-2.5 py-2 text-[13.5px] leading-relaxed text-ink" />
                    {(r.mentions?.length ?? 0) > 0 && <p className="text-[12px] text-ink-soft">태그 {r.mentions!.join(" ")}</p>}
                    {(pending || r.status === "hold") && (
                        <div className="flex items-center gap-1.5">
                            <span className="text-[12px] text-ink-soft">{caption.length}자</span>
                            <button type="button" disabled={busy || caption === (r.caption || "") || !caption.trim()} onClick={() => run([{ id: r.id, patch: { caption } }], "캡션을 저장했습니다")} className={`${btn} ml-auto bg-accent text-on-accent`}>캡션 저장</button>
                        </div>
                    )}
                </div>
            )}
            <div className="flex items-center gap-1.5">
                <input value={note} onChange={e => setNote(e.currentTarget.value)} placeholder="메모" aria-label="운영자 메모"
                    className="h-8 min-w-0 flex-1 rounded-[8px] border border-line bg-card px-2 text-[13px] text-ink" />
                {note !== (r.note || "") && <button type="button" disabled={busy} onClick={() => run([{ id: r.id, patch: { note: note.trim() || null } }], "메모를 저장했습니다")} className={`${btn} bg-paper text-ink`}>저장</button>}
            </div>
            <p className="text-[11.5px] text-ink-soft">마지막으로 고친 때 {fmtAt(r.updated_at)}{r.updated_by ? ` · ${who(r.updated_by)}` : ""}</p>
        </article>
    );
}

export default function InstaQueuePage() {
    const { email } = useAdmin();
    const today = todayKST();
    const [rows, setRows] = useState<QRow[] | null>(null);
    const [past, setPast] = useState<QRow[]>([]);
    const [all, setAll] = useState<QRow[]>([]);
    const [fConsent, setFConsent] = useState<"" | ConsentType>("");
    const [fRegion, setFRegion] = useState("");
    const [sort, setSort] = useState<"slot" | "urgent">("slot");
    const [events, setEvents] = useState<Record<string, QEvent>>({});
    const [consents, setConsents] = useState<Record<string, Consent>>({}); // raw_post_id → 허락 기록
    const [noCard, setNoCard] = useState<NoCard[]>([]);
    const [err, setErr] = useState("");
    const [msg, setMsg] = useState("");

    const load = useCallback(async () => {
        const [live, done, inQueue, asked] = await Promise.all([
            supabase.from("insta_queue").select(COLS).in("status", ["queued", "approved", "hold", "posted"]).or(`status.neq.posted,planned_date.gte.${today}`),
            supabase.from("insta_queue").select(COLS).in("status", ["posted", "skipped"]).order("posted_at", { ascending: false, nullsFirst: false }).limit(80),
            supabase.from("insta_queue").select("event_id"),
            // 허락(DM·댓글 yes)을 받은 글 — 아직 카드가 없는 것을 위에 보이려고(운영자 2026-12-05 «동의를 받았는데, 아직 콘텐츠가 만들어지지 않은것»)
            supabase.from("raw_posts").select("id,status,source_url,consent:content->consent_ask,title:content->>title,reason:content->>review_reason,dend:content->ai_suggestion->>date_end")
                .filter("content->consent_ask->>status", "eq", "yes").not("status", "in", "(REJECTED,DUPLICATE,EXPIRED)"),
        ]);
        const e = live.error || done.error;
        if (e) { setErr(/insta_queue/.test(e.message) && /exist|find/.test(e.message) ? "대기열 표(insta_queue)가 아직 DB 에 없습니다. 마이그레이션 적용 뒤에 보입니다." : `대기열을 읽지 못했습니다: ${e.message}`); setRows([]); return; }
        const all = [...(live.data || []), ...(done.data || [])] as QRow[];
        const askedRows = (asked.data || []) as unknown as AskedRaw[];
        const ids = [...new Set(all.map(r => r.event_id).filter(Boolean))] as string[];
        const evs: Record<string, QEvent> = {};
        const [byId, byRaw] = await Promise.all([
            ids.length ? supabase.from("events").select("id,title,event_date_start,event_date_end,region,venue,raw_post_id").in("id", ids) : Promise.resolve({ data: [] }),
            askedRows.length ? supabase.from("events").select("id,title,event_date_start,event_date_end,region,venue,raw_post_id,status").in("raw_post_id", askedRows.map(a => a.id)) : Promise.resolve({ data: [] }),
        ]);
        for (const x of [...((byId.data || []) as QEvent[]), ...((byRaw.data || []) as QEvent[])]) evs[x.id] = x;
        setEvents(evs);
        // 대기열 카드의 허락 시각: 행사의 raw_post_id → raw_posts.content.consent_ask
        const rawIds = [...new Set(Object.values(evs).map(x => x.raw_post_id).filter(Boolean))] as string[];
        const cons: Record<string, Consent> = {};
        for (const a of askedRows) if (a.consent) cons[a.id] = a.consent;
        const missing = rawIds.filter(id => !cons[id]);
        if (missing.length) {
            const { data } = await supabase.from("raw_posts").select("id,consent:content->consent_ask").in("id", missing);
            for (const x of (data || []) as unknown as { id: string; consent: Consent | null }[]) if (x.consent) cons[x.id] = x.consent;
        }
        setConsents(cons);
        // 허락은 받았는데 대기열(카드)에 아직 없는 것
        const queued = new Set(((inQueue.data || []) as { event_id: string | null }[]).map(x => x.event_id).filter(Boolean));
        const evByRaw = new Map(((byRaw.data || []) as (QEvent & { status?: string })[]).map(x => [x.raw_post_id, x]));
        const nc: NoCard[] = [];
        for (const a of askedRows) {
            const ev = evByRaw.get(a.id);
            if (ev && queued.has(ev.id)) continue;
            const end = ymd(ev?.event_date_end) || ymd(ev?.event_date_start) || ymd(a.dend);
            if (end && end < today) continue;
            nc.push({ raw: a, ev });
        }
        nc.sort((x, y) => (ymd(x.ev?.event_date_end) || ymd(x.raw.dend) || "9999").localeCompare(ymd(y.ev?.event_date_end) || ymd(y.raw.dend) || "9999"));
        setNoCard(nc);
        setErr("");
        setRows((live.data || []) as QRow[]);
        setAll(all);
        // 게시함은 오늘 것까지 모두 맨 뒤 «게시함»에(운영자 2026-12-05 «인스타 업로드 된 것은 뒤쪽으로 순서대로 배치»). 건너뜀은 «보류·배정 못 함»에
        const seen = new Set<string>();
        setPast(all.filter(r => (r.status === "posted" || r.status === "skipped") && !seen.has(r.id) && seen.add(r.id)));
    }, [today]);
    useEffect(() => { (async () => { await load(); })(); }, [load]);

    const act = useCallback(async (list: { id: string; patch: Partial<QRow> }[], done?: string) => {
        if (!list.length) return true;
        const stamp = { assigned_by: email || "운영자", updated_by: email || "운영자", updated_at: new Date().toISOString() };
        for (const { id, patch } of list) {
            const { data, error } = await supabase.from("insta_queue").update({ ...patch, ...stamp }).eq("id", id).select("id");
            if (error || !data?.length) { setMsg(`바꾸지 못했습니다: ${error?.message || "관리자 권한을 확인해 주세요"}`); await load(); return false; }
        }
        setMsg(done || "바꿨습니다");
        await load();
        return true;
    }, [email, load]);

    // 단계별 묶음(운영자 2026-12-06 «인스타 업로드 대기열 페이지를 다시 수정해. 어떻게 된 시스템인지 이해가 잘 되지 않아»):
    // ① 허락 받음·카드 아직 → ② 승인 기다림(queued) → ③ 승인함(approved, 그날 10시 1회차가 올림) → ④ 게시함. 보류·건너뜀은 따로.
    const groups = useMemo(() => {
        const r = rows || [];
        const byDate = (list: QRow[]) => [...list].sort((a, b) => (a.planned_date || "9999").localeCompare(b.planned_date || "9999") || (a.kind === b.kind ? 0 : a.kind === "feed" ? -1 : 1) || (a.slot ?? 1e9) - (b.slot ?? 1e9));
        return {
            wait: byDate(r.filter(x => x.status === "queued")),
            ok: byDate(r.filter(x => x.status === "approved")),
            stuck: [...r.filter(x => x.status === "hold"), ...past.filter(x => x.status === "skipped")],
            posted: postedGroups(past.filter(x => x.status === "posted")),
            postedN: past.filter(x => x.status === "posted").length,
        };
    }, [rows, past]);
    const consentOf = (r: QRow) => { const raw = r.event_id ? events[r.event_id]?.raw_post_id : null; return raw ? consents[raw] : undefined; };
    const [tab, setTab] = useState<"" | "nocard" | "wait" | "ok" | "posted" | "stuck">("");
    const cur = tab || (groups.wait.length ? "wait" : "ok");

    const regions = useMemo(() => [...new Set((rows || []).map(r => r.region).filter(Boolean))].sort() as string[], [rows]);
    // 보기만 거른다(하루 건수 n/8 은 거르기 전 숫자). 급한 순은 남은 날(시작·종료가 가까운 것)부터
    const view = (list: QRow[]) => {
        const out = list.filter(r => (!fConsent || r.consent_type === fConsent) && (!fRegion || r.region === fRegion));
        if (sort === "urgent") {
            const key = (r: QRow) => { const ev = r.event_id ? events[r.event_id] : undefined; return remain(ymd(r.event_start) || ymd(ev?.event_date_start), ymd(r.event_end) || ymd(ev?.event_date_end), today)?.key ?? 1e7; };
            return [...out].sort((a, b) => key(a) - key(b) || (a.slot ?? 1e9) - (b.slot ?? 1e9));
        }
        return out;
    };
    const head = "mb-2 mt-6 px-1 text-[15px] font-bold text-ink";
    const grid = "grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4";
    const box = "rounded-[14px] bg-card px-4 py-3 text-[13.5px] text-ink-soft";
    const card = (r: QRow) => <QueueCard key={`${r.id}-${r.updated_at}`} r={r} ev={r.event_id ? events[r.event_id] : undefined} rows={rows || []} all={all} today={today} act={act} canMove={sort === "slot"} consent={consentOf(r)} />;
    /** 날짜별 묶음 — 제목에 그날 전체 배정(승인 기다림+승인함+게시함) 피드·스토리 수 */
    const byDay = (list: QRow[]) => {
        const shown = view(list);
        if (sort === "urgent") return shown.length ? <div className={grid}>{shown.map(card)}</div> : <p className={box}>거른 조건에 맞는 카드가 없습니다.</p>;
        const ds = [...new Set(shown.map(x => x.planned_date || ""))];
        if (!ds.length) return <p className={box}>{list.length ? "거른 조건에 맞는 카드가 없습니다." : "없습니다."}</p>;
        return ds.map(d => {
            const feed = d ? dayRows(rows || [], d, "feed").length : 0, story = d ? dayRows(rows || [], d, "story").length : 0;
            return (
                <section key={d || "none"} aria-label={d ? dayLabel(d, today) : "날짜 없음"}>
                    <h3 className={head}>
                        {d ? `${dayLabel(d, today)} 오전 10시` : "날짜 없음"}
                        {d && <span className={`pica-num ml-2 text-[13px] font-semibold ${feed > FEED_CAP || story > STORY_CAP ? "text-[#9a4b12]" : "text-ink-soft"}`}>그날 잡힌 것 피드 {feed}/{FEED_CAP} · 스토리 {story}/{STORY_CAP}</span>}
                    </h3>
                    <div className={grid}>{shown.filter(x => (x.planned_date || "") === d).map(card)}</div>
                </section>
            );
        });
    };
    const STEPS = [
        { k: "nocard", n: noCard.length, t: "① 허락 받음 · 카드 아직", d: "허락은 받았는데 카드가 아직 없는 행사. PC 정기 회차가 카드를 만들어 ②로 넣습니다." },
        { k: "wait", n: groups.wait.length, t: "② 승인 기다림", d: "카드가 만들어지면 PC 가 올릴 날짜·순서를 자동으로 잡아 둡니다. 운영자가 «승인»해야 그날 올라갑니다. 승인하지 않으면 날짜가 와도 올라가지 않습니다." },
        { k: "ok", n: groups.ok.length, t: "③ 승인함 · 올라갈 것", d: "승인한 카드. 그날 오전 10시 1회차 «게시»가 순서대로 올립니다(피드 하루 8 · 스토리 5 · 같은 출처 피드 7일에 1건). 바꾸려면 «승인 취소»." },
        { k: "posted", n: groups.postedN, t: "④ 게시함", d: "인스타에 올라간 것. 최근 날부터, 같은 날은 올린 순서. «게시» 주소를 누르면 실제 게시물이 열립니다." },
        { k: "stuck", n: groups.stuck.length, t: "보류 · 건너뜀", d: "운영자가 보류했거나 게시 단계가 올리지 못한 카드(같은 출처 7일·허락 없음 등). 날짜를 정하고 승인하면 다시 올라갑니다." },
    ] as const;
    const step = STEPS.find(x => x.k === cur)!;

    return (
        <div className="pt-4">
            <h1 className="pica-display text-[25px] leading-tight text-ink">인스타 업로드 대기열</h1>
            <p className="mt-0.5 max-w-3xl text-[13px] leading-relaxed text-ink-soft">
                카드가 인스타에 올라가기까지 네 단계입니다. <b className="text-ink">운영자가 할 일은 ②에서 «승인»하는 것 하나</b>이고, 승인한 카드만 그날 오전 10시에 올라갑니다.
                날짜·순서·캡션을 바꾸거나 보류·반려한 카드는 PC 자동 배정이 다시 건드리지 않습니다. 카드 그림은 눌러서 다음 장을 봅니다.
            </p>
            {err && <p className="pica-err mt-3" role="alert">{err}</p>}
            {msg && <p className="mt-2 text-[13px] font-semibold text-accent" role="status">{msg}</p>}
            {!rows && <p className="py-10 text-center text-[15px] font-semibold text-ink-soft">불러오는 중…</p>}

            {rows && !err && (
                <nav className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-5" aria-label="단계">
                    {STEPS.map(x => (
                        <button key={x.k} type="button" aria-pressed={cur === x.k} onClick={() => setTab(x.k)}
                            className={`flex flex-col items-start rounded-[14px] px-3.5 py-2.5 text-left ${cur === x.k ? "bg-ink text-paper" : "bg-card text-ink shadow-[0_1px_4px_rgba(30,26,21,.08)]"}`}>
                            <span className="text-[13px] font-bold">{x.t}</span>
                            <span className={`pica-num text-[22px] font-bold leading-tight ${x.k === "wait" && x.n && cur !== x.k ? "text-[#9a4b12]" : ""}`}>{x.n}<span className="ml-0.5 text-[13px] font-semibold">건</span></span>
                        </button>
                    ))}
                </nav>
            )}
            {rows && !err && <p className="mt-3 max-w-3xl rounded-[12px] bg-paper px-3.5 py-2.5 text-[13.5px] leading-relaxed text-ink">{step.d}</p>}

            {rows && !err && (cur === "wait" || cur === "ok") && (
                <div className="mt-3 flex flex-wrap items-center gap-2 text-[13px]" aria-label="거르기·정렬">
                    <select value={fConsent} onChange={e => setFConsent(e.currentTarget.value as "" | ConsentType)} aria-label="동의 종류" className="h-9 rounded-full border border-line bg-card px-3 text-ink">
                        <option value="">동의 종류 전체</option>
                        {(Object.keys(CONSENT_LABEL) as ConsentType[]).map(k => <option key={k} value={k}>{CONSENT_LABEL[k]}</option>)}
                    </select>
                    <select value={fRegion} onChange={e => setFRegion(e.currentTarget.value)} aria-label="지역" className="h-9 rounded-full border border-line bg-card px-3 text-ink">
                        <option value="">지역 전체</option>
                        {regions.map(x => <option key={x} value={x}>{x}</option>)}
                    </select>
                    <div className="inline-flex overflow-hidden rounded-full bg-card shadow-[0_1px_4px_rgba(30,26,21,.1)]" role="group" aria-label="정렬">
                        {([["slot", "날짜별"], ["urgent", "급한 순"]] as const).map(([k, label]) => (
                            <button key={k} type="button" aria-pressed={sort === k} onClick={() => setSort(k)} className={`h-9 px-3.5 font-bold ${sort === k ? "bg-ink text-paper" : "text-ink"}`}>{label}</button>
                        ))}
                    </div>
                    {sort === "urgent" && <span className="text-ink-soft">급한 순으로 볼 때는 순서 올리기·내리기를 숨깁니다.</span>}
                </div>
            )}

            {rows && !err && cur === "nocard" && (
                noCard.length ? (
                    <ul className="mt-3 divide-y divide-line overflow-hidden rounded-[14px] bg-card text-[13.5px]">
                        {noCard.map(({ raw, ev }) => (
                            <li key={raw.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 px-4 py-2.5">
                                <span className="font-bold text-ink">{ev?.title || raw.title || "(제목 없음)"}</span>
                                <span className="text-ink-soft">{[raw.consent?.account, ev?.region, periodOf(ev, raw.dend)].filter(Boolean).join(" · ")}</span>
                                <span className="font-semibold text-ink">허락 {consentLine(raw.consent || undefined) || "—"}</span>
                                <span className="text-ink-soft">{ev ? (ev.status === "PUBLISHED" ? "공개됨 · 카드 만들 차례" : `행사 ${ev.status || ""}`) : `아직 공개 전${raw.reason ? ` — ${raw.reason}` : ""}`}</span>
                                {raw.source_url && <a href={raw.source_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 text-accent">원 게시물 <ExternalLink size={12} aria-hidden /></a>}
                            </li>
                        ))}
                    </ul>
                ) : <p className={`mt-3 ${box}`}>없습니다 — 허락받은 행사는 모두 카드가 있습니다.</p>
            )}
            {rows && !err && cur === "wait" && byDay(groups.wait)}
            {rows && !err && cur === "ok" && byDay(groups.ok)}
            {rows && !err && cur === "stuck" && (groups.stuck.length ? <div className={`mt-3 ${grid}`}>{view(groups.stuck).map(card)}</div> : <p className={`mt-3 ${box}`}>없습니다.</p>)}
            {rows && !err && cur === "posted" && (
                groups.posted.length ? groups.posted.map(g => (
                    <section key={g.day} aria-label={dayLabel(g.day, today)}>
                        <h3 className={head}>
                            {dayLabel(g.day, today)}
                            <span className="pica-num ml-2 text-[13px] font-semibold text-ink-soft">피드 {g.rows.filter(x => x.kind === "feed").length} · 스토리 {g.rows.filter(x => x.kind === "story").length}</span>
                        </h3>
                        <div className={grid}>{g.rows.map(r => <QueueCard key={`${r.id}-${r.updated_at}`} r={r} ev={r.event_id ? events[r.event_id] : undefined} rows={rows} all={all} today={today} act={act} consent={consentOf(r)} />)}</div>
                    </section>
                )) : <p className={`mt-3 ${box}`}>아직 없습니다.</p>
            )}
        </div>
    );
}
