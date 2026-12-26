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
// 12/24 운영자 «앱에서 순서나 내용을 수정할 수 있도록 해»: 초안 «수정»(이어지는 글·투표 더하고 빼기)과 초안·예약 글의 «위로·아래로».
//   순서 바꾸기 = 이웃한 두 글의 날짜·시각을 한 요청으로 맞바꿈. 초안은 PC 가 Claude 없이 적으므로 기다리는 동안에도 저장한 모습으로 보이고 이어서 고친다.
//   초안 «예약 등록하기»(12/24 운영자 «단추도 더해»): 다시 물은 뒤 payload {target:"reserve", draft}. PC 가 Threads 에 예약을 만들고 그 글을 «올라갈 것»으로 옮긴다. 그동안 그 초안은 잠근다
// 12/26 운영자 «날짜와 시간을 지정할 수 있도록 수정해 / 추가도 할 수 있고»: 줄마다 날짜·시각 칸(WhenFields)과 «글 추가».
//   PC 가 시작하기 전이면 요청한 뒤에도 시각을 다시 정한다: 예약 글은 그 요청의 after 만 고치고, 예약 등록을 기다리는 초안은 그 요청을 취소하고 새 시각으로 다시 맡긴다.
//   새 글 = {target:"drafts", add}. «저장하고 예약 등록»은 add 와 reserve 두 줄을 한 번에 넣는다
//   예약 글은 Claude 가 Threads 에서 고치므로 끝날 때까지 두 글을 잠근다. 규칙·모양은 lib/snsPlan.ts(checkChanges·draftView)
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActionIcon, Button } from "@mantine/core";
import { ChevronDown, ChevronUp, Plus } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { clearAdminReadCache } from "@/lib/adminReadCache";
import { dayTime, md, mdw, weekday } from "@/lib/adminTime";
import { useAdmin } from "@/components/admin/AdminShell";
import { Chips, Empty, ErrorNote, Fold, Inset, LinkPill, List, Loading, MoreButton, PageHead, Pill, SectionHead, StageTabs, StatBand, Table, useNotice } from "@/components/admin/ui";
import {
    addOf, addTitle, changesOf, charCount, checkAdd, checkChanges, checkReserve, dayDiff, dependents, draftKey, draftTitle, draftView, editTitle, foldBody, freeDay, isLocked, isReserving, kstNow, lostEdits, movingSlots, pickDraft, pickEdit,
    postedItems, readThreads, requestFor, reserveOf, reserveTitle, reservingSlots, retimable, sortHistory, sourceCounts, swapChanges, swapTitle, toPost, uploadState, usedTags, whenLabel, withGaps,
    POLL_LIMIT, POLL_MAX, RESERVE_SCREEN_AHEAD, SCREEN_AHEAD, THREADS_LIMIT,
    type Change, type DraftFields, type DraftRow, type EditFields, type EditRequest, type HistoryFilter, type HistorySort, type NextItem, type ThreadHistory, type ThreadPost, type ThreadResult,
} from "@/lib/snsPlan";
import { basisLabel, useSnapshot } from "../snapshot";

const REQ_COLS = "id,status,requested_at,started_at,done_at,result,payload";

/** 쓰레드 수정 요청 줄들. 반영을 기다리는 줄이 있거나 읽지 못했으면 1분마다 다시 읽는다(PC 가 바꾼 것을 보려고 관리자 읽기 기억을 비우고) */
function useEditRequests() {
    const [reqs, setReqs] = useState<EditRequest[]>([]);
    const [err, setErr] = useState("");
    const [loaded, setLoaded] = useState(false);
    const [tick, setTick] = useState(0);
    const reload = useCallback(() => setTick(t => t + 1), []);
    useEffect(() => {
        let cancelled = false;
        void supabase.from("insta_now_requests").select(REQ_COLS)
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
        if (!waiting && !err) return;
        const t = setInterval(() => { clearAdminReadCache(); reload(); }, 60_000);
        return () => clearInterval(t);
    }, [waiting, err, reload]);
    // 방금 넣은 줄은 바로 목록에 더한다 — 다시 읽기를 기다리는 사이 옛 내용을 바탕으로 또 저장하지 않게(읽던 것은 reload 가 버린다)
    const add = useCallback((r: EditRequest) => { setReqs(l => [r, ...l.filter(x => x.id !== r.id)]); reload(); }, [reload]);
    return { reqs, err, loaded, reload, add };
}

const isDay = (s?: string | null) => /^\d{4}-\d{2}-\d{2}$/.test(s || "");

function Count({ text, limit = THREADS_LIMIT }: { text: string; limit?: number }) {
    const n = charCount(text.trim());
    return <span className={`pica-num text-[11.5px] ${n > limit ? "font-bold text-bad" : "text-ink-soft"}`}>{n}/{limit}</span>;
}

const FIELD = "w-full min-w-0 rounded-lg border border-line bg-paper px-2.5 py-1.5 text-[14px] text-ink";
const LABEL = "text-[12px] font-semibold text-ink-soft";
const SMALL = "min-h-9 px-1 text-[12.5px] font-bold text-accent disabled:opacity-50";

/** 투표 항목 칸(초안만). 비우면 투표 없음 */
function PollFields({ name, items, onChange }: { name: string; items: string[]; onChange: (v: string[]) => void }) {
    if (!items.length) return <div><button type="button" className={SMALL} onClick={() => onChange(["", ""])}>{name} 더하기</button></div>;
    return (
        <fieldset className="grid min-w-0 gap-1.5"><legend className={`mb-1 ${LABEL}`}>{name} (항목 2~{POLL_MAX}개)</legend>
            {items.map((o, i) => (
                <div key={i} className="flex items-center gap-2">
                    <input type="text" aria-label={`${name} 항목 ${i + 1}`} className={FIELD} value={o} onChange={e => onChange(items.map((x, j) => (j === i ? e.target.value : x)))} />
                    <Count text={o} limit={POLL_LIMIT} />
                    {items.length > 2 && <button type="button" className={`${SMALL} shrink-0`} aria-label={`${name} 항목 ${i + 1} 빼기`} onClick={() => onChange(items.filter((_, j) => j !== i))}>빼기</button>}
                </div>
            ))}
            <div className="flex gap-3">
                {items.length < POLL_MAX && <button type="button" className={SMALL} onClick={() => onChange([...items, ""])}>항목 더하기</button>}
                <button type="button" className={SMALL} onClick={() => onChange([])}>{name} 없애기</button>
            </div>
        </fieldset>
    );
}

