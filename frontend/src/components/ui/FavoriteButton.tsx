"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Heart } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { localStore, loginHref, saveAfterLogin, takeAfterLogin } from "@/lib/loginFlow";
import { SavedNudge } from "./SavedNudge";

/**
 * 찜 (specs/008). 로그인 회원만. 로그아웃이면 로그인 뒤 이 행사로 돌아온다.
 * 로그인 전에 눌렀으면 «로그인 뒤 할 일»을 이 기기에 10분만 적어 두고, 돌아와 로그인된 것을 확인하면 한 번만 찜한다
 * (2026-12-23 «로그인에서 놓치는 다섯 곳» ①, 규칙은 lib/loginFlow). 주소 표시(?fav=1)로 하지 않는다.
 */
export function FavoriteButton({ eventId }: { eventId: string }) {
    const router = useRouter();
    const [userId, setUserId] = useState<string | null | undefined>(undefined);
    const [saved, setSaved] = useState(false);
    const [busy, setBusy] = useState(false);
    const [nudge, setNudge] = useState(false);

    useEffect(() => {
        (async () => {
            const { data: { session } } = await supabase.auth.getSession();
            const uid = session?.user?.id ?? null;
            setUserId(uid);
            if (!uid) return;
            const { data } = await supabase.from("favorites").select("event_id").eq("event_id", eventId).maybeSingle();
            let on = !!data;
            // 로그인 전에 이 행사 찜을 누르고 왔으면: 이미 찜했으면 그대로, 아니면 한 번만 저장(꺼낼 때 지우므로 새로 고침해도 다시 하지 않는다)
            if (takeAfterLogin(localStore(), "fav", eventId, Date.now())) {
                if (!on) {
                    const { error } = await supabase.from("favorites").insert({ event_id: eventId });
                    on = !error || error.code === "23505";   // 23505: 다른 탭에서 먼저 저장됨
                }
                if (on) setNudge(true);
            }
            setSaved(on);
        })();
    }, [eventId]);

    const toggle = async () => {
        if (!userId) {
            saveAfterLogin(localStore(), "fav", eventId, Date.now());
            router.push(loginHref(window.location.pathname + window.location.search, "fav"));
            return;
        }
        setBusy(true);
        const { error } = saved
            ? await supabase.from("favorites").delete().eq("event_id", eventId).eq("user_id", userId)
            : await supabase.from("favorites").insert({ event_id: eventId });
        if (!error) setSaved(!saved);
        setBusy(false);
    };

    return (
        <>
        <button
            type="button"
            onClick={toggle}
            disabled={busy || userId === undefined}
            aria-pressed={saved}
            aria-label={saved ? "찜 풀기" : "찜하기"}
            title={saved ? "찜 풀기" : "찜하기"}
            className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-line bg-card text-ink transition-colors hover:bg-soft disabled:opacity-50"
        >
            <Heart className="h-5 w-5" fill={saved ? "currentColor" : "none"} aria-hidden />
        </button>
        {nudge && <SavedNudge kind="fav" onClose={() => setNudge(false)} />}
        </>
    );
}
