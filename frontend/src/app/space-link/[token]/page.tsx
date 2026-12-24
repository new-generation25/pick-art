import type { Metadata } from "next";
import { SpaceLinkUse } from "@/components/space-edit/SpaceLinkUse";

/** 공간 확인 링크 /space-link/<토큰> (specs/036). 토큰은 DB 에 해시로만 있다. 검색·다른 사이트로 주소가 나가지 않게 한다 */
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "공간 확인 링크 | 피카 pica", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function SpaceLinkPage({ params }: { params: Promise<{ token: string }> }) {
    return <SpaceLinkUse token={(await params).token.slice(0, 100)} />;
}
