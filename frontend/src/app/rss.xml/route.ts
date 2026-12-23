import { supabase } from "@/lib/supabase";
import { SITE_URL } from "@/lib/site";
import { todayKST } from "@/lib/utils";
import { seoDescription } from "@/lib/eventSeo";
import { maskPersonalPhones } from "@/lib/privacy";
import { posterSrc } from "@/lib/posters";

// RSS 2.0 — 최근 공개된 행사 50건(끝나지 않은 것). 네이버 서치어드바이저·구글이 새 글을 빨리 알도록
// (2026-12-08 운영자 «피카뉴스, 네이버도 최적화해» — 네이버 웹 검색에 picka.news 문서가 0건이었다)
export const revalidate = 3600;

const esc = (s: string) => s.replace(/[<>&'"]/g, c => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" }[c] as string));

export async function GET() {
    const { data } = await supabase
        .from("events")
        .select("id, title, venue, region, category, event_date_start, event_date_end, published_at, price_info, description, poster_image_url, poster_placeholder")
        .eq("status", "PUBLISHED")
        .gte("event_date_end", todayKST())
        .not("published_at", "is", null)
        .order("published_at", { ascending: false })
        .limit(50);
    const items = (data ?? []).map(e => {
        const link = `${SITE_URL}/events/${e.id}`;
        // 12/23 네이버 색인 1쪽: 설명이 31자쯤(기간·장소·분야)뿐이었다 → 기간·장소·관람료 + 소개 글(전화번호 가림, 상세 화면의 검색 설명과 같은 것), 포스터
        const line = [e.category, seoDescription({ ...e, title: e.title || "" }, s => maskPersonalPhones(s) || "")].filter(Boolean).join(" · ");
        const poster = e.poster_image_url && !e.poster_placeholder ? posterSrc(e.poster_image_url) : "";
        const img = poster ? `<enclosure url="${esc(poster.startsWith("http") ? poster : `${SITE_URL}${poster}`)}" type="image/${/\.png(\?|$)/i.test(poster) ? "png" : /\.webp(\?|$)/i.test(poster) ? "webp" : "jpeg"}" length="0"/>` : "";
        return `<item><title>${esc(e.title || "")}</title><link>${link}</link><guid isPermaLink="true">${link}</guid>` +
            `<description>${esc(line)}</description>${img}<pubDate>${new Date(e.published_at as string).toUTCString()}</pubDate></item>`;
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
