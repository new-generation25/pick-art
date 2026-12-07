import { supabase } from "@/lib/supabase";
import { SITE_URL } from "@/lib/site";
import { todayKST } from "@/lib/utils";

// RSS 2.0 — 최근 공개된 행사 50건(끝나지 않은 것). 네이버 서치어드바이저·구글이 새 글을 빨리 알도록
// (2026-12-08 운영자 «피카뉴스, 네이버도 최적화해» — 네이버 웹 검색에 picka.news 문서가 0건이었다)
export const revalidate = 3600;

const esc = (s: string) => s.replace(/[<>&'"]/g, c => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" }[c] as string));

function when(start: string | null, end: string | null): string {
    const md = (d: string) => `${Number(d.slice(5, 7))}.${Number(d.slice(8, 10))}`;
    if (!start) return "";
    return end && end !== start ? `${md(start)}~${md(end)}` : md(start);
}

export async function GET() {
    const { data } = await supabase
        .from("events")
        .select("id, title, venue, region, category, event_date_start, event_date_end, published_at")
        .eq("status", "PUBLISHED")
        .gte("event_date_end", todayKST())
        .not("published_at", "is", null)
        .order("published_at", { ascending: false })
        .limit(50);
    const items = (data ?? []).map(e => {
        const link = `${SITE_URL}/events/${e.id}`;
        const line = [when(e.event_date_start, e.event_date_end), e.venue || e.region, e.category].filter(Boolean).join(" · ");
        return `<item><title>${esc(e.title || "")}</title><link>${link}</link><guid isPermaLink="true">${link}</guid>` +
            `<description>${esc(line)}</description><pubDate>${new Date(e.published_at as string).toUTCString()}</pubDate></item>`;
    }).join("\n");
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>
<title>피카 pica | 가까운 공연·전시·축제</title>
<link>${SITE_URL}</link>
<atom:link href="${SITE_URL}/rss.xml" rel="self" type="application/rss+xml"/>
<description>이번 주 가까운 곳에서 열리는 공연·전시·축제를 공식 출처로 확인해 날짜순으로 알려 드립니다.</description>
<language>ko</language>
${items}
</channel></rss>`;
    return new Response(xml, { headers: { "Content-Type": "application/rss+xml; charset=utf-8" } });
}
