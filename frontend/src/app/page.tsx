import { permanentRedirect, redirect } from "next/navigation";
import { cookies } from "next/headers";
import { HomeFeed, type HomeParams } from "@/components/HomeFeed";
import { GN_REGIONS, regionPath } from "@/lib/regions";
import { MY_REGION_COOKIE } from "@/lib/myRegionCookie";
import { homeJsonLd, ldJson } from "@/lib/jsonLd";

interface HomeProps {
  searchParams: Promise<HomeParams>;
}

export default async function Home({ searchParams }: HomeProps) {
  const params = await searchParams;
  const rest = () => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (k !== "region" && typeof v === "string") q.set(k, v);
    const s = q.toString();
    return s ? `?${s}` : "";
  };
  // 지역을 고른 주소(/?region=김해)는 지역 고정 주소(/region/김해)로 넘긴다. 다른 조건은 그대로 붙인다.
  // '전체'(자동 지역 적용을 끈 선택)는 홈에 남는다
  if (params.region && GN_REGIONS.includes(params.region)) permanentRedirect(`${regionPath(params.region)}${rest()}`);
  // «내 지역 먼저 보기»가 켜진 로그인 사용자(쿠키, lib/myRegionCookie.ts): 지역을 고르지 않았으면 처음부터 그 지역 주소로.
  // 전체 목록을 먼저 그렸다가 브라우저에서 옮기지 않는다(운영자 2026-11-30). 사용자마다 다른 값이라 임시 이동(307)
  if (!params.region) {
    let mine = "";
    try { mine = decodeURIComponent((await cookies()).get(MY_REGION_COOKIE)?.value || ""); } catch { /* 깨진 값은 무시 */ }
    if (GN_REGIONS.includes(mine)) redirect(`${regionPath(mine)}${rest()}`);
  }
  return (
    <>
      {/* 검색엔진용 이름·별칭(lib/jsonLd.ts). 화면에는 보이지 않는다 */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ldJson(homeJsonLd()) }} />
      <HomeFeed params={params} />
    </>
  );
}
