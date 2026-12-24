"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ChevronLeft } from "lucide-react";
import { VenueFollowButton } from "@/components/ui/VenueFollowButton";
import { localStore, loginHref, peekAfterLogin } from "@/lib/loginFlow";
import { FREE_STAMPS, WHO_LABEL, albumOf, firstYear, pictureOf, sheets, shortVenue, stampYears, type Stamp, type StampEvent } from "@/lib/stamps";
import { takeOpen } from "@/lib/stampOpen";
import { askLive, retryMove } from "@/lib/stampStore";
import { todayKST } from "@/lib/utils";
import { StampArt } from "./StampArt";
import { YearCardView } from "./YearCard";
import { EventRow, useStampFlow } from "./useStampFlow";
import { BTN, BTN_LINE, CHIP } from "./ui";

type View = { v: "album" } | { v: "one"; id: string } | { v: "year" };
const ALBUM: View = { v: "album" };
const viewNow = (): View => (window.history.state as { picaStamps?: View } | null)?.picaStamps ?? ALBUM;

/**
 * 우표첩 (specs/035 US2). 앨범 · 큰 우표 · 올해 한 장을 한 주소에서 바꿔 보인다.
 * 주소는 늘 /stamps 이고 방문 기록(history state)에만 남겨 뒤로 가기가 된다
 */
export function StampBook({ recent }: { recent: StampEvent[] }) {
    const [view, setView] = useState<View>(ALBUM);
    const [picked, setPicked] = useState<string | null>(null);
    const go = (v: View) => {
        window.history.pushState({ picaStamps: v }, "");
        setView(v);
        window.scrollTo(0, 0);
    };
    const back = () => { if (viewNow().v !== "album") window.history.back(); else setView(ALBUM); };
    const { see, edit, find, ui, say, book, live, busy } = useStampFlow({ recent, onDropped: back, onBook: () => { if (view.v !== "album") back(); }, onOpen: s => go({ v: "one", id: s.id }) });
    const { ready, list, moved } = book;

    useEffect(() => {
        const pop = () => setView(viewNow());
        window.addEventListener("popstate", pop);
        void askLive();
        return () => window.removeEventListener("popstate", pop);
    }, []);
    // 처음 열 때: 행사 화면에서 «내 우표 보기»로 왔거나, 장소 알림을 누르고 로그인해 돌아왔으면 그 우표를 편다
    const opened = useRef(false);
    useEffect(() => {
        if (!ready || opened.current) return;
        opened.current = true;
        const id = takeOpen() ?? list.find(s => s.venueId && peekAfterLogin(localStore(), "venue", s.venueId, Date.now()))?.id;
        // eslint-disable-next-line react-hooks/set-state-in-effect
        if (id && list.some(s => s.id === id)) go({ v: "one", id }); else setView(viewNow());
    }, [ready, list]);
    const told = useRef(0);
    useEffect(() => {
        if (moved > 0 && told.current !== moved) { told.current = moved; say(`우표 ${sheets(moved)}을 계정으로 옮겼어요`); }
    }, [moved, say]);

    const today = todayKST(), years = stampYears(list);
    const year = picked && years.includes(picked) ? picked : firstYear(list, today);
    const one = view.v === "one" ? list.find(s => s.id === view.id) : undefined;

    if (!ready && !list.length) return <main className="min-h-screen" aria-busy />;
    return (
        <main className="mx-auto min-h-screen max-w-[480px] pb-11 text-ink">
            {one ? <One s={one} picture={pictureOf(one, live)} onBack={back} onEdit={() => edit(one)} />
                : view.v === "year" && list.length ? <><Back onClick={back} /><h1 className="sr-only">{year}년 한 장</h1><YearCardView list={list} year={year} say={say} /></>
                    : list.length ? (
                        <Album list={list} year={year} years={years} thisYear={today.slice(0, 4)} onYear={setPicked} live={live}
                            onAdd={find} onYearCard={() => go({ v: "year" })} onOne={s => go({ v: "one", id: s.id })}
                            note={book.waiting > 0 ? <Waiting n={book.waiting} />
                                : !book.loggedIn || !book.open ? <DeviceNote open={book.open && !book.loggedIn} n={list.length} /> : null} />
                    ) : (
                        <>
                            <Head title="우표첩" sub="공연 한 번에 우표 한 장" />
                            <div className="mt-5 grid grid-cols-3 gap-4 pl-4 pr-5">
                                <button type="button" onClick={find} className="flex aspect-[4/5] items-center justify-center rounded border-[1.5px] border-dashed border-[#CFC5B4] text-center !text-[13px] !font-bold !leading-[1.5] text-accent">첫 우표<br />붙이기</button>
                                {[1, 2].map(i => <span key={i} aria-hidden className="aspect-[4/5] rounded border-[1.5px] border-dashed border-[#CFC5B4]" />)}
                            </div>
                            <div className="mt-[26px] px-4"><button type="button" className={`${BTN} w-full`} onClick={find}>본 무대 찾기</button></div>
                            {recent.length > 0 && (
                                <section className="px-4 pt-[30px]">
                                    <h2 className="pica-display text-[21px]">요즘 끝난 무대</h2>
                                    {recent.slice(0, 3).map(e => <EventRow key={e.id} e={e} has={false} disabled={busy} onPick={see} />)}
                                </section>
                            )}
                        </>
                    )}
            {ui}
        </main>
    );
}

