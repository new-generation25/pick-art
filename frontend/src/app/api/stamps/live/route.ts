// 지금 공개 중인 행사의 번호 앞 8자리를 이어 붙인 글 (specs/035 FR-005). 우표첩이 «포스터를 그려도 되는 행사»를 가릴 때 본다.
// 내 우표의 행사 번호를 물으면 무엇을 봤는지 서버에 남으므로, 누가 부르든 같은 목록 전부를 준다. 숨긴 행사는 들어 있지 않다(익명 조회).
import { cachedLivePrefixes } from "@/lib/publicCache";

export async function GET() {
    try {
        return new Response(await cachedLivePrefixes(), { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=300" } });
    } catch { return new Response(null, { status: 503 }); }
}