type Form = EditFields | DraftFields;

/** 줄 안의 편집 칸. 적던 글은 화면(page)이 들고 있어 탭을 옮기거나 자료를 다시 읽어도 남는다. 예약 글은 이어지는 글의 수와 투표를 바꿀 수 없다 */
function EditForm({ f, onChange, draft, why, busy, tags, book, onSave, onCancel }: {
    f: Form; onChange: (f: Form) => void; draft: boolean; /** 저장할 수 없는 까닭 */ why: string; busy: boolean; /** 쓴 적 있는 태그 */ tags: string[];
    /** 새 글에만: 저장하고 바로 예약 등록 */ book?: Act; onSave: () => void; onCancel: () => void;
}) {
    const poll = "poll" in f ? f : null;
    // 적어 둔 칸을 빼면 되돌릴 수 있게 빼기 전 것을 둔다. 그 뒤에 글·투표 칸을 또 고치면 버린다
    const [undo, setUndo] = useState<Partial<DraftFields> | null>(null);
    const set = (x: Partial<DraftFields>) => {
        const keys = (["more", "poll", "more_poll"] as const).filter(k => x[k]);
        if (keys.length) {
            const was = { more: f.more, ...(poll ? { poll: poll.poll, more_poll: poll.more_poll } : {}) };
            const words = (l?: string[]) => (l || []).filter(s => s.trim()).length;
            setUndo(keys.some(k => (x[k] as string[]).length < (was[k] || []).length && words(x[k]) < words(was[k])) ? was : null);
        }
        onChange({ ...f, ...x } as Form);
    };
    const setMore = (more: string[]) => set({ more });
    // 이어지는 글의 투표는 첫 이어지는 글에 달린다. 그 글을 빼면 투표도 뺀다(다음 글로 옮겨 붙지 않게)
    const dropMore = (i: number) => set(i === 0 ? { more: f.more.slice(1), more_poll: [] } : { more: f.more.filter((_, j) => j !== i) });
    return (
        <fieldset disabled={busy} className="grid min-w-0 gap-2.5">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                <label className={`grid min-w-0 gap-1 ${LABEL}`}>날짜
                    <input type="date" className={FIELD} value={f.date || ""} onChange={e => set({ date: e.target.value })} /></label>
                <label className={`grid min-w-0 gap-1 ${LABEL}`}>시각(한국)
                    <input type="time" className={FIELD} value={f.time} onChange={e => set({ time: e.target.value.slice(0, 5) })} /></label>
                <label className={`col-span-2 grid min-w-0 gap-1 sm:col-span-1 ${LABEL}`}>태그
                    <input type="text" list="threads-tags" className={FIELD} value={f.tag} onChange={e => set({ tag: e.target.value })} /></label>
                <datalist id="threads-tags">{tags.map(t => <option key={t} value={t} />)}</datalist>
            </div>
            <label className={`grid gap-1 ${LABEL}`}>
                <span className="flex justify-between">본문 <Count text={f.body} /></span>
                <textarea rows={6} className={`${FIELD} leading-[1.55]`} value={f.body} onChange={e => set({ body: e.target.value })} />
            </label>
            {poll && <PollFields name="투표" items={poll.poll} onChange={v => set({ poll: v })} />}
            {f.more.map((m, i) => (
                <div key={i} className="grid min-w-0 gap-1.5 border-l-2 border-line pl-3">
                    <label className={`grid gap-1 ${LABEL}`}>
                        <span className="flex justify-between">이어지는 글 {i + 1} <Count text={m} /></span>
                        <textarea rows={4} className={`${FIELD} leading-[1.55]`} value={m} onChange={e => setMore(f.more.map((x, j) => (j === i ? e.target.value : x)))} />
                    </label>
                    {poll && i === 0 && <PollFields name="이어지는 글의 투표" items={poll.more_poll} onChange={v => set({ more_poll: v })} />}
                    {draft && <div><button type="button" className={SMALL} onClick={() => dropMore(i)}>이어지는 글 {i + 1} 빼기</button></div>}
                </div>
            ))}
            {draft && <div><button type="button" className={SMALL} onClick={() => setMore([...f.more, ""])}>이어지는 글 더하기</button></div>}
            {undo && <p role="status" className="text-[12.5px] text-ink-soft">적은 칸을 뺐습니다. <button type="button" className={SMALL} onClick={() => { setUndo(null); onChange({ ...f, ...undo } as Form); }}>되돌리기</button></p>}
            <div className="flex flex-wrap items-center gap-2">
                {book && <Button size="sm" radius="xl" disabled={busy || !!book.why} title={book.why} onClick={book.run}>{busy ? "저장하는 중…" : "저장하고 예약 등록"}</Button>}
                <Button variant={book ? "light" : "filled"} size="sm" radius="xl" disabled={busy || !!why} onClick={onSave}>{busy ? "저장하는 중…" : book ? "초안으로 저장" : draft ? "저장" : "저장하고 Threads에 반영"}</Button>
                <Button variant="default" size="sm" radius="xl" disabled={busy} onClick={onCancel}>닫기</Button>
                {(why || book?.why) && <span className="text-[12.5px] font-semibold text-warn" role="status">{why || `바로 예약할 수 없음: ${book?.why}`}</span>}
            </div>
            <p className="text-[11.5px] text-ink-soft">{book ? "«저장하고 예약 등록»은 10분 안에 PC가 Threads에 예약을 시작합니다. «초안으로 저장»은 올라가지 않습니다. 태그는 Threads에 있는 글자와 똑같아야 예약됩니다." : draft ? "Threads에는 아직 없는 글입니다. 저장하면 10분 안에 PC가 초안에 적습니다."
                : "저장하면 10분 안에 PC가 Threads 예약 글을 고칩니다. 이어지는 글의 개수는 Threads에서 바꿉니다."}</p>
        </fieldset>
    );
}

