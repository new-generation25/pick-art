"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Heart } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { localStore, loginHref, saveAfterLogin, takeAfterLogin } from "@/lib/loginFlow";
import { SavedNudge } from "./SavedNudge";

/**
 * 장소 찜 (specs/018, 운영자 11/27 «행사가 열리는 장소에 대한 좋아요도 가능, 다음에도 그 장소에서 행사가 생기면 알림»).
 * 행사 찜(FavoriteButton)과 따로 venue_follows 에 둔다. 로그인 회원만. 알림은 휴대폰 알림을 켠 기기로 간다.
 * icon: 행사 상세의 버튼 줄처럼 좁은 곳에서는 아이콘 버튼으로 · wide: 우표첩의 큰 «알림 받기» 단추(specs/035)
 * 로그인 전에 눌렀으면 돌아와서 한 번만 찜한다(행사 찜과 같은 방식, 2026-12-23 «로그인에서 놓치는 다섯 곳» ①, lib/loginFlow)
 */
export function VenueFollowButton({ venueId, icon = false, wide = false }: { venueId: string; icon?: boolean; wide?: boolean }) {
    const router = useRouter();
    const [userId, setUserId] = useState<string | null | undefined>(undefined);
    const [on, setOn] = useState(false);
    const [busy, setBusy] = useState(false);
    const [nudge, setNudge] = useState(false);

    useEffect(() => {
        (async () => {
            const { data: { session } } = await supabase.auth.getSession();
            const uid = session?.user?.id ?? null;
            setUserId(uid);
            if (!uid) return;
            const mine = supabase.from("venue_follows").select("venue_id");
            // 우표첩(wide)에서는 어느 장소의 우표를 보는지 주소에 남지 않게 내 장소 찜을 다 읽어 견준다(specs/035 FR-011)
            const { data } = wide ? await mine.eq("user_id", uid) : await mine.eq("venue_id", venueId);
            let followed = !!data?.some(v => v.venue_id === venueId);
            if (takeAfterLogin(localStore(), "venue", venueId, Date.now())) {
                if (!followed) {
                    const { error } = await supabase.from("venue_follows").insert({ venue_id: venueId });
                    followed = !error || error.code === "23505";   // 23505: 다른 탭에서 먼저 저장됨
                }
                if (followed) setNudge(true);
            }
            setOn(followed);
        })();
    }, [venueId, wide]);

    const toggle = async () => {
        if (!userId) {
            saveAfterLogin(localStore(), "venue", venueId, Date.now());
            router.push(loginHref(window.location.pathname + window.location.search, "venue"));
            return;
        }
        setBusy(true);
        const { error } = on
            ? await supabase.from("venue_follows").delete().eq("venue_id", venueId).eq("user_id", userId)
            : await supabase.from("venue_follows").insert({ venue_id: venueId });
        if (!error) setOn(!on);
        setBusy(false);
    };

    const label = on ? "장소 찜 풀기" : "이 장소 찜하기(새 행사가 생기면 알림)";
    return (
        <>
        <button type="button" onClick={toggle} disabled={busy || userId === undefined} aria-pressed={on} aria-label={wide ? undefined : label} title={label}
            className={wide
                ? `flex min-h-[50px] w-full items-center justify-center gap-2 rounded-full px-5 !text-[16px] !font-bold disabled:opacity-50 ${on ? "bg-accent-soft text-accent" : "bg-accent text-on-accent"}`
                : icon
                ? `inline-flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-full text-ink shadow-[0_0_0_1px_var(--pk-line)] transition-colors disabled:opacity-50 ${on ? "bg-accent-soft text-accent" : "bg-card hover:bg-soft"}`
                : `flex h-[46px] flex-1 items-center justify-center gap-1.5 rounded-full text-[15px] font-bold shadow-[0_0_0_1px_var(--pk-line)] transition-colors disabled:opacity-50 ${on ? "bg-accent-soft text-accent" : "bg-card text-ink hover:bg-soft"}`}>
            {!wide && <Heart className="h-[18px] w-[18px]" fill={on ? "currentColor" : "none"} aria-hidden />}
            {wide ? (on ? "알림 받는 중" : "알림 받기") : !icon && (on ? "찜한 장소" : "장소 찜")}
        </button>
        {nudge && <SavedNudge kind="venue" onClose={() => setNudge(false)} />}
        </>
    );
}
