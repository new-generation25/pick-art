"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { loginHref } from "@/lib/loginFlow";
import { NOTE_MAX, TITLE_MAX, WHO_LABEL, cleanName, cleanNote, dayButtons, isDay, monthDay, ordinal, pictureOf, sheets, shortVenue, stampRange, type Stamp, type StampEvent, type Who } from "@/lib/stamps";
import { addToBook, editInBook, findSeenEvents, liveOf, removeFromBook, useStamps } from "@/lib/stampStore";
import { formatPeriod, todayKST } from "@/lib/utils";
import { StampArt } from "./StampArt";
import { BTN, BTN_LINE, CHIP, FIELD, LABEL, Sheet, TEXT_BTN, useToast } from "./ui";

type Draft = Omit<Stamp, "id" | "at"> & { id?: string };
type Step =
    | { k: "form"; d: Draft }
    | { k: "new"; stamp: Stamp; n: number }
    | { k: "gate" }
    | { k: "find" };

const fromEvent = (e: StampEvent, day: string): Draft => ({ eventId: e.id, title: e.title, venue: e.venue, day, who: null, note: "", thumb: e.thumb, venueId: e.venueId, start: e.start, end: e.end });
const dots = (d: string) => d.replace(/-/g, ".");

/**
 * 우표를 붙이고 고치는 창들 (specs/035). 행사 화면과 우표첩이 함께 쓴다.
 *   see(행사)  하루면 바로 붙이고, 여러 날이면 본 날을 고르는 창. skip: 이미 붙인 날
 *   find()     본 무대 찾기(없으면 직접 적기) · edit(우표) 고치기
 */
export function useStampFlow({ onBook, onOpen, onDropped, recent = [] }: {
    /** «우표첩 보기» */
    onBook: () => void;
    /** 이미 있는 우표 열기 */
    onOpen: (s: Stamp) => void;
    /** 우표를 뗀 뒤 */
    onDropped?: () => void;
    recent?: StampEvent[];
}) {
    const book = useStamps();
    const [step, setStep] = useState<Step | null>(null);
    const [busy, setBusy] = useState(false);
    const [say, toast] = useToast();
    const close = useCallback(() => setStep(null), []);
    const live = liveOf(book);

    const put = async (d: Draft) => {
        setBusy(true);
        const r = await addToBook(d);
        setBusy(false);
        if (r.how === "added") setStep({ k: "new", stamp: r.stamp, n: r.n });
        else if (r.how === "had") say("그날 우표가 이미 있어요");
        else if (r.how === "login") setStep({ k: "gate" });
        else say("이 브라우저에는 우표를 저장할 수 없어요");
    };
    const see = (e: StampEvent, skip: string[] = []) => {
        if (busy) return;
        const range = stampRange(e, todayKST());
        if (!range) return;
        const days = dayButtons(range)?.filter(d => !skip.includes(d));
        if (days?.length === 1) { void put(fromEvent(e, days[0])); return; }
        setStep({ k: "form", d: fromEvent(e, days ? days[days.length - 1] : range.last) });
    };
    const edit = (s: Stamp) => setStep({ k: "form", d: { ...s } });
    const write = (title: string) => setStep({ k: "form", d: { eventId: null, title, venue: "", day: todayKST(), who: null, note: "", thumb: null, venueId: null, start: null, end: null } });

    const save = async (d: Draft) => {
        const next = { ...d, title: d.eventId ? d.title : cleanName(d.title), venue: d.eventId ? d.venue : cleanName(d.venue || "") || null, note: cleanNote(d.note) };
        if (!next.title) return say("무엇을 봤는지 적어 주세요");
        const range = next.eventId ? stampRange(next, todayKST()) : null;
        if (!isDay(next.day) || next.day > todayKST() || (range && (next.day < range.first || next.day > range.last))) return say("본 날을 골라 주세요");
        if (!d.id) return put(next);
        setBusy(true);
        const r = await editInBook(d.id, { title: next.title, venue: next.venue, day: next.day, who: next.who, note: next.note });
        setBusy(false);
        if (r === "ok") { setStep(null); say("저장했어요"); }
        else say(r === "same" ? "그날 우표가 이미 있어요" : "저장하지 못했어요. 잠시 뒤 다시 해 주세요");
    };
    const drop = async (id: string) => {
        setBusy(true);
        const gone = await removeFromBook(id);
        setBusy(false);
        if (gone) { setStep(null); onDropped?.(); say("우표를 뗐어요"); }
        else say("떼지 못했어요. 잠시 뒤 다시 해 주세요");
    };

    const label = step?.k === "form" ? (step.d.id ? "우표 고치기" : "우표 붙이기") : step?.k === "find" ? "본 무대 찾기" : step?.k === "gate" ? "로그인 안내" : "우표를 붙였어요";
    const ui = (
        <>
            <Sheet opened={!!step} onClose={close} label={label}>
                {step?.k === "form" && <Form key={step.d.id ?? step.d.eventId ?? "own"} first={step.d} busy={busy} picture={pictureOf(step.d as Stamp, live) ?? (step.d.id ? null : step.d.thumb)} onSave={save} onDrop={drop} onClose={close} />}
                {step?.k === "new" && (
                    <div className="pica-stamp-new pb-1.5 pt-[26px] text-center">
                        <div className="mx-auto mb-[34px] w-[188px]"><StampArt {...step.stamp} picture={step.stamp.eventId ? step.stamp.thumb : null} big /></div>
                        <h2 className="pica-display text-[22px] text-ink">{ordinal(step.n)} 우표를 붙였어요</h2>
                        <p className="mb-5 mt-1 text-[15px] text-ink-soft">{step.stamp.title}</p>
                        <div className="grid gap-2">
                            {!step.stamp.note && <button type="button" className={BTN} onClick={() => edit(step.stamp)}>한 줄 남기기</button>}
                            <button type="button" className={step.stamp.note ? BTN : BTN_LINE} onClick={() => { close(); onBook(); }}>우표첩 보기</button>
                            <button type="button" className="min-h-11 !text-[16px] !font-semibold text-ink-soft" onClick={close}>닫기</button>
                        </div>
                    </div>
                )}
                {step?.k === "gate" && (
                    <>
                        <h2 className="pica-display text-[22px] text-ink">로그인하면 계속 모을 수 있어요</h2>
                        <p className="mb-[18px] mt-2 text-[15px]">지금까지 모은 {sheets(book.list.length)}도 그대로 옮겨 드려요.</p>
                        <div className="grid gap-2">
                            <Link href={loginHref(typeof window === "undefined" ? "/stamps" : window.location.pathname, "stamp")} className={BTN}>로그인</Link>
                            <button type="button" className={BTN_LINE} onClick={close}>나중에</button>
                        </div>
                    </>
                )}
                {step?.k === "find" && (
                    <Find recent={recent} mine={book.list} busy={busy} onClose={close} onWrite={write}
                        onPick={e => { const had = book.list.find(s => s.eventId === e.id); if (had) { close(); onOpen(had); } else see(e); }} />
                )}
            </Sheet>
            {toast}
        </>
    );
    return { see, edit, find: () => setStep({ k: "find" }), ui, say, book, live, busy };
}