/** 반영하지 못한 요청에 적었던 글. 화면에서 다시 볼 곳이 여기뿐이다 */
function Wrote({ r }: { r: EditRequest }) {
    const list = changesOf(r), add = addOf(r);
    if (!add && list.length !== 1) return null;   // 순서 바꾸기는 새로 적은 글이 없다
    const a = add || pickDraft(list[0].after);
    return (
        <details className="w-full"><summary className="cursor-pointer text-[12.5px] font-bold text-accent">적었던 글 보기</summary>
            <p className="mt-1.5 text-[12.5px] text-ink-soft">{editTitle(a).slice(8)} · #{a.tag}</p>
            <Body text={a.body} /><Poll items={a.poll} />
            {a.more.map((m, i) => <div key={i} className="mt-2"><p className="text-[12px] font-semibold text-ink-soft">이어지는 글 {i + 1}</p><Body text={m} />{i === 0 && <Poll items={a.more_poll} />}</div>)}
        </details>
    );
}

/** 수정 요청 상태 줄. again: 적었던 글로 다시 고치기(잠긴 때는 없음). keep: 취소할 수 없는 까닭(뒤에 이어서 고친 것이 있을 때) */
function RequestLine({ r, draft, keep = "", again, onChanged }: { r: EditRequest; draft: boolean; keep?: string; again?: () => void; onChanged: () => void }) {
    const [busy, setBusy] = useState(false);
    const [msg, setMsg] = useState("");
    const swap = (r.payload?.changes?.length || 0) > 1, reserve = !!reserveOf(r), add = !!addOf(r);
    const one = changesOf(r).length === 1 ? changesOf(r)[0] : null;
    const moved = one && (one.before.date !== one.after.date || one.before.time !== one.after.time) ? `${whenLabel(one.before)} → ${whenLabel(one.after)}` : "";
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
        <Inset className={box}><Pill tone="ok">{reserve ? "예약" : add ? "새 글 추가" : swap ? "순서 바꾸기" : draft ? "저장" : "반영"} 요청함 · 10분 안에 PC가 {draft && !reserve ? "초안에 적음" : "시작"}</Pill>
            {moved && <span className="pica-num font-semibold text-ink">{moved}</span>}
            {swap && !draft && <span>두 글의 시각을 Threads에서 고치느라 10분 넘게 걸릴 수 있습니다.</span>}
            {keep ? <span className="text-ink-soft">{keep}</span> : <Button variant="default" size="xs" radius="xl" disabled={busy} onClick={cancel}>요청 취소</Button>}
            {msg && <span className="font-semibold text-bad">{msg}</span>}
        </Inset>);
    if (r.status === "running") return <Inset className={box}><Pill tone="ok">{reserve ? "Threads에 예약 중" : draft ? "초안에 적는 중" : "Threads에 반영 중"}</Pill>{moved && <span className="pica-num font-semibold text-ink">{moved}</span>}</Inset>;
    if (r.status === "done") return <Inset className={box}><Pill tone="ok">{reserve ? "예약됨" : draft ? "저장됨" : "반영됨"}{r.done_at ? ` · ${dayTime(r.done_at)}` : ""}</Pill>{r.result}</Inset>;
    if (r.status === "failed") return <Inset className={box}><Pill tone="bad">{reserve ? "예약하지 못함" : draft ? "저장하지 못함" : "반영하지 못함"}</Pill><span className="min-w-0">{r.result || "이유가 적히지 않음"}{swap && again ? " — 순서를 다시 바꿀 수 있습니다" : ""}{reserve && /멈춘 것으로/.test(r.result || "") ? ". 다시 누르기 전에 위 «예약 관리»에서 이 글이 이미 예약됐는지 봐 주세요" : ""}</span>
        {!swap && again && <Button variant="default" size="xs" radius="xl" onClick={again}>적었던 글로 다시 고치기</Button>}<Wrote r={r} /></Inset>;
    return r.status === "cancelled" ? <Inset className={box}><Pill>요청 취소함</Pill></Inset> : null;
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

/** 줄에서 할 수 있는 일. why 가 있으면 잠긴 까닭 */
type Act = { why: string; run: () => void };
type When = { date: string; time: string };
/** 줄에서 바로 정하는 날짜·시각. at: 지금 값(요청한 것이 있으면 그 값). lock: 바꿀 수 없는 까닭. check: 그 시각으로 바꿀 수 없는 까닭 */
type WhenAct = { at: When; lock: string; note?: string; min: string; check: (w: When) => string; save: (w: When) => Promise<boolean> };
type RowActions = { when: WhenAct; edit: Act; up: Act; down: Act; /** 초안만. note: 예약할 수 없는 까닭(줄에 적는다) */ reserve?: Act & { note: string }; form: React.ReactNode | null; keep?: string; again?: () => void };

function MoveButton({ act, label, dir, children }: { act: Act; label: string; dir: "up" | "down"; children: React.ReactNode }) {
    return <ActionIcon data-act={dir} variant="default" size={38} radius="xl" aria-label={label} title={act.why || label} disabled={!!act.why} onClick={act.run}>{children}</ActionIcon>;
}

/** 날짜·시각 칸. 바꾸면 저장 단추가 나온다(날짜와 시각을 다 고른 뒤 한 번만 보내려고 바로 저장하지 않는다) */
function WhenFields({ w, name }: { w: WhenAct; name: string }) {
    const [v, setV] = useState<When | null>(null);
    const cur = v ?? w.at, dirty = cur.date !== w.at.date || cur.time !== w.at.time;
    const why = dirty ? w.lock || w.check(cur) : "";
    return (
        <div className="order-1 grid w-full gap-1.5 md:order-none" role="group" aria-label={`${name} 날짜·시각`}>
            <div className="flex flex-wrap gap-1.5">
                <input type="date" aria-label={`${name} 날짜`} className="pica-date disabled:opacity-60" min={w.min} disabled={!!w.lock} title={w.lock} value={cur.date} onChange={e => setV({ ...cur, date: e.target.value })} />
                <input type="time" aria-label={`${name} 시각`} className="pica-date !w-[116px] disabled:opacity-60" disabled={!!w.lock} title={w.lock} value={cur.time} onChange={e => setV({ ...cur, time: e.target.value.slice(0, 5) })} />
            </div>
            {dirty && <div className="flex flex-wrap items-center gap-1.5">
                <Button data-act="when" size="sm" radius="xl" disabled={!!why} onClick={() => void w.save(cur).then(ok => { if (ok) setV(null); })}>이 시각으로 바꾸기</Button>
                <Button variant="subtle" color="gray" size="sm" radius="xl" px={8} onClick={() => setV(null)}>되돌리기</Button>
                {why && <span className="w-full font-semibold text-warn" role="status">{why}</span>}
            </div>}
            {w.note && <span>{w.note}</span>}
        </div>
    );
}

