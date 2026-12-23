"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { kakaoFirst } from "@/lib/inApp";
import { LOGIN_NUDGE, loginSmallText, safeNext } from "@/lib/loginFlow";
import { isAutomated, sendTrack } from "@/lib/track";
import {
    NUDGE_SCREENS_KEY, NUDGE_SNOOZE_KEY, NUDGE_SNOOZE_MS, nudgeAdvance, nudgeShouldShow, readNudgeScreens, type NudgeCount,
} from "@/lib/usageRules";
import { LegalLinks } from "./LegalLinks";

/**
 * 로그인 권유 창 (2026-12-23 운영자 확정 «가급적 로그인을 유도하고»).
 * 로그인 안 한 사람이 두 화면까지는 그대로 보고, 세 번째 화면으로 갈 때 아래에서 올라오는 창을 한 번 띄운다.
 *   - 닫을 수 있다(«그냥 볼게요», Esc, 바깥 누름). 한 번 띄우면 14일 쉰다(이 기기 localStorage)
 *   - 로그인하면 보려던 세 번째 화면으로 돌아온다(lib/loginFlow safeNext → /auth/callback?next=)
 *   - 화면 수는 이 창 안에서만 센다(sessionStorage). 서버로 보내지 않는다
 *   - 협약·설문·로그인·가입·약관·관리자 화면은 세지도 띄우지도 않는다(lib/usageRules nudgeExcluded). 검색 로봇·자동 브라우저에는 띄우지 않는다
 *   - 행사 보기를 막지 않는다: 창을 닫으면 그 화면을 그대로 본다
 *   - 앱 안 브라우저(인스타·카톡 등, lib/inApp kakaoFirst)는 구글 로그인을 거절당할 수 있어 구글 버튼을 뺀다
 * «보임·카카오 누름·구글 누름·닫음»은 사람과 잇지 않는 날짜별 숫자로만 센다(count_login_prompt, lib/track).
 */
const KAKAO_ENABLED = process.env.NEXT_PUBLIC_KAKAO_LOGIN !== "off";

type Provider = "google" | "kakao";

function readSnooze(): number {
    try { return Number(localStorage.getItem(NUDGE_SNOOZE_KEY) || 0) || 0; } catch { return 0; }
}

