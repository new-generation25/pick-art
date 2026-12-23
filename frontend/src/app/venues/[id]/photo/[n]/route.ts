// 공간 페이지 사진 주소 /venues/<id>/photo/<n> (2026-12-23). 사진은 비공개 저장소(venue-survey-photos)에 있어,
// 부를 때마다 그 자리에서 1시간짜리 서명 주소를 만들어 넘겨준다(302). 페이지에 서명 주소를 그대로 넣으면 캐시된 페이지가
// 서명이 끝난 뒤에도 보일 수 있어서다. 사용 동의(photo_consent)가 있는 사진만 — cachedVenueProfile 이 고른 목록 안에서만 연다.
// 넘겨주기 응답은 30분까지 캐시(서명 1시간보다 짧게)해서 같은 사진을 볼 때마다 서명을 새로 만들지 않는다.
import { cachedVenueProfile } from "@/lib/publicCache";
import { signVenuePhoto } from "@/lib/venueProfileServer";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string; n: string }> }) {
    const { id, n } = await params;
    const i = /^\d{1,2}$/.test(n) ? Number(n) : -1;
    const profile = i >= 0 ? await cachedVenueProfile(id) : null;
    const path = profile?.photoPaths[i];
    if (!path) return new Response("Not found", { status: 404 });
    const url = await signVenuePhoto(path, 3600);
    if (!url) return new Response("Not available", { status: 503, headers: { "Cache-Control": "no-store" } });
    return new Response(null, { status: 302, headers: { Location: url, "Cache-Control": "public, max-age=600, s-maxage=1800" } });
}