const Back = ({ onClick }: { onClick: () => void }) => (
    <button type="button" onClick={onClick} className="inline-flex min-h-12 items-center gap-1 px-3 !text-[14px] !font-semibold text-ink-soft hover:text-ink"><ChevronLeft size={18} aria-hidden />우표첩</button>
);
const Head = ({ title, sub, n }: { title: string; sub: string; n?: number }) => (
    <div className="flex items-end justify-between gap-3 px-4 pb-1.5 pt-5">
        <div><h1 className="pica-display text-[29px] leading-[1.28]">{title}</h1><p className="mt-1 text-[14px] text-ink-soft">{sub}</p></div>
        {n !== undefined && <span className="pica-num text-[58px] font-bold leading-[.9] tracking-[-2px] text-accent">{n}<span className="sr-only">장</span></span>}
    </div>
);
const note = "mx-4 mt-4 rounded-2xl bg-accent-soft px-4 py-[15px] text-[14.5px] leading-normal";
const noteLink = "inline-flex min-h-10 items-center !text-[14.5px] !font-bold text-accent underline underline-offset-[3px]";

/** 시행일 전에는 기기에만 있다는 사실만, 시행일부터는 로그인으로 옮길 수 있다는 것까지 */
function DeviceNote({ open, n }: { open: boolean; n: number }) {
    if (!open) return <div className={note}><b className="block">지금은 이 휴대폰에만 있어요.</b>인터넷 방문 기록을 지우면 함께 사라져요.</div>;
    return (
        <div className={note}>
            <b className="block">{n < FREE_STAMPS ? "지금은 이 휴대폰에만 있어요." : `${sheets(n)}을 모았어요.`}</b>로그인하면 계속 모으고, 휴대폰을 바꿔도 남아 있어요.<br />
            <Link href={loginHref("/stamps", "stamp")} className={noteLink}>로그인하고 옮기기</Link>
        </div>
    );
}
function Waiting({ n }: { n: number }) {
    const [busy, setBusy] = useState(false);
    return (
        <div className={note}>
            <b className="block">아직 이 휴대폰에만 있는 우표가 {sheets(n)} 있어요.</b>계정으로 옮기지 못했어요. 우표는 그대로 있어요.<br />
            <button type="button" className={noteLink} disabled={busy} onClick={() => { setBusy(true); void retryMove().catch(() => undefined).finally(() => setBusy(false)); }}>{busy ? "옮기는 중" : "다시 옮기기"}</button>
        </div>
    );
}

