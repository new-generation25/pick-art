import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { CardPoster, EventLink, SharePill, SiteKindCounter } from "@/components/special/parts";
import { YearEndList } from "@/components/special/YearEnd";
import { ldJson } from "@/lib/jsonLd";
import { cachedPublishedEvents } from "@/lib/publicCache";
import { SITE_URL } from "@/lib/site";
import { toSpecialCard } from "@/lib/specialCard";
import { lastRun, liveRun, liveSpecials, specialBySlug, specialPath, withNote, yearEndGroups, type Special, type SpecialRun } from "@/lib/specials";
import { todayKST } from "@/lib/utils";

/**
 * 특집 고정 주소 /special/<slug> (specs/034). 규칙·기간은 lib/specials.ts, 행사는 공개 목록 캐시에서 그때그때 고른다.
 * 오늘 날짜로 열고 닫으므로 화면은 들어올 때 그린다(DB 는 캐시만 읽는다). 끝난 특집은 주소를 남기고 지금 하는 특집을 알린다.
 */
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
    const s = specialBySlug((await params).slug);
    if (!s) return { title: "찾을 수 없는 페이지 | 피카 pica", robots: { index: false } };
    const title = `${s.title} | 피카 pica`, url = specialPath(s.slug), today = todayKST();
    const past = liveRun(s, today) ? null : lastRun(s, today);
    const description = past ? `${past.from.slice(0, 4)}년 특집은 끝났어요. 지금 볼 수 있는 행사는 피카에서 확인해 주세요.` : s.description;
    return {
        title, description, alternates: { canonical: url },
        openGraph: { title, description, url, type: "website", siteName: "피카 pica", locale: "ko_KR", images: [{ url: s.og, width: 1200, height: 630, alt: s.title }] },
        twitter: { card: "summary_large_image", title, description, images: [s.og] },
    };
}

export default async function SpecialPage({ params }: Props) {
    const s = specialBySlug((await params).slug);
    if (!s) notFound();
    const today = todayKST(), run = liveRun(s, today);
    if (run) return <YearEnd s={s} run={run} today={today} />;
    const last = lastRun(s, today);
    if (!last) notFound();
    return <Ended s={s} year={last.from.slice(0, 4)} today={today} />;
}

const back = "-ml-2 inline-flex min-h-11 items-center gap-1 px-1 text-[14px] font-semibold no-underline";
const wrap = "mx-auto max-w-6xl px-5 sm:px-6";

