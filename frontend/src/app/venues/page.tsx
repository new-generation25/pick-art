import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { SpaceCard } from "@/components/venue/SpaceCard";
import { DEFAULT_OG_IMAGE } from "@/lib/site";
import { readArea, spaceGroups, type Space } from "@/lib/spaceList";
import { loadSpaces } from "@/lib/spaceListServer";

/**
 * 공간 목록 /venues (2026-12-24 운영자 «설문에 응답한 공간 페이지는 어디서 확인해? … 사용자 입장에서는?», «만들어 줘»).
 * 직접 알려 준 공간은 예정된 행사가 없어도 보이고, 그 아래에 행사가 열리는 공간. 순위가 아니라 가나다순.
 */
export const dynamic = "force-dynamic";   // 자료는 1시간 캐시(lib/spaceListServer). 화면을 굳히면 읽지 못한 순간의 빈 화면이 1시간 남는다

const title = "공간 목록 | 피카 pica";
const description = "공연·전시가 열리는 작은 공연장, 갤러리, 책방. 찾아가는 길과 처음 오시는 분께 하는 말, 다가오는 행사를 볼 수 있어요.";
export const metadata: Metadata = {
    title, description, alternates: { canonical: "/venues" },
    openGraph: { title, description, url: "/venues", type: "website", siteName: "피카 pica", locale: "ko_KR", images: [DEFAULT_OG_IMAGE.url] },
};

export default async function VenuesPage({ searchParams }: { searchParams: Promise<{ area?: string }> }) {
    const area = readArea((await searchParams).area);
    const spaces = await loadSpaces();
    const g = spaces && spaceGroups(spaces, area);
    return (
        <main className="mx-auto min-h-screen max-w-6xl px-4 pb-16 sm:px-6">
            <Link href="/" className="-ml-2 inline-flex h-11 items-center gap-1 rounded-full px-2 text-[14px] font-semibold text-ink-soft hover:text-ink"><ArrowLeft size={16} aria-hidden /> 홈으로</Link>
            <h1 className="pica-display text-[30px] leading-tight text-ink">공간</h1>
            <p className="mt-1 text-[14px] text-ink-soft">공연과 전시가 열리는 곳이에요. 누르면 찾아가는 길과 다가오는 행사를 볼 수 있어요.</p>
            <nav aria-label="지역" className="mt-4 flex gap-2">
                {([[null, "전체"], ["부산", "부산"], ["경남", "경남"]] as const).map(([k, label]) => (
                    <Link key={label} href={k ? `/venues?area=${encodeURIComponent(k)}` : "/venues"} prefetch={false} aria-current={area === k ? "page" : undefined}
                        className={`inline-flex h-10 items-center rounded-full px-4 text-[14px] font-bold no-underline ${area === k ? "bg-accent text-on-accent" : "bg-card text-ink shadow-[0_1px_5px_rgba(30,26,21,0.13)]"}`}>{label}</Link>
                ))}
            </nav>
            {!g ? <p className="py-16 text-center text-[15px] text-ink-soft">공간 목록을 불러오지 못했어요. 잠시 뒤에 다시 열어 주세요.</p> : <>
                <Group id="told" title="직접 알려 준 공간" sub="찾아가는 길, 처음 오시는 분께 하는 말을 공간이 직접 알려 줬어요." rows={g.told} />
                <Group id="hosting" title="행사가 열리는 공간" sub="지금 열리거나 곧 열리는 행사가 있는 곳이에요." rows={g.hosting} />
                {g.told.length + g.hosting.length === 0 && <p className="py-16 text-center text-[15px] text-ink-soft">이 지역에는 아직 보여 드릴 공간이 없어요.</p>}
            </>}
        </main>
    );
}

function Group({ id, title, sub, rows }: { id: string; title: string; sub: string; rows: Space[] }) {
    if (!rows.length) return null;
    return (
        <section aria-labelledby={id} className="pt-8">
            <h2 id={id} className="pica-display text-[23px] leading-tight text-ink">{title} <span className="pica-num text-[20px] font-semibold text-accent">{rows.length}</span></h2>
            <p className="mt-[3px] text-[12.5px] text-ink-soft">{sub}</p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{rows.map(s => <SpaceCard key={s.id} s={s} />)}</div>
        </section>
    );
}
