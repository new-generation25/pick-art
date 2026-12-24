"use client";

import { useRouter } from "next/navigation";
import { useSyncExternalStore } from "react";
import { openInBook, openYear } from "@/lib/stampOpen";
import { WHO_LABEL, askTitle, byNewest, dayButtons, shortVenue, stampRange, type Stamp, type StampEvent } from "@/lib/stamps";
import { formatPeriod, todayKST } from "@/lib/utils";
import { useStampFlow } from "./useStampFlow";
import { BTN, TEXT_BTN } from "./ui";

const never = () => () => undefined;
/** 화면을 미리 그려 둔 때와 날짜가 다를 수 있어 브라우저의 오늘(한국 날짜)로 다시 본다 */
const useToday = (atServer: string) => useSyncExternalStore(never, todayKST, () => atServer);

function useBookLinks() {
    const router = useRouter();
    return { onBook: (s: Stamp) => { openYear(s.day.slice(0, 4)); router.push("/stamps"); }, onOpen: (s: Stamp) => { openInBook(s.id); router.push("/stamps"); } };
}

/** 행사 화면의 «이 공연, 보고 왔어요?» (specs/035 US1). 시작 전 행사에는 아무것도 그리지 않는다 */
export function SeenCard({ event, today: atServer, className = "" }: { event: StampEvent; today: string; className?: string }) {
    const today = useToday(atServer), links = useBookLinks();
    const { see, ui, book, busy } = useStampFlow(links);
    const range = stampRange(event, today);
    if (!range) return null;
    const mine = book.list.filter(s => s.eventId === event.id).sort(byNewest);
    const more = mine.length > 0 && (dayButtons(range)?.some(d => !mine.some(s => s.day === d)) ?? true);
    return (
        <section aria-label="우표첩" className={className}>
            {mine.length ? (
                <div className="rounded-[20px] bg-accent-soft p-5 text-ink">
                    <h2 className="pica-display text-[21px]">우표첩에 있어요</h2>
                    <p className="mt-[5px] text-[14.5px] text-ink-soft">{mine.length > 1 ? `${mine.length}번 봤어요` : [mine[0].day.replace(/-/g, "."), mine[0].who && WHO_LABEL[mine[0].who]].filter(Boolean).join(" · ")}</p>
                    <button type="button" className={`${BTN} mt-3.5 w-full`} onClick={() => links.onOpen(mine[0])}>내 우표 보기</button>
                    {more && <button type="button" className={`${TEXT_BTN} mt-1 w-full text-center`} disabled={busy} onClick={() => see(event, mine.map(s => s.day))}>다른 날도 봤어요</button>}
                </div>
            ) : (
                <div className="rounded-[20px] bg-accent p-5 text-on-accent">
                    <h2 className="pica-display text-[21px]">{askTitle(event.category)}</h2>
                    <p className="mt-[5px] text-[14.5px] text-[#E3EEE7]">본 날이 찍힌 우표를 드려요.</p>
                    <button type="button" disabled={busy} onClick={() => see(event)} className="mt-3.5 flex min-h-[50px] w-full items-center justify-center rounded-full bg-white !text-[16px] !font-bold text-accent focus-visible:!outline-white disabled:opacity-70">봤어요</button>
                </div>
            )}
            {ui}
        </section>
    );
}

/** «○○에서 했던 무대»: 끝난 행사 화면에서 같은 곳의 지난 행사 (시안) */
export function PastHere({ venue, events }: { venue: string; events: StampEvent[] }) {
    const links = useBookLinks();
    const { see, ui, book, busy } = useStampFlow(links);
    if (!events.length) return null;
    return (
        <section className="mt-7">
            <h2 className="pica-display text-[19px] tracking-[-0.3px] text-ink">{shortVenue(venue)}에서 했던 무대</h2>
            {events.map(e => {
                const had = book.list.find(s => s.eventId === e.id);
                return (
                    <button key={e.id} type="button" disabled={busy} onClick={() => (had ? links.onOpen(had) : see(e))} className="flex w-full items-center gap-3 border-b border-line py-3 text-left text-ink">
                        {e.thumb
                            // eslint-disable-next-line @next/next/no-img-element
                            ? <img src={e.thumb} alt="" loading="lazy" className="h-[58px] w-[46px] flex-none rounded-md object-cover" />
                            : <span aria-hidden className="h-[58px] w-[46px] flex-none rounded-md bg-soft" />}
                        <span className="min-w-0">
                            <small className="pica-num block text-[13px] font-semibold text-accent">{formatPeriod(e.start, e.end)}</small>
                            <b className="block text-[15px] leading-[1.4] [overflow-wrap:anywhere]">{e.title}</b>
                            <small className="text-[13px] text-ink-soft">{had ? "우표첩에 있어요" : "봤으면 눌러서 우표 받기"}</small>
                        </span>
                    </button>
                );
            })}
            {ui}
        </section>
    );
}