async function YearEnd({ s, run, today }: { s: Special; run: SpecialRun; today: string }) {
    const groups = yearEndGroups(await cachedPublishedEvents(), run, today);
    const rows = groups.flatMap(g => g.items);
    // 앞머리의 보기는 셋 다 남아 있을 때만 적는다(끝난 행사가 빠지면 사실과 달라진다)
    const examples = [/호두까기/, /송년/, /제야|카운트다운|countdown/i].every(w => rows.some(e => w.test(e.title || "")));
    const notes = withNote(rows, today).map(e => toSpecialCard(e, today));
    const days = `12월 ${+(today > run.from ? today : run.from).slice(8)}일${today < run.to! ? "–31일" : ""}`;
    const list = {
        "@context": "https://schema.org", "@type": "CollectionPage", name: s.title, description: s.description, url: `${SITE_URL}${specialPath(s.slug)}`, inLanguage: "ko-KR",
        mainEntity: { "@type": "ItemList", numberOfItems: rows.length, itemListElement: rows.map((e, i) => ({ "@type": "ListItem", position: i + 1, url: `${SITE_URL}/events/${e.id}`, name: e.title })) },
    };
    return (
        <div className="pb-14">
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ldJson(list) }} />
            <SiteKindCounter kind="special_year_end" />
            <header className="bg-accent text-on-accent">
                <div className={`${wrap} pb-7 pt-1`}>
                    <Link href="/" className={`${back} text-on-accent focus-visible:!outline-on-accent`}><ChevronLeft size={18} aria-hidden />홈</Link>
                    <h1 className="pica-display mt-2.5 text-[35px] leading-[1.24] tracking-[-0.8px] sm:text-[46px]">{s.lines[0]}<br className="sm:hidden" /> {s.lines[1]}</h1>
                    <p className="mt-3.5 max-w-[620px] text-[16px] leading-[1.7] opacity-90">{examples && "호두까기 인형부터 송년음악회, 제야의 카운트다운까지. "}한 해를 보내는 며칠 동안 부산과 김해·창원·진주 곳곳에서 볼 수 있는 행사를 모았어요.</p>
                    <p className="mt-4 text-[13.5px] font-semibold">{days} · <span className="pica-num">{rows.length}</span>건 · 끝난 행사는 빠져요</p>
                    <div className="mt-5 flex flex-wrap gap-2">
                        <SharePill title={s.title} campaign={`special-${s.slug}`} className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-full border-[1.5px] focus-visible:!outline-on-accent border-white/55 px-5 !text-[15px] !font-bold text-on-accent" />
                    </div>
                </div>
            </header>
            <div className={wrap}>
                {notes.length > 0 && (
                    <section className="pt-8" aria-labelledby="ye-note">
                        <h2 id="ye-note" className="pica-display text-[25px] leading-[1.25] tracking-[-0.5px] text-ink">피카도 가고 싶은 행사</h2>
                        <p className="mt-1 text-[13px] text-ink-soft">피카가 추천하는 연말 무대예요.</p>
                        <ul className="-mx-1 mt-3.5 grid list-none grid-cols-1 gap-2.5 p-0 md:grid-cols-2">
                            {notes.map((c, i) => (
                                <li key={c.id}>
                                    <EventLink id={c.id} kind="special_to_event" className="flex h-full gap-3.5 rounded-[18px] bg-card p-3 shadow-[0_1px_4px_rgba(30,26,21,.08)]">
                                        <span className="w-[92px] flex-none"><CardPoster c={c} priority={i < 2} /></span>
                                        <span className="min-w-0">
                                            <span className="pica-display block text-[17px] leading-[1.45]">{c.note}</span>
                                            <span className="mt-2 block truncate text-[13.5px] font-semibold">{c.title}</span>
                                            <span className="mt-0.5 block truncate text-[12.5px] text-ink-soft">{c.period} · {c.place}</span>
                                        </span>
                                    </EventLink>
                                </li>
                            ))}
                        </ul>
                    </section>
                )}
                {rows.length === 0 && (
                    <div className="pt-10">
                        <p className="text-[16px] leading-[1.7] text-ink">지금 보여 드릴 연말 행사가 없어요.</p>
                        <Link href="/" className="mt-5 inline-flex min-h-[46px] items-center rounded-full bg-accent px-6 text-[15px] font-bold text-on-accent no-underline">지금 볼 수 있는 행사 보기</Link>
                    </div>
                )}
                {rows.length > 0 && <YearEndList groups={groups.map(g => ({ key: g.key, title: g.title, note: g.note, cards: g.items.map(e => toSpecialCard(e, today)) }))} />}
                <p className="mt-6 text-[13px] leading-[1.65] text-ink-soft">
                    제목에 크리스마스·송년·제야·호두까기 같은 말이 있는 행사를 날짜순으로 보여 드려요. 돈을 받고 넣거나 위로 올린 행사는 없어요. 가기 전에 공지를 한 번 더 확인해 주세요. 빠진 연말 행사가 있으면 <Link href="/tip" className="font-bold text-accent">제보해 주세요</Link>.
                </p>
            </div>
        </div>
    );
}

function Ended({ s, year, today }: { s: Special; year: string; today: string }) {
    const now = liveSpecials(today);
    return (
        <div className={`${wrap} pb-20 pt-1`}>
            <Link href="/" className={`${back} text-ink-soft`}><ChevronLeft size={18} aria-hidden />홈</Link>
            <h1 className="pica-display mt-4 text-[32px] leading-[1.3] text-ink">{s.title}</h1>
            <p className="mt-3 text-[16px] leading-[1.7] text-ink">{year}년 특집은 끝났어요.</p>
            {now.length > 0 && (
                <section className="mt-9" aria-labelledby="sp-now">
                    <h2 id="sp-now" className="pica-display text-[22px] text-ink">지금 하는 특집</h2>
                    <ul className="m-0 mt-3 grid list-none gap-2.5 p-0">
                        {now.map(n => (
                            <li key={n.slug}><Link href={specialPath(n.slug)} className="flex min-h-[68px] items-center rounded-[20px] bg-card px-5 text-[17px] font-bold text-ink no-underline shadow-[0_1px_4px_rgba(30,26,21,.1)]">{n.title}</Link></li>
                        ))}
                    </ul>
                </section>
            )}
            <Link href="/" className="mt-8 inline-flex min-h-[46px] items-center rounded-full bg-accent px-6 text-[15px] font-bold text-on-accent no-underline">지금 볼 수 있는 행사 보기</Link>
        </div>
    );
}
