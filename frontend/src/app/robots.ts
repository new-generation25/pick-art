import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

// 2026-12-17 운영자 «1~4 진행»(Supabase 전송량 한도): 검색 로봇이 홈·지역 화면의 필터 조합 주소(?category=…&date=… 등)를
// 끝없이 돌며 매번 서버가 DB 를 읽게 만들지 않도록, 물음표가 붙은 주소는 로봇이 돌지 않게 한다(기본 주소는 그대로 열림).
// 검색 노출에 도움이 없고 페이지·그림을 대량으로 긁는 수집 로봇은 막는다.
const SCRAPERS = ["AhrefsBot", "SemrushBot", "MJ12bot", "DotBot", "Bytespider", "ExaSearchBot", "ExaSearchBot-Images"];

export default function robots(): MetadataRoute.Robots {
    return {
        rules: [
            // /venue-survey: 공간 안내 설문(specs/033). 링크를 받은 공간만 들어오는 화면이라 로봇이 돌지 않게 한다
            { userAgent: "*", allow: "/", disallow: ["/admin", "/api", "/settings", "/me", "/welcome", "/auth", "/venue-survey", "/*?*"] },
            { userAgent: SCRAPERS, disallow: "/" },
        ],
        sitemap: `${SITE_URL}/sitemap.xml`,
    };
}
