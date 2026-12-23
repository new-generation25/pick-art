"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { rememberMyRegion } from "@/lib/myRegionCookie";
import { GN_REGIONS, regionFromPath, regionList } from "@/lib/regions";
import { CATEGORIES } from "@/lib/categories";
import { loginHref, nextFromSearch, nextPlace } from "@/lib/loginFlow";
import { LegalLinks } from "@/components/ui/LegalLinks";

// 구글·카카오 첫 로그인 직후의 가입 화면 — 한 화면 (2026-12-23 «로그인에서 놓치는 다섯 곳» ③. 예전: 지역 → 관심 분야 → 닉네임 3단계).
// 지역만 고르면 바로 «시작하기». 보던 지역(돌아갈 주소의 지역 필터, 보던 행사·장소의 지역)이 있으면 미리 골라 둔다.
// 닉네임은 구글·카카오 실명이 그대로 공개되지 않도록 자동 이름으로 저장한다(내 정보에서 바꿀 수 있다).
// 관심 분야는 골라도 되고 비워도 된다 — 비면 홈은 원래 순서 그대로다(FeedSections). 내 정보에서도 고를 수 있다.
// profiles 칸(nickname·region·auto_region·interests·updated_at)과 저장 방식(upsert)은 예전 그대로다.

/** 자동 닉네임(내 정보 화면과 같은 규칙) */
const autoNickname = (userId: string) => `픽아트회원${userId.slice(0, 4)}`;

/** 돌아갈 주소에서 «보던 지역». 지역 목록에 있는 이름만 */
async function regionHint(next: string | null): Promise<string | null> {
    const place = nextPlace(next);
    const fromPath = regionFromPath(place.pathname).region;
    if (fromPath && GN_REGIONS.includes(fromPath)) return fromPath;
    const fromParam = regionList(place.regionParam);
    if (fromParam.length === 1) return fromParam[0];
    if (place.eventId) {
        const { data } = await supabase.from("events").select("region").eq("id", place.eventId).maybeSingle();
        if (data?.region && GN_REGIONS.includes(data.region)) return data.region;
    }
    if (place.venueId) {
        const { data } = await supabase.from("public_venues").select("region").eq("id", place.venueId).maybeSingle();
        if (data?.region && GN_REGIONS.includes(data.region)) return data.region;
    }
    return null;
}