function Form({ first, busy, picture, onSave, onDrop, onClose }: {
    first: Draft; busy: boolean; picture: string | null;
    onSave: (d: Draft) => void; onDrop: (id: string) => void; onClose: () => void;
}) {
    const [d, setD] = useState(first);
    const set = (p: Partial<Draft>) => setD(v => ({ ...v, ...p }));
    const today = todayKST();
    // 행사 우표는 그 행사 기간 안에서만. 하루짜리이거나 기간을 모르면(숨긴 행사) 날은 그대로 둔다
    const range = d.eventId ? stampRange(d, today) : { first: "1900-01-01", last: today };
    const days = range && d.eventId ? dayButtons(range) : null;
    return (
        <form onSubmit={e => { e.preventDefault(); if (!busy) onSave(d); }}>
            <div className="flex items-start gap-[18px]">
                <div className="w-[106px] flex-none"><StampArt title={d.title || "새 우표"} venue={d.venue} day={isDay(d.day) ? d.day : today} picture={picture} /></div>
                <div className="min-w-0">
                    <h2 className="pica-display text-[22px] leading-[1.28] text-ink">{d.eventId ? d.title : d.id ? "우표 고치기" : "직접 적기"}</h2>
                    {d.eventId && <p className="mt-1 text-[14px] text-ink-soft">{shortVenue(d.venue)}</p>}
                </div>
            </div>
            {!d.eventId && (
                <>
                    <label className={LABEL}>무엇을 봤어요?
                        <input className={FIELD} value={d.title} maxLength={TITLE_MAX} onChange={e => set({ title: e.currentTarget.value })} placeholder="공연이나 전시 이름" /></label>
                    <label className={LABEL}>어디서 봤어요? (선택)
                        <input className={FIELD} value={d.venue ?? ""} maxLength={TITLE_MAX} onChange={e => set({ venue: e.currentTarget.value })} placeholder="서울, 동네 카페" /></label>
                </>
            )}
            {!range || days?.length === 1 ? null : days ? (
                <fieldset className={`${LABEL} min-w-0`}><legend>언제 봤어요?</legend>
                    <div className="mt-2 flex flex-wrap gap-2">{days.map(x => <button key={x} type="button" aria-pressed={d.day === x} aria-label={dots(x)} className={`${CHIP} pica-num`} onClick={() => set({ day: x })}>{monthDay(x)}</button>)}</div>
                </fieldset>
            ) : (
                <label className={LABEL}>언제 봤어요?
                    <input type="date" className={`${FIELD} pica-num min-h-12 appearance-none`} value={d.day} min={range.first} max={range.last} onChange={e => set({ day: e.currentTarget.value })} /></label>
            )}
            <fieldset className={`${LABEL} min-w-0`}><legend>누구랑 봤어요? (선택)</legend>
                <div className="mt-2 flex flex-wrap gap-2">{(Object.keys(WHO_LABEL) as Who[]).map(w => <button key={w} type="button" aria-pressed={d.who === w} className={CHIP} onClick={() => set({ who: d.who === w ? null : w })}>{WHO_LABEL[w]}</button>)}</div>
            </fieldset>
            <label className={LABEL}>한 줄 (선택)
                <textarea className={`${FIELD} min-h-[84px] resize-none leading-normal`} maxLength={NOTE_MAX} value={d.note} onChange={e => set({ note: e.currentTarget.value })} placeholder="잊기 전에 한 줄만" /></label>
            <div className="mt-5 grid grid-cols-[auto_1fr] gap-2">
                <button type="button" className={BTN_LINE} onClick={onClose}>닫기</button>
                <button type="submit" className={BTN} disabled={busy}>{d.id ? "저장" : "우표 붙이기"}</button>
            </div>
            {d.id && <button type="button" className={`${TEXT_BTN} mt-2`} disabled={busy} onClick={() => onDrop(d.id!)}>이 우표 떼기</button>}
        </form>
    );
}