function Album({ list, year, years, thisYear, onYear, live, note: below, onAdd, onYearCard, onOne }: {
    list: Stamp[]; year: string; years: string[]; thisYear: string; onYear: (y: string) => void; live: Set<string> | null; note: React.ReactNode;
    onAdd: () => void; onYearCard: () => void; onOne: (s: Stamp) => void;
}) {
    const a = albumOf(list, year), now = year === thisYear;
    return (
        <>
            <Head title="우표첩" sub={`${now ? "올해" : `${year}년에`} 본 무대${a.solo ? ` · 혼자 ${a.solo}번` : ""}`} n={a.count} />
            {years.length > 1 && (
                <div role="group" aria-label="연도" className="flex gap-2 overflow-x-auto px-4 pt-2 [scrollbar-width:none]">
                    {years.map(y => <button key={y} type="button" aria-pressed={y === year} className={`${CHIP} pica-num flex-none`} onClick={() => onYear(y)}>{y}</button>)}
                </div>
            )}
            <div className="grid grid-cols-2 gap-2 px-4 pt-3.5">
                <button type="button" className={`${BTN} !px-2`} onClick={onAdd}>우표 더하기</button>
                <button type="button" className={`${BTN_LINE} !px-2`} onClick={onYearCard}>{now ? "올해" : `${year}년`} 한 장</button>
            </div>
            {below}
            {a.months.map(m => (
                <section key={m.month} aria-label={`${m.month}월`}>
                    <div className="flex items-baseline gap-2 px-4 pb-3 pt-[30px]"><h2 className="pica-num text-[24px] font-bold leading-normal">{m.month}월</h2><span className="text-[13.5px] text-ink-soft">{m.stamps.length}장</span></div>
                    <div className="grid grid-cols-3 gap-x-4 gap-y-[22px] pl-4 pr-5">
                        {m.stamps.map(s => (
                            <button key={s.id} type="button" onClick={() => onOne(s)} className="min-w-0 self-start text-left">
                                <StampArt {...s} picture={pictureOf(s, live)} />
                                <span className="pica-clamp-2 mt-3.5 text-[12.5px] font-semibold leading-[1.35]">{s.title}</span>
                            </button>
                        ))}
                    </div>
                </section>
            ))}
        </>
    );
}

function One({ s, picture, onBack, onEdit }: { s: Stamp; picture: string | null; onBack: () => void; onEdit: () => void }) {
    const where = shortVenue(s.venue);
    return (
        <>
            <Back onClick={onBack} />
            <div className="px-4 pt-[18px] text-center">
                <div className="mx-auto mb-[38px] w-[236px]"><StampArt {...s} picture={picture} big /></div>
                <h1 className="pica-display text-[25px] leading-[1.28]">{s.title}</h1>
                <p className="mt-1.5 text-[14px] text-ink-soft">{[s.day.replace(/-/g, "."), where, s.who && WHO_LABEL[s.who]].filter(Boolean).join(" · ")}</p>
                {s.note && <p className="pica-display mx-auto mt-[18px] max-w-[19em] break-words text-[19px] leading-[1.6]">{s.note}</p>}
                <button type="button" onClick={onEdit} className={`${BTN_LINE} mx-auto mt-4 !min-h-11 !text-[14.5px]`}>{s.note ? "고치기" : "한 줄 남기기"}</button>
            </div>
            {s.venueId && where && (
                <section className="px-4 pt-[30px]">
                    <h2 className="pica-display text-[21px]">{where} 새 소식</h2>
                    <p className="mb-3.5 mt-1.5 text-[15px] text-ink-soft">다음 무대가 올라오면 알려 드려요.</p>
                    <VenueFollowButton key={s.venueId} venueId={s.venueId} wide />
                </section>
            )}
        </>
    );
}
