import Link from "next/link";
import { posterSrc } from "@/lib/posters";
import { liveRun, liveSpecials, specialPath, yearEndGroups } from "@/lib/specials";

/** 홈의 특집 카드 줄 (specs/034 FR-006). 하는 특집이 없으면 아무것도 그리지 않는다. 행사는 홈이 이미 읽은 공개 목록을 받아 쓴다 */
/* eslint-disable @typescript-eslint/no-explicit-any -- 공개 목록 행은 타입이 없다(HomeFeed 와 같음) */
export function HomeSpecials({ events, today }: { events: any[]; today: string }) {
    const cards = liveSpecials(today).map(s => {
        if (s.slug !== "year-end") return null;
        const run = liveRun(s, today)!;
        const rows: any[] = yearEndGroups(events, run, today).flatMap(g => g.items);
        if (!rows.length) return null;
        const fan = rows.filter(e => e.poster_thumb_url && !e.poster_placeholder).slice(0, 3);
        return (
            <Link key={s.slug} href={specialPath(s.slug)} prefetch={false}
                className="relative flex h-[190px] min-w-[270px] max-w-[420px] flex-1 flex-col justify-between overflow-hidden rounded-[20px] bg-accent p-[18px] text-on-accent no-underline">
                <h2 className="pica-display text-[23px] leading-[1.28] tracking-[-0.4px]">{s.lines[0]}<br />{s.lines[1]}</h2>
                <p className="max-w-[118px] text-[13px] leading-[1.45]">31일까지 볼 수 있는<br />행사 <b className="pica-num">{rows.length}</b>건</p>
                <span className="absolute -bottom-[22px] right-[-10px] flex" aria-hidden>
                    {fan.map((e, i) => (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img key={e.id} src={posterSrc(e.poster_thumb_url)} alt="" loading="lazy" decoding="async"
                            className={`-ml-[26px] h-[98px] w-[74px] rounded-md object-cover shadow-[0_3px_10px_rgba(0,0,0,.28)] ${i === 1 ? "-translate-y-2 -rotate-3" : "rotate-6"}`} />
                    ))}
                </span>
            </Link>
        );
    }).filter(Boolean);
    if (!cards.length) return null;
    return <nav aria-label="특집" className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-1.5 pt-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">{cards}</nav>;
}