export default function WelcomePage() {
    const router = useRouter();
    const [userId, setUserId] = useState<string | null>(null);
    const [region, setRegion] = useState("");
    const [autoRegion, setAutoRegion] = useState(true);
    const [interests, setInterests] = useState<string[]>([]);
    const [interestsOpen, setInterestsOpen] = useState(false);
    const [nickname, setNickname] = useState("");
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        (async () => {
            const next = nextFromSearch(window.location.search);
            const { data: { session } } = await supabase.auth.getSession();
            if (!session?.user) {
                // 세션이 없으면 로그인부터. 돌아갈 곳(next)은 버리지 않는다
                router.replace(loginHref(next));
                return;
            }
            const { data: profile } = await supabase.from("profiles").select("*").eq("id", session.user.id).maybeSingle();
            const hint = profile?.region ? null : await regionHint(next).catch(() => null);
            setRegion(profile?.region || hint || "");
            setAutoRegion(profile?.auto_region ?? true);
            const picked = (profile?.interests || []).filter((i: string) => CATEGORIES.includes(i));
            setInterests(picked);
            setInterestsOpen(picked.length > 0);
            setNickname(profile?.nickname || autoNickname(session.user.id));
            setUserId(session.user.id);
        })();
    }, [router]);

    const save = async () => {
        if (!userId || !region) return;
        setSaving(true);
        setError(null);
        const { error } = await supabase.from("profiles").upsert({
            id: userId,
            nickname: nickname.trim() || autoNickname(userId),
            region,
            auto_region: autoRegion,
            interests,
            updated_at: new Date().toISOString(),
        }, { onConflict: "id" });
        if (error) {
            setError(`저장하지 못했어요: ${error.message}`);
            setSaving(false);
            return;
        }
        rememberMyRegion(autoRegion && GN_REGIONS.includes(region) ? region : null);   // 홈이 처음부터 이 설정대로 열리게
        // 로그인 전에 하던 곳(?next=, 같은 사이트 경로만)으로 돌아간다 — 보던 행사(찜), 지역 화면(알림), 협약 신청 양식(/partners#join), 제보(/tip)
        router.replace(nextFromSearch(window.location.search) || "/");
    };

    const toggleInterest = (c: string) =>
        setInterests(interests.includes(c) ? interests.filter(i => i !== c) : [...interests, c]);

    if (!userId) {
        return <main className="flex min-h-[60vh] items-center justify-center"><p className="font-bold text-ink-soft">불러오는 중...</p></main>;
    }

    return (
        <main className="mx-auto max-w-xl px-4 py-10 sm:py-16">
            <p className="text-[14px] font-bold text-accent">가입</p>
            <h1 className="mt-2 pica-display text-[30px] leading-tight text-ink">어느 지역 행사를 먼저 볼까요?</h1>
            <p className="mt-2 text-[15px] text-ink-soft">사는 곳이나 자주 가는 곳을 골라 주세요. 내 정보에서 언제든 바꿀 수 있어요.</p>

            <div className="pica-chiprow mt-5 flex-wrap" role="group" aria-label="지역">
                {[...GN_REGIONS, "기타"].map(r => (
                    <button key={r} type="button" className="pica-chip" aria-pressed={region === r} onClick={() => setRegion(r)}>{r}</button>
                ))}
            </div>
            <label className="mt-5 flex items-start gap-2 text-[14px] text-ink">
                <input type="checkbox" className="mt-0.5 h-4 w-4" checked={autoRegion} onChange={e => setAutoRegion(e.target.checked)} />
                <span><b>내 지역 자동 적용</b><span className="block text-[13px] text-ink-soft">홈에 들어오면 이 지역 행사부터 보여 줘요. 홈에서 언제든 전체로 바꿀 수 있어요.</span></span>
            </label>

            {/* 관심 분야: 골라도 되고 비워도 된다. 이미 고른 것이 있으면 펼쳐 둔다 */}
            <details className="mt-6 border-t border-line pt-4" open={interestsOpen} onToggle={e => setInterestsOpen(e.currentTarget.open)}>
                <summary className="cursor-pointer text-[15px] font-bold text-ink">관심 분야도 고르기 <span className="font-medium text-ink-soft">(선택)</span></summary>
                <p className="mt-2 text-[14px] text-ink-soft">고른 분야를 같은 날짜 안에서 먼저 보여 줘요. 비워 두어도 돼요.</p>
                <div className="pica-chiprow mt-3 flex-wrap" role="group" aria-label="관심 분야">
                    {CATEGORIES.map(c => (
                        <button key={c} type="button" className="pica-chip" aria-pressed={interests.includes(c)} onClick={() => toggleInterest(c)}>{c}</button>
                    ))}
                </div>
            </details>

            <p className="mt-6 text-[14px] text-ink-soft">
                다른 사람에게는 <b className="text-ink">{nickname}</b>(으)로 보여요. 구글·카카오 실명 대신 쓰는 이름이고, 내 정보에서 바꿀 수 있어요.
            </p>

            {error && <p className="mt-4 text-[14px] font-bold text-red-600">{error}</p>}

            <button
                type="button"
                disabled={!region || saving}
                onClick={save}
                className="mt-6 w-full rounded-full bg-ink px-5 py-3 text-[16px] font-bold text-paper disabled:opacity-40"
            >
                {saving ? "저장 중..." : region ? "시작하기" : "지역을 골라 주세요"}
            </button>
            <div className="mt-4"><LegalLinks /></div>
        </main>
    );
}
