import { SITE_URL } from "@/lib/site";

/**
 * 홈의 구조화 데이터(JSON-LD). 검색엔진이 «피카»·«pica»·«피카뉴스»를 같은 사이트로 이어 보게 한다.
 * 2026-12-08 운영자 «피카뉴스, 네이버도 최적화해» — 구글에서 «피카뉴스» 노출이 없고 네이버 웹 검색에 문서가 0건이었다.
 * «피카뉴스»는 화면 브랜드명이 아니라 검색용 별칭이다(BRAND_GUIDE 1절 «이름 표기»: 화면 이름은 피카·pica).
 */
const ALT_NAMES = ["pica", "피카뉴스", "picka.news", "픽아트"];

export function homeJsonLd() {
    return [
        {
            "@context": "https://schema.org",
            "@type": "WebSite",
            name: "피카",
            alternateName: ALT_NAMES,
            url: SITE_URL,
            inLanguage: "ko-KR",
        },
        {
            "@context": "https://schema.org",
            "@type": "Organization",
            name: "피카",
            alternateName: ALT_NAMES,
            url: SITE_URL,
            logo: `${SITE_URL}/icons/icon-512.png`,
            sameAs: ["https://www.instagram.com/picka.news/"],
        },
    ];
}

/** <script type="application/ld+json"> 안에 넣을 문자열. «</script>» 가 섞여도 닫히지 않게 < 를 바꾼다 */
export function ldJson(data: unknown): string {
    return JSON.stringify(data).replace(/</g, "\\u003c");
}