/** 끝난 행사까지 이름·장소로 찾기. 적기 전에는 요즘 끝난 무대 */
function Find({ recent, mine, busy, onPick, onWrite, onClose }: {
    recent: StampEvent[]; mine: Stamp[]; busy: boolean; onPick: (e: StampEvent) => void; onWrite: (title: string) => void; onClose: () => void;
}) {
    const [q, setQ] = useState("");
    const [got, setGot] = useState<{ q: string; rows: StampEvent[] | null } | null>(null);
    const word = q.trim();
    useEffect(() => {
        if (!word) return;
        let off = false;
        const t = setTimeout(() => { void findSeenEvents(word).then(rows => { if (!off) setGot({ q: word, rows }); }); }, 300);
        return () => { off = true; clearTimeout(t); };
    }, [word]);
    const rows = word ? (got?.q === word ? got.rows : undefined) : recent;
    return (
        <>
            <h2 className="pica-display text-[22px] text-ink">무엇을 봤어요?</h2>
            <label className={`${LABEL} !mt-3`}>행사 이름이나 공간
                <input className={FIELD} type="search" value={q} onChange={e => setQ(e.currentTarget.value)} placeholder="예: 소극장" autoComplete="off" /></label>
            <div className="mt-1" aria-live="polite" aria-busy={rows === undefined}>
                {rows === undefined ? <p className="py-4 text-[15px] text-ink-soft">찾는 중이에요</p>
                    : rows === null ? <p className="py-4 text-[15px]">찾지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.</p>
                        : rows.length ? rows.map(e => <EventRow key={e.id} e={e} has={mine.some(s => s.eventId === e.id)} disabled={busy} onPick={onPick} />)
                            : word ? <p className="py-4 text-[15px]">피카에는 없는 무대예요. 직접 적어서 붙일 수 있어요.</p> : null}
            </div>
            <div className="mt-4 grid gap-2">
                <button type="button" className={BTN_LINE} onClick={() => onWrite(word)}>직접 적기</button>
                <button type="button" className={BTN_LINE} onClick={onClose}>닫기</button>
            </div>
        </>
    );
}

/** 찾기 결과·요즘 끝난 무대의 한 줄 */
export function EventRow({ e, has, disabled, onPick }: { e: StampEvent; has: boolean; disabled?: boolean; onPick: (e: StampEvent) => void }) {
    return (
        <button type="button" disabled={disabled} onClick={() => onPick(e)} className="flex w-full items-center gap-3 border-b border-line py-[11px] text-left text-ink">
            <span className="min-w-0 flex-1">
                <b className="block text-[15px] leading-[1.4]">{e.title}</b>
                <small className="pica-num text-[13px] text-ink-soft">{formatPeriod(e.start, e.end)}</small> <small className="text-[13px] text-ink-soft">{shortVenue(e.venue)}</small>
            </span>
            <span className="whitespace-nowrap text-[14.5px] font-bold text-accent">{has ? "있어요" : "봤어요"}</span>
        </button>
    );
}