/** «올라갈 것»·«초안»의 한 줄: 왼쪽 날짜, 가운데 본문, 오른쪽 수정·위아래·답을 쓸 곳·태그·글자 수 */
function PostRow({ p, id, draft = false, now, act, req, onChanged }: {
    p: ThreadPost; /** 초점을 되돌릴 때 찾는 열쇠 */ id: string; draft?: boolean; now: string; /** 고칠 수 있는 글만 */ act?: RowActions;
    /** 고칠 수 없는 글(시각이 지난 글)에도 반영하지 못한 요청은 보인다 */ req: EditRequest | null; onChanged: () => void;
}) {
    const unconfirmed = !draft && uploadState(p, now)?.kind === "unconfirmed";
    const k = isDay(p.date) ? dayDiff(p.date as string, now.slice(0, 10)) : 99;
    const name = `${isDay(p.date) ? md(p.date) : "날짜 미정"} 글`;
    return (
        <article data-row={id} tabIndex={-1} className="grid gap-2.5 px-4 py-4 outline-none md:grid-cols-[84px_minmax(0,1fr)_276px] md:gap-5 md:px-5 md:py-[18px]">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 md:block">
                <b className="pica-num block text-[18px] leading-tight text-ink md:text-[22px]">{isDay(p.date) ? md(p.date) : "날짜 미정"}</b>
                {isDay(p.date) && <span className="block text-[13px] text-ink-soft">{weekday(p.date)}요일{p.time ? ` ${p.time.slice(0, 5)}` : ""}</span>}
                {!draft && !unconfirmed && (k === 0 || k === 1) && <span className="md:mt-1.5 md:block"><Pill tone="ok">{k ? "내일" : "오늘"}</Pill></span>}
                {unconfirmed && <span className="md:mt-1.5 md:block"><Pill tone="warn" title="예약 시각이 지났는데 올라간 기록이 없습니다">
                    <span><span className="md:hidden">예약 </span>시각 지남<span className="md:hidden"> · </span><span className="md:block md:text-[11px] md:font-semibold">업로드 확인 전</span></span></Pill></span>}
            </div>
            {act?.form ? <div className="min-w-0 md:col-span-2">{act.form}</div> : <>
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
                    {req && <RequestLine key={req.id} r={req} draft={draft} keep={act?.keep} again={act?.again} onChanged={onChanged} />}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-ink-soft md:flex-col md:flex-nowrap md:items-start md:justify-start">
                    {act && <WhenFields w={act.when} name={name} />}
                    {act && <div className="order-2 flex flex-wrap items-center gap-1.5 md:order-none">
                        <Button data-act="edit" variant="light" size="sm" radius="xl" disabled={!!act.edit.why} onClick={act.edit.run} title={act.edit.why || "이 글을 고칩니다"}>수정</Button>
                        {act.reserve && <Button data-act="reserve" variant="default" size="sm" radius="xl" disabled={!!act.reserve.why} onClick={act.reserve.run} title={act.reserve.why || "이 글을 Threads에 예약합니다"}>예약 등록하기</Button>}
                        <span className="flex gap-1.5">
                        <MoveButton act={act.up} dir="up" label={`${name} 위로`}><ChevronUp size={18} aria-hidden /></MoveButton>
                        <MoveButton act={act.down} dir="down" label={`${name} 아래로`}><ChevronDown size={18} aria-hidden /></MoveButton></span>
                        {act.reserve?.note && <span className="w-full">예약할 수 없음: {act.reserve.note}</span>}
                    </div>}
                    {draft && !(req && reserveOf(req) && (req.status === "running" || req.status === "done")) && <Pill>초안 · 예약 안 함</Pill>}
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
function GapRow({ date, hasDraft, onDraft, add }: { date: string; hasDraft: boolean; onDraft: () => void; add: Act }) {
    return (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-dashed bg-paper/50 px-4 py-3 text-[13.5px] text-ink-soft md:gap-5 md:px-5">
            <span className="pica-num font-bold md:w-[84px]">{md(date)} {weekday(date)}</span>예약된 글 없음
            {hasDraft && <button type="button" className="font-bold text-accent" onClick={onDraft}>초안 보기</button>}
            <button type="button" className={SMALL} disabled={!!add.why} title={add.why} aria-label={`${md(date)}에 글 추가`} onClick={add.run}>글 추가</button>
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

/** 순서를 바꾸거나 칸을 열고 닫은 뒤, 다시 그려진 그 줄(row)에서 초점을 둘 곳(to: 앞에서부터 있고 잠기지 않은 것). 없으면 줄 자체 */
function useFocusAfter(): (row: string, to: string[]) => void {
    const want = useRef<{ row: string; to: string[] } | null>(null);
    useEffect(() => {
        const w = want.current;
        const row = w && document.querySelector<HTMLElement>(`[data-row="${CSS.escape(w.row)}"]`);
        if (!w || !row) return;
        want.current = null;
        const at = w.to.map(s => row.querySelector<HTMLElement>(s)).find(e => e && !e.matches(":disabled"));
        (at ?? row).focus({ preventScroll: !!at && at.tagName !== "TEXTAREA" });
    });
    return useCallback((row, to) => { want.current = { row, to }; }, []);
}

/** 누른 때를 재는 데만 쓴다(그릴 때는 부르지 않음) */
const clock = () => performance.now();

const RESERVING = "Threads에 예약 등록 중이라 잠겼습니다";
type Tab = "draft" | "next" | "posted";
const PAGE = 20;
/** 고치고 있는 글 하나. 여는 동안 그 탭의 목록은 연 때 그대로 둔다(뒤에서 자료를 다시 읽어도 적던 칸이 옮겨 가거나 사라지지 않게) */
type Editing = { key: string; before: Form; f: Form; /** 새로 쓰는 글. before 는 쓰지 않는다 */ isNew?: boolean } & ({ tab: "draft"; rows: DraftRow[] } | { tab: "next"; items: NextItem[] });
const NEW = "새 글";
const postKey = (p: ThreadPost) => `${p.date} ${p.time} ${p.body || ""}`;

export default function AdminSnsThreadsPage() {
    const snap = useSnapshot("sns_threads");
    const plan = useMemo(() => readThreads(snap.data), [snap.data]);
    const [now] = useState(() => kstNow());
    const next = useMemo(() => toPost(plan.posts, now), [plan.posts, now]);
    const { reqs, err: reqErr, loaded: reqLoaded, reload: reloadReqs, add: addReq } = useEditRequests();
    const drafts = useMemo(() => draftView(plan.drafts, reqs, plan.posts, snap.updatedAt), [plan, reqs, snap.updatedAt]);
    const nextItems = useMemo(() => withGaps(next, drafts.rows.map(r => r.p), now.slice(0, 10)), [next, drafts, now]);
    const posted = useMemo(() => postedItems(plan), [plan]);
    const counts = useMemo(() => sourceCounts(posted), [posted]);
    const tags = useMemo(() => usedTags(plan), [plan]);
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
    // PC 가 반영을 마치거나 거절하면(화면을 연 뒤 새로 done·failed) 지금 글을 받으려고 읽기 기억을 비우고 자료를 다시 읽는다. 옛 글을 바탕으로 다시 저장하면 또 거절된다
    const doneKey = reqs.filter(r => r.status === "done" || r.status === "failed").map(r => r.id).join(",");
    const { reload: reloadSnap } = snap;
    const seenDone = useRef<string | null>(null);
    useEffect(() => {
        if (!reqLoaded) return;
        if (seenDone.current !== null && seenDone.current !== doneKey) { clearAdminReadCache(); reloadSnap(); }
        seenDone.current = doneKey;
    }, [reqLoaded, doneKey, reloadSnap]);

    // ── 고치기·순서 바꾸기 ──
    const { email } = useAdmin();
    const notice = useNotice();
    const [editing, setEditing] = useState<Editing | null>(null);
    const [busy, setBusy] = useState(false);
    const sending = useRef(false);   // 두 번 빨리 눌러도 한 번만 보낸다(순서를 두 번 바꾸면 제자리로 돌아간다)
    const lastSwap = useRef({ pair: "", at: 0 });
    const focusAfter = useFocusAfter();
    const draftRows = drafts.rows.map(r => r.p);
    const check = (draft: boolean, changes: Change[]): string => {
        if (!draft && changes.some(c => isLocked(reqs, c.before as ThreadPost))) return "반영을 기다리는 요청이 있어 잠겼습니다";
        if (draft && changes.some(c => isReserving(reqs, c.before, snap.updatedAt))) return RESERVING;
        const c = checkChanges(draft ? draftRows : plan.posts, changes, { ahead: SCREEN_AHEAD, draft, others: draft ? plan.posts : reservingSlots(reqs, plan.posts) });
        return c.ok ? "" : c.why;
    };
    /** 예약 등록할 수 없는 까닭 */
    const checkBook = (d: DraftFields): string => {
        if (isReserving(reqs, d, snap.updatedAt)) return RESERVING;
        const c = checkReserve(draftRows, d, { taken: [...plan.posts, ...movingSlots(reqs), ...reservingSlots(reqs, plan.posts)], ahead: RESERVE_SCREEN_AHEAD });
        return c.ok ? "" : c.why;
    };
    type Ask = { title: string; payload: object };
    const send = (draft: boolean, title: string, changes: Change[], done: string) =>
        post(() => check(draft, changes), [{ title, payload: draft ? { target: "drafts", changes } : changes.length > 1 ? { changes } : changes[0] }], done);
    /** asks 는 한 번에 들어간다(모두 들어가거나 하나도 안 들어감). instead: PC 가 시작하기 전인 그 요청을 먼저 취소하고 대신 넣는다 */
    const post = async (verify: () => string, asks: Ask[], done: string, instead?: EditRequest): Promise<boolean> => {
        if (sending.current) return false;
        const why = verify();   // 누르는 순간의 시각과 목록으로 다시 본다
        if (why) { notice.bad(why); return false; }
        sending.current = true; setBusy(true);
        const fail = (m: string) => { sending.current = false; setBusy(false); clearAdminReadCache(); reloadReqs(); notice.bad(m); return false; };
        if (instead) {
            const { data, error } = await supabase.from("insta_now_requests").update({ status: "cancelled" }).eq("id", instead.id).eq("status", "pending").select("id");
            if (error || !data?.length) return fail(error ? `바꾸지 못했습니다: ${error.message}` : "PC가 이미 시작해 시각을 바꾸지 못했습니다");
        }
        const { data, error } = await supabase.from("insta_now_requests")
            .insert(asks.map(a => ({ kind: "threads_edit", requested_by: email || "운영자", ...a }))).select(REQ_COLS);
        // 답만 끊기고 줄은 들어갔을 수 있다. 기억해 둔 옛 목록이 아니라 지금 것을 읽는다
        if (error || !data?.length) return fail(`요청하지 못했습니다${instead ? "(앞서 맡긴 예약은 취소됐습니다. 다시 눌러 주세요)" : ""}: ${error?.message || "답이 없음"}`);
        sending.current = false; setBusy(false);
        for (const r of data as EditRequest[]) addReq(r);
        notice.ok(done);
        return true;
    };
    /** PC 를 기다리는 예약 글 고치기 요청의 바꿀 시각만 다시 정한다 */
    const retime = async (r: EditRequest, verify: () => string, payload: object): Promise<boolean> => {
        if (sending.current) return false;
        const why = verify();
        if (why) { notice.bad(why); return false; }
        sending.current = true; setBusy(true);
        const { data, error } = await supabase.from("insta_now_requests").update({ payload }).eq("id", r.id).eq("status", "pending").select(REQ_COLS);
        sending.current = false; setBusy(false);
        clearAdminReadCache(); reloadReqs();
        if (error || !data?.length) { notice.bad(error ? `바꾸지 못했습니다: ${error.message}` : "PC가 이미 시작해 시각을 바꾸지 못했습니다"); return false; }
        addReq(data[0] as EditRequest);
        notice.ok("요청한 시각을 바꿨습니다");
        return true;
    };
    const swap = async (draft: boolean, title: string, changes: Change[], told: string, key: string, up: boolean) => {
        // 같은 자리를 이어 누르면 그 자리에 온 다른 글의 단추가 눌려 방금 바꾼 순서가 되돌아간다
        const pair = changes.map(c => draftKey(pickDraft(c.before))).sort().join();
        if (lastSwap.current.pair === pair && clock() - lastSwap.current.at < 1200) return;
        if (!await send(draft, title, changes, told)) return;
        lastSwap.current = { pair, at: clock() };
        focusAfter(key, up ? ["[data-act=up]", "[data-act=down]"] : ["[data-act=down]", "[data-act=up]"]);
    };
    const askBook = (d: DraftFields) => {
        const more = [d.poll.length || d.more_poll.length ? "투표" : "", d.more.length ? `이어지는 글 ${d.more.length}개` : ""].filter(Boolean).join("와 ");
        return !sending.current && window.confirm(`이 글이 ${whenLabel(d)}에 올라가도록 Threads에 예약할까요?\n\n«${d.body.split("\n")[0]}»${more ? `\n${more}까지 함께 예약합니다.` : ""}`);
    };
    const reserveAsk = (d: DraftFields): Ask => ({ title: reserveTitle(d), payload: { target: "reserve", draft: d } });
    const book = async (d: DraftFields, key: string) => {
        if (askBook(d) && await post(() => checkBook(d), [reserveAsk(d)], "예약을 요청했습니다. 10분 안에 PC가 시작합니다")) focusAfter(key, []);
    };
    /** 초안과 예약 글(바뀔 시각까지)이 차지한 날짜·시각. but: 이 요청이 잡아 둔 자리는 빼고 */
    const taken = (rows: ThreadPost[], but?: EditRequest) => { const l = reqs.filter(r => r !== but); return [...rows, ...plan.posts, ...movingSlots(l), ...reservingSlots(l, plan.posts)]; };
    // ── 새 글 ──
    const checkNew = (f: Form, ahead: number) => { if (!f.body.trim()) return "본문을 적어 주세요"; const c = checkAdd(pickDraft(f), taken(draftRows), { ahead }); return c.ok ? "" : c.why; };
    const saveNew = async (f: Form, reserve: boolean) => {
        const d = pickDraft(f), add = { title: addTitle(d), payload: { target: "drafts", add: d } };
        if (reserve && (checkNew(f, RESERVE_SCREEN_AHEAD) || !askBook(d))) return;
        if (await post(() => checkNew(f, reserve ? RESERVE_SCREEN_AHEAD : SCREEN_AHEAD), reserve ? [add, reserveAsk(d)] : [add],
            reserve ? "새 글의 예약을 요청했습니다. 10분 안에 PC가 시작하고, 끝나면 «올라갈 것»으로 옮겨집니다" : "초안에 더했습니다. «예약 등록하기»를 누르기 전에는 올라가지 않습니다")) {
            focusAfter(draftKey(d), ["[data-act=edit]"]); setEditing(null); setTab("draft");
        }
    };
    const openNew = (date?: string, from?: DraftFields) => {
        const f: DraftFields = from ?? { date: date ?? freeDay([...draftRows, ...plan.posts], now.slice(0, 10)), time: "19:00", tag: tags[0] || "", body: "", more: [], poll: [], more_poll: [] };
        openForm({ tab: "draft", key: NEW, rows: drafts.rows, before: f, f, isNew: true });
    };
    const saveForm = async () => {
        if (!editing) return;
        const draft = editing.tab === "draft", pick = draft ? pickDraft : pickEdit;
        const after = pick(editing.f), title = draft ? draftTitle(editing.before) : editTitle(editing.before);
        if (await send(draft, title, [{ before: editing.before, after }], draft ? "저장했습니다. 10분 안에 PC가 초안에 적습니다" : "반영을 요청했습니다. 10분 안에 PC가 시작합니다")) {
            focusAfter(draft ? draftKey(after) : editing.key, ["[data-act=edit]"]);
            setEditing(null);
        }
    };
    const closeForm = () => { if (editing && !editing.isNew) focusAfter(editing.key, ["[data-act=edit]"]); setEditing(null); };
    const openForm = (e: Editing) => { focusAfter(e.key, ["textarea"]); setEditing(e); };
    const wait = !reqLoaded ? "요청 기록을 읽은 뒤에 고치거나 예약할 수 있습니다" : busy ? "저장하는 중입니다" : editing ? "고치고 있는 글을 먼저 저장하거나 닫아 주세요" : "";
    /** 줄의 날짜·시각 칸. PC 가 시작하기 전이면 맡긴 뒤에도 바꾼다 */
    const whenOf = (draft: boolean, p: ThreadPost, req: EditRequest | null): WhenAct => {
        const min = now.slice(0, 10), before = draft ? pickDraft(p) : pickEdit(p), at = { date: before.date || "", time: before.time };
        const booked = draft && req && reserveOf(req) && req.status === "pending" ? req : null, mine = draft ? null : retimable(reqs, p);
        if (booked) {
            const move = (w: When) => pickDraft({ ...before, ...w });
            const verify = (w: When) => { const c = checkAdd(move(w), taken(draftRows.filter(x => x !== p), booked), { ahead: RESERVE_SCREEN_AHEAD }); return c.ok ? "" : c.why; };
            return { at, min, lock: wait, check: verify, note: "PC가 시작하기 전까지는 시각을 다시 정할 수 있습니다.",
                save: w => post(() => verify(w), [{ title: draftTitle(before), payload: { target: "drafts", changes: [{ before, after: move(w) }] } }, reserveAsk(move(w))], "새 시각으로 예약을 다시 요청했습니다", booked) };
        }
        if (mine) {
            const c0 = changesOf(mine)[0], after = pickEdit(c0.after), others = reqs.filter(r => r !== mine);
            const verify = (w: When) => { const c = checkChanges(plan.posts, [{ before, after: { ...after, ...w } }], { ahead: SCREEN_AHEAD, others: [...movingSlots(others), ...reservingSlots(others, plan.posts)] as ThreadPost[] });
                return c.ok ? "" : c.why === "바꾼 내용이 없음" ? "지금 예약된 시각과 같습니다. 그대로 두려면 «요청 취소»를 누르세요" : c.why; };
            return { at: { date: after.date, time: after.time }, min, lock: wait, check: verify, note: "PC가 시작하기 전까지는 시각을 다시 정할 수 있습니다.",
                save: w => retime(mine, () => verify(w), { before, after: { ...after, ...w } }) };
        }
        const lock = wait || (draft && isReserving(reqs, p, snap.updatedAt) ? RESERVING : !draft && isLocked(reqs, p) ? "반영을 기다리는 요청이 있어 잠겼습니다" : "");
        const change = (w: When): Change[] => [{ before, after: { ...before, ...w } as Form }];
        return { at, min, lock, check: w => check(draft, change(w)),
            save: w => send(draft, draft ? draftTitle(before) : editTitle(before), change(w), draft ? "날짜·시각을 바꿨습니다" : "시각 바꾸기를 요청했습니다. 10분 안에 PC가 시작합니다") };
    };
    /** 순서를 바꿀 수 있는 글(all) 가운데 i 번째 줄에서 할 수 있는 일 */
    const actions = (draft: boolean, all: ThreadPost[], i: number, key: string, open: (f?: Form) => void, req: EditRequest | null, keep?: string): RowActions => {
        const p = all[i];
        const move = (j: number): Act => {
            const q = all[j], up = j < i;
            if (!q) return { why: up ? "맨 위 글입니다" : "맨 아래 글입니다", run: () => { } };
            if (!p.date || !p.time || !q.date || !q.time) return { why: "날짜·시각이 있는 글끼리만 바꿀 수 있습니다", run: () => { } };
            const changes: Change[] = draft ? swapChanges(p, q, true) : swapChanges(p, q);
            const title = up ? swapTitle(changes[1].before, changes[0].before, draft) : swapTitle(changes[0].before, changes[1].before, draft);
            const told = draft ? "두 초안의 날짜·시각을 맞바꿨습니다" : "두 글의 날짜·시각 맞바꾸기를 요청했습니다. 끝날 때까지 두 글을 잠급니다";
            return { why: wait || check(draft, changes), run: () => void swap(draft, title, changes, told, key, up) };
        };
        const wrote = req?.status === "failed" ? changesOf(req) : [], reserving = draft && isReserving(reqs, p, snap.updatedAt);
        const editWhy = wait || (reserving ? RESERVING : !draft && isLocked(reqs, p) ? "반영을 기다리는 요청이 있어 잠겼습니다" : "");
        const note = draft && !reserving && !editing ? checkBook(pickDraft(p)) : "";
        const mine = editing?.tab === (draft ? "draft" : "next") && editing.key === key ? editing : null;
        return {
            when: whenOf(draft, p, req),
            keep: editing ? "고치고 있는 글을 저장하거나 닫은 뒤 취소할 수 있습니다" : keep, up: move(i - 1), down: move(i + 1),
            edit: { why: editWhy, run: () => open() },
            reserve: draft ? { why: editWhy || note, note, run: () => void book(pickDraft(p), key) } : undefined,
            again: editWhy || !req || reserveOf(req) ? undefined : () => { if (wrote.length === 1) open(draft ? pickDraft(wrote[0].after) : pickEdit(wrote[0].after)); },
            form: mine && <EditForm f={mine.f} draft={draft} busy={busy} tags={tags} onChange={f => setEditing({ ...mine, f })} onSave={() => void saveForm()} onCancel={closeForm}
                why={check(draft, [{ before: mine.before, after: mine.f }])} />,
        };
    };
    const shownDrafts = editing?.tab === "draft" ? editing.rows : drafts.rows;
    const shownNext = editing?.tab === "next" ? editing.items : nextItems;
    const draftList = shownDrafts.map(r => r.p);
    const movable = shownNext.flatMap(x => (x.kind === "post" && x.p.date && !uploadState(x.p, now) ? [x.p] : []));
    const lostPosts = useMemo(() => lostEdits(reqs, next), [reqs, next]);
    /** 고치는 동안 줄의 차례와 글은 멈춰 두지만 요청 상태는 지금 것으로 */
    const reqNow = (r: EditRequest | null) => (r && reqs.find(x => x.id === r.id)) || r;
    const lostNote = (r: EditRequest, why: string) => (
        <Inset key={r.id} className="mb-3 flex flex-wrap items-center gap-2 !bg-card"><Pill tone="bad">{reserveOf(r) ? "예약하지 못함" : addOf(r) ? "추가하지 못함" : "반영하지 못함"}{r.done_at ? ` · ${dayTime(r.done_at)}` : ""}</Pill>
            <span className="min-w-0">{(reserveOf(r) || addOf(r) ? [(reserveOf(r) || addOf(r)) as DraftFields] : changesOf(r).map(c => pickDraft(c.before))).map(f => editTitle(f).slice(8)).join(" ↔ ")} 글: {r.result || "이유가 적히지 않음"}. {why}</span>
            {addOf(r) && !wait && <Button variant="default" size="xs" radius="xl" onClick={() => openNew(undefined, addOf(r) as DraftFields)}>적었던 글로 다시 추가</Button>}<Wrote r={r} /></Inset>
    );
    const keepWhy = (r: EditRequest | null) => (r?.status === "pending" && dependents(plan.drafts, reqs, plan.posts, snap.updatedAt, r.id) ? "뒤에 이어서 고치거나 예약한 것이 있어 이 요청만 취소할 수 없습니다" : "");

    const TABS: { key: Tab; label: string; n: number; d: string }[] = [
        { key: "draft", label: "초안", n: drafts.rows.length, d: "아직 Threads에 예약하지 않은 글입니다. «예약 등록하기»를 누르면 PC가 그 날짜·시각으로 Threads에 예약합니다. 날짜·시각은 줄에서 바로 바꾸고, 위아래 단추는 이웃한 두 글의 날짜·시각을 맞바꿉니다." },
        { key: "next", label: "올라갈 것", n: next.length, d: "날짜·시각을 줄에서 바꾸거나 «수정»에서 글을 고치면 10분 안에 PC가 Threads 예약 글을 고칩니다. 위아래 단추는 이웃한 두 글의 날짜·시각을 맞바꿉니다." },
        { key: "posted", label: "게시함", n: posted.length, d: "Threads에 실제로 올라간 글입니다." },
    ];
    const cur = TABS.find(x => x.key === tab) || TABS[1];
    const pickFilter = (k: HistoryFilter) => { setFilter(k); setShown(PAGE); };
    const pickSort = (k: HistorySort) => { setSort(k); setShown(PAGE); };

    return (
        <div>
            <PageHead title="쓰레드" desc={<>글은 여기서 쓰고 예약하고, 예약한 글을 지우는 것은 Threads에서 합니다. {snap.loading || snap.error ? "" : basisLabel(snap.updatedAt)}</>}
                right={<>
                    {plan.manage && <LinkPill external href={plan.manage}>예약 관리</LinkPill>}
                    {plan.profile && <LinkPill external href={plan.profile}>프로필</LinkPill>}
                </>} />
            {snap.error && <ErrorNote>쓰레드 자료를 읽지 못했습니다: {snap.error}</ErrorNote>}
            {reqErr && <ErrorNote>수정 요청 기록을 읽지 못했습니다. {reqLoaded ? "아래 요청 상태가 지금과 다를 수 있습니다" : "읽을 때까지 «수정»·«예약 등록하기»·순서 바꾸기를 잠급니다"}(1분마다 다시 읽음): {reqErr}
                {" "}<button type="button" className="font-bold underline" onClick={() => { clearAdminReadCache(); reloadReqs(); }}>지금 다시 읽기</button></ErrorNote>}

            {!snap.error && <>
                {/* 휴대폰: 작은 풀이는 숨기고, 개수가 홀수면 마지막 칸을 두 칸 폭으로(12/24 시안) */}
                {plan.account.length > 0 && (
                    <div className="mt-4 [&>div>:last-child:nth-child(odd)]:col-span-2 [&>div>div>span:nth-child(3)]:hidden md:[&>div>div>span:nth-child(3)]:block">
                        <StatBand items={plan.account.map(a => ({ label: a.label || "", value: a.value, sub: a.sub }))} />
                    </div>
                )}

                <StageTabs items={TABS} value={cur.key} onChange={setTab} label="단계" loading={snap.loading} />
                <div className="my-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-1">
                    <p className="min-w-0 flex-1 basis-[260px] text-[13px] text-ink-soft">{cur.d}</p>
                    {cur.key !== "posted" && !snap.loading && !editing?.isNew && <Button size="sm" radius="xl" leftSection={<Plus size={16} aria-hidden />} disabled={!!wait} title={wait || "새 글을 씁니다"} onClick={() => openNew()}>글 추가</Button>}
                </div>
                {editing?.isNew && cur.key !== "posted" && (
                    <List className="mb-3"><section data-row={NEW} aria-label="새 글 쓰기" className="px-4 py-4 md:px-5">
                        <h2 className="mb-3 text-[15px] font-bold text-ink">새 글</h2>
                        <EditForm f={editing.f} draft busy={busy} tags={tags} onChange={f => setEditing({ ...editing, f })} onCancel={closeForm}
                            why={checkNew(editing.f, SCREEN_AHEAD)} onSave={() => void saveNew(editing.f, false)}
                            book={{ why: checkNew(editing.f, RESERVE_SCREEN_AHEAD), run: () => void saveNew(editing.f, true) }} />
                    </section></List>)}

                {/* 휴대폰에서는 단추에 마우스를 올려 까닭을 볼 수 없으므로 잠긴 까닭을 적는다 */}
                {editing && !editing.isNew && cur.key !== "posted" && <Inset className="mb-3 flex flex-wrap items-center gap-2 !bg-card">
                    <span>{(editing.tab === "draft" ? draftTitle(editing.before) : editTitle(editing.before)).slice(8)} 글을 고치는 중이라 다른 글의 단추를 잠갔습니다.</span>
                    <button type="button" className={SMALL} onClick={() => { focusAfter(editing.key, ["textarea"]); setTab(editing.tab); }}>고치던 글로 가기</button></Inset>}

                {snap.loading ? <Loading /> : <>
                    {cur.key === "draft" && drafts.lost.map(r => lostNote(r, addOf(r) ? "" : `${reserveOf(r) ? "예약하려던" : "고치려던"} 초안이 지금 목록에 없거나 바뀌었습니다.`))}
                    {cur.key === "draft" && drafts.stray.map(r => (
                        <Inset key={r.id} className="mb-3 !bg-card">{editTitle(reserveOf(r) as DraftFields).slice(8)} 초안을 예약해 달라고 했는데, 그 초안이 지금 목록에 없거나 바뀌었습니다.
                            <RequestLine r={r} draft onChanged={reloadReqs} /></Inset>))}
                    {cur.key === "next" && lostPosts.map(r => lostNote(r, "그 사이 글이 올라갔거나 바뀌었습니다."))}
                    {cur.key === "draft" && (shownDrafts.length === 0 ? <Empty>초안이 없습니다.</Empty>
                        : <List>{shownDrafts.map((r, i) => <PostRow key={r.key} id={r.key} p={r.p} now={now} draft req={reqNow(r.req)} onChanged={reloadReqs}
                            act={actions(true, draftList, i, r.key, f => { const b = pickDraft(r.p); openForm({ tab: "draft", key: r.key, rows: drafts.rows, before: b, f: f ?? b }); }, r.req, keepWhy(r.req))} />)}</List>)}

                    {cur.key === "next" && (next.length === 0 ? <Empty>올라갈 글이 없습니다.</Empty>
                        : <List>{shownNext.map((x, i) => {
                            if (x.kind === "gap") return <GapRow key={`g-${x.date}`} date={x.date} hasDraft={x.hasDraft} onDraft={() => setTab("draft")} add={{ why: wait, run: () => openNew(x.date) }} />;
                            const key = postKey(x.p), at = movable.indexOf(x.p), req = requestFor(reqs, x.p);
                            return <PostRow key={`${key}-${i}`} id={key} p={x.p} now={now} req={req} onChanged={reloadReqs}
                                act={at < 0 ? undefined : actions(false, movable, at, key, f => { const b = pickEdit(x.p); openForm({ tab: "next", key, items: nextItems, before: b, f: f ?? b }); }, req)} />;
                        })}</List>)}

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
