"use client";

import { useState } from "react";
import type { SpecialCard } from "@/lib/specialCard";
import { CardPoster, EventLink } from "./parts";

/** 연말 특집의 거르기와 날짜 묶음 (specs/034 US1). 행사는 서버가 골라 넘긴다 */
const FILTERS: { key: string; fit: (c: SpecialCard) => boolean }[] = [
    { key: "전체", fit: () => true },
    { key: "부산", fit: c => c.area === "부산" },
    { key: "경남", fit: c => c.area === "경남" },
    { key: "무료", fit: c => c.free },
    { key: "아이와", fit: c => c.kid },
];
const FIRST = 8;
/** 행사를 보고 뒤로 왔을 때 고른 것과 펼친 것을 되살린다. 창을 새로 열면 처음부터 */
let last: { filter: string; open: string[] } = { filter: "전체", open: [] };
const remember = (p: Partial<typeof last>) => { last = { ...last, ...p }; };

export function YearEndList({ groups }: { groups: { key: string; title: string; note: string; cards: SpecialCard[] }[] }) {
    const [filter, setFilter] = useState(last.filter);
    const [open, setOpen] = useState<string[]>(last.open);
    const pick = (f: string) => { remember({ filter: f }); setFilter(f); };
    const more = (key: string, list: Element | null) => {
        const next = [...open, key];
        remember({ open: next });
        setOpen(next);
        // 단추가 없어지므로 새로 나온 첫 행사로 초점을 옮긴다
        requestAnimationFrame(() => list?.children[FIRST]?.querySelector("a")?.focus({ preventScroll: true }));
    };
    const fit = FILTERS.find(f => f.key === filter)!.fit;
    const all = groups.flatMap(g => g.cards);
    const shown = groups.map(g => ({ ...g, cards: g.cards.filter(fit) })).filter(g => g.cards.length);

    return (
        <>
            <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 pt-8 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="group" aria-label="거르기">
                {FILTERS.map(f => {
                    const n = all.filter(f.fit).length;
                    return (
                        <button key={f.key} type="button" className="pica-chip shrink-0 disabled:opacity-45" aria-pressed={f.key === filter} disabled={!n} onClick={() => pick(f.key)}>
                            {f.key}<span className={`pica-num ml-1 text-[13px] font-semibold ${f.key === filter ? "" : "text-accent"}`}>{n}</span>
                        </button>
                    );
                })}
            </div>
            {shown.map(g => {
                const cards = open.includes(g.key) ? g.cards : g.cards.slice(0, FIRST);
                const rest = g.cards.length - cards.length;
                return (
                    <section key={g.key} className="pt-8" aria-labelledby={`ye-${g.key}`}>
                        <h2 id={`ye-${g.key}`} className="pica-display text-[25px] leading-[1.25] tracking-[-0.5px] text-ink">
                            {g.title}<span className="pica-num ml-1.5 text-[21px] font-semibold text-accent">{g.cards.length}</span>
                        </h2>
                        <p className="mt-1 text-[13px] text-ink-soft">{g.note}</p>
                        <ul className="m-0 mt-2 grid list-none grid-cols-1 p-0 md:grid-cols-2 md:gap-x-10">
                            {cards.map(c => (
                                <li key={c.id} className="border-b border-line">
                                    <EventLink id={c.id} kind="special_to_event" className="flex items-start gap-3.5 py-3.5">
                                        <span className="w-[50px] flex-none text-center leading-[1.1]">
                                            <b className={`pica-num block font-semibold ${c.day.length > 2 ? "text-[19px] leading-[27px]" : "text-[25px]"}`}>{c.day}</b>
                                            <small className="mt-[3px] block text-[12px] font-semibold text-ink-soft">{c.sub}</small>
                                        </span>
                                        <span className="min-w-0 flex-1">
                                            <span className="pica-clamp-2 text-[16px] font-bold leading-[1.35]">{c.title}</span>
                                            <span className="mt-[3px] block truncate text-[13.5px] text-ink-soft">{c.place}</span>
                                            {(c.price || c.kid) && <span className="mt-1 block text-[12.5px] font-bold text-accent">{[c.price, c.kid && "아이와"].filter(Boolean).join(" · ")}</span>}
                                        </span>
                                        <span className="w-[58px] flex-none"><CardPoster c={c} size="row" /></span>
                                    </EventLink>
                                </li>
                            ))}
                        </ul>
                        {rest > 0 && (
                            <button type="button" onClick={e => more(g.key, e.currentTarget.previousElementSibling)} className="mt-2 min-h-11 !text-[14px] !font-bold text-accent">나머지 {rest}건 더 보기</button>
                        )}
                    </section>
                );
            })}
        </>
    );
}
