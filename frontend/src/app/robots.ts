import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

// 2026-12-17 운영자 «1~4 진행»(Supabase 전송량 한도): 검색 로봇이 홈·지역 화면의 필터 조합 주소(?category=…&date=… 등)를
// 끝없이 돌며 매번 서버가 DB 를 읽게 만들지 않도록, 물음표가 붙은 주소는 로봇이 돌지 않게 한다(기본 주소는 그대로 열림).
// 검색 노출에 도움이 없고 페이지·그림을 대량으로 긁는 수집 로봇은 막는다.
const SCRAPERS = ["AhrefsBot", "SemrushBot", "MJ12bot", "DotBot", "Bytespider", "ExaSearchBot", "ExaSearchBot-Images"];

const OPEN = { allow: ["/", "/_next/static/", "/_next/image"], disallow: ["/admin", "/api", "/settings", "/me", "/welcome", "/auth", "/venue-survey", "/venues/*/edit", "/*?*"] };

// 12/26: 페이스북에 붙인 주소의 미리보기 그림·제목을 읽는 로봇. 공유 단추와 SNS 주소에는 ?utm_… 이 붙는데 «/*?*» 에 막혀 그림이 안 나왔다.
// 사람이 붙인 주소만 읽으므로 이 로봇에게만 물음표 주소를 연다. 이름이 따로 있는 로봇은 * 규칙을 따르지 않아 나머지 막기를 그대로 옮긴다
const LINK_PREVIEW = { ...OPEN, disallow: OPEN.disallow.filter(p => p !== "/*?*") };

export default function robots(): MetadataRoute.Robots {
    return {
        rules: [
            // /venue-survey: 공간 안내 설문(specs/033). 링크를 받은 공간만 들어오는 화면이라 로봇이 돌지 않게 한다
            // 12/23: 화면 파일(JS·CSS)에 ?dpl=… 이 붙어 «/*?*» 에 같이 막혔다 — 구글은 더 긴 규칙이 이기므로 /_next/static/·/_next/image 를 열어 준다(필터 주소 막기는 그대로)
            { userAgent: "*", ...OPEN },
            // 네이버 로봇(Yeti)도 같은 규칙 — 서치어드바이저 검증 화면에서 바로 보이게 따로 적는다(12/23)
            { userAgent: "Yeti", ...OPEN },
            { userAgent: "facebookexternalhit", ...LINK_PREVIEW },
            { userAgent: SCRAPERS, disallow: "/" },
        ],
        sitemap: `${SITE_URL}/sitemap.xml`,
    };
}