export function LoginNudge() {
    const pathname = usePathname() || "/";
    const [open, setOpen] = useState(false);
    const [kakaoOnly, setKakaoOnly] = useState(false);
    const [pending, setPending] = useState<Provider | null>(null);
    const [error, setError] = useState<string | null>(null);
    const sheet = useRef<HTMLDivElement>(null);
    const back = useRef<HTMLElement | null>(null);

    useEffect(() => {
        // 브라우저 정보(UA)는 그린 뒤에만 안다
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setKakaoOnly(KAKAO_ENABLED && kakaoFirst(navigator.userAgent));
        // 다른 탭에서 로그인하면 창을 닫는다
        const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => { if (s) setOpen(false); });
        return () => sub.subscription.unsubscribe();
    }, []);

    // 화면이 바뀔 때마다 센다. 로그인 상태는 이 기기 저장소에서 바로 읽으므로 기다려서 판단한다
    useEffect(() => {
        if (isAutomated()) return;
        let screens;
        try { screens = nudgeAdvance(readNudgeScreens(sessionStorage.getItem(NUDGE_SCREENS_KEY)), pathname); sessionStorage.setItem(NUDGE_SCREENS_KEY, JSON.stringify(screens)); }
        catch { return; }   // 저장소를 못 쓰는 브라우저에는 띄우지 않는다(매번 띄우게 될 수 있어서)
        const s = screens;
        let cancelled = false;
        void supabase.auth.getSession().then(({ data }) => {
            if (cancelled) return;
            const now = Date.now();
            if (!nudgeShouldShow(s, pathname, readSnooze(), now, !!data.session)) return;
            try { localStorage.setItem(NUDGE_SNOOZE_KEY, String(now + NUDGE_SNOOZE_MS)); } catch { return; }
            back.current = document.activeElement as HTMLElement | null;
            setOpen(true);
            sendTrack({ t: "nudge", k: "shown" });
        }, () => undefined);
        return () => { cancelled = true; };
    }, [pathname]);

    const close = (count: NudgeCount | null) => {
        if (count) sendTrack({ t: "nudge", k: count });
        setOpen(false);
        back.current?.focus?.();
    };

    // Esc = 그냥 볼게요, Tab 은 창 안에서만 돈다, 열린 동안 뒤 화면이 굴러가지 않게
    useEffect(() => {
        if (!open) return;
        const root = sheet.current;
        const items = () => Array.from(root?.querySelectorAll<HTMLElement>("button:not([disabled]), a[href]") ?? []);
        items()[0]?.focus();
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") { e.preventDefault(); close("close"); return; }
            if (e.key !== "Tab") return;
            const list = items();
            if (!list.length) return;
            const first = list[0], last = list[list.length - 1];
            if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
            else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
            else if (!root?.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
        };
        window.addEventListener("keydown", onKey);
        const prev = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
    }, [open]);

    const signIn = async (provider: Provider) => {
        sendTrack({ t: "nudge", k: provider });
        setPending(provider);
        setError(null);
        // 보려던 이 화면(세 번째 화면)으로 돌아온다. 같은 사이트 안 경로만(safeNext)
        const next = safeNext(`${window.location.pathname}${window.location.search}`);
        const { error } = await supabase.auth.signInWithOAuth({
            provider,
            options: { redirectTo: `${window.location.origin}/auth/callback${next && next !== "/" ? `?next=${encodeURIComponent(next)}` : ""}` },
        });
        if (error) {
            setError(`${provider === "google" ? "구글" : "카카오"} 로그인을 시작하지 못했어요: ${error.message}`);
            setPending(null);
        }
    };

    if (!open) return null;
    const showKakao = KAKAO_ENABLED;
    const showGoogle = !kakaoOnly;

    return (
        <div className="fixed inset-0 z-[1100] flex items-end justify-center bg-black/40 sm:items-center" onClick={() => close("close")}>
            <div ref={sheet} role="dialog" aria-modal="true" aria-labelledby="login-nudge-title" aria-describedby="login-nudge-body"
                onClick={e => e.stopPropagation()}
                className="w-full max-w-[440px] rounded-t-[20px] bg-paper px-5 pt-6 pb-[calc(20px+env(safe-area-inset-bottom))] sm:rounded-[20px]">
                <h2 id="login-nudge-title" className="pica-display text-[24px] leading-tight text-ink">{LOGIN_NUDGE.title}</h2>
                <p id="login-nudge-body" className="mt-2 text-[15px] text-ink-soft">{LOGIN_NUDGE.body}</p>
                <div className="mt-5 space-y-3">
                    {showKakao && (
                        <button type="button" onClick={() => signIn("kakao")} disabled={pending !== null}
                            className="flex h-14 w-full items-center justify-center gap-3 rounded-full bg-[#FEE500] text-[16px] font-bold text-[#191919] transition-all hover:brightness-95 disabled:opacity-50">
                            <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
                                <path fill="#191919" d="M12 3C6.5 3 2 6.5 2 10.8c0 2.8 1.9 5.2 4.7 6.6l-1 3.6c-.1.3.3.6.6.4l4.2-2.8c.5.1 1 .1 1.5.1 5.5 0 10-3.5 10-7.8S17.5 3 12 3z" />
                            </svg>
                            {pending === "kakao" ? "카카오로 이동 중..." : "카카오로 계속하기"}
                        </button>
                    )}
                    {showGoogle && (
                        <button type="button" onClick={() => signIn("google")} disabled={pending !== null}
                            className="flex h-14 w-full items-center justify-center gap-3 rounded-full border border-neutral-200 bg-white text-[16px] font-bold text-neutral-800 transition-all hover:bg-neutral-50 disabled:opacity-50">
                            <svg className="h-5 w-5" viewBox="0 0 48 48" aria-hidden="true">
                                <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.3 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
                                <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
                                <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.3 0-9.7-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
                                <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
                            </svg>
                            {pending === "google" ? "구글로 이동 중..." : "구글로 계속하기"}
                        </button>
                    )}
                    <button type="button" onClick={() => close("close")}
                        className="h-12 w-full rounded-full text-[15px] font-bold text-ink-soft underline-offset-4 hover:text-ink hover:underline">
                        {LOGIN_NUDGE.later}
                    </button>
                </div>
                {error && <p className="mt-2 text-[14px] font-bold text-red-600">{error}</p>}
                <p className="mt-3 text-center text-[13px] text-ink-soft">
                    {loginSmallText(!showKakao ? "google" : showGoogle ? "both" : "kakao")}
                </p>
                <div className="mt-2"><LegalLinks /></div>
            </div>
        </div>
    );
}
