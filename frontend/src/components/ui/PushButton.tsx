"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { BellRing, BellOff } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { disablePush, enablePush, pushState, type PushState } from "@/lib/push";
import { AFTER_LOGIN_PUSH_ID, localStore, loginHref, peekAfterLogin, saveAfterLogin, takeAfterLogin } from "@/lib/loginFlow";

/**
 * «휴대폰 알림 켜기» (specs/018). 찜한 행사 전날 · 금요일 주말 행사 요약을 이 기기로 받는다.
 * 로그인 회원만(찜·내 지역을 알아야 보낼 수 있다). 아이폰은 홈 화면에 추가한 앱에서만 된다.
 * compact: 홈 띠에 칩 모양으로. 아니면 내 정보 화면의 한 줄 버튼
 * 로그아웃 상태의 «로그인하고 알림 받기»는 지금 주소(지역 필터 등 검색 값 포함)를 next 로 넘기고, «로그인 뒤 할 일»을 10분만 적어 둔다.
 * 돌아오면 이 버튼으로 화면을 옮기고 «휴대폰 알림 켜기»를 눈에 띄게 보인다 — 허락 창은 사용자가 눌러야 뜬다
 * (2026-12-23 «로그인에서 놓치는 다섯 곳» ②, 규칙은 lib/loginFlow)
 */
export function PushButton({ compact = false }: { compact?: boolean }) {
    const [state, setState] = useState<PushState>("checking");
    const [loggedIn, setLoggedIn] = useState<boolean | null>(null);
    const [busy, setBusy] = useState(false);
    const [note, setNote] = useState("");
    const [invited, setInvited] = useState(false);
    const pathname = usePathname() || "/";
    const router = useRouter();
    const box = useRef<HTMLButtonElement | null>(null);

    useEffect(() => {
        (async () => {
            const { data: { session } } = await supabase.auth.getSession();
            setLoggedIn(!!session?.user);
            // «로그인하고 알림 받기»를 누르고 로그인해 돌아왔으면 안내. 여기서는 보기만 하고, 화면에 머문 뒤(아래) 꺼내 지운다 —
            // 홈(/)은 로그인 직후 내 지역 화면(/region/…)으로 옮겨 갈 수 있어(FilterBar) 옮겨 간 화면의 버튼이 안내해야 한다
            if (session?.user && peekAfterLogin(localStore(), "push", AFTER_LOGIN_PUSH_ID, Date.now())) setInvited(true);
            // 서비스 워커가 늦거나 막혀도 버튼은 보이게: 3초 안에 상태를 못 읽으면 «꺼짐»으로 보고 버튼을 낸다 (11/27 버튼이 안 보인 일)
            try {
                const st = await Promise.race([pushState(), new Promise<PushState>(r => setTimeout(() => r("off"), 3000))]);
                setState(st === "checking" ? "off" : st);
            } catch {
                setState("off");
            }
        })();
    }, []);

    // 안내할 때는 버튼이 화면 가운데 오게(홈에서는 맨 아래 «새 소식 받아 보기»에 있다). 이 화면에 1초 머물면 할 일을 꺼내 지운다(한 번만)
    useEffect(() => {
        if (!invited || state === "checking") return;
        const t = setTimeout(() => {
            takeAfterLogin(localStore(), "push", AFTER_LOGIN_PUSH_ID, Date.now());
            box.current?.scrollIntoView({ block: "center", behavior: "smooth" });
        }, 1000);
        return () => clearTimeout(t);
    }, [invited, state]);

    const goLogin = (e: React.MouseEvent) => {
        saveAfterLogin(localStore(), "push", AFTER_LOGIN_PUSH_ID, Date.now());
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;   // 새 탭으로 열면 href(경로만) 그대로
        e.preventDefault();
        router.push(loginHref(window.location.pathname + window.location.search, "push"));
    };

    const click = async () => {
        setNote("");
        if (invited) { setInvited(false); takeAfterLogin(localStore(), "push", AFTER_LOGIN_PUSH_ID, Date.now()); }
        if (!loggedIn) return;
        setBusy(true);
        try {
            if (!("Notification" in window) || !("serviceWorker" in navigator)) throw new Error("이 브라우저는 알림을 지원하지 않아요");
            setState(state === "on" ? await disablePush() : await enablePush());
        } catch (e) {
            setNote(`알림을 켜지 못했어요: ${e instanceof Error ? e.message : String(e)}`);
        } finally {
            setBusy(false);
        }
    };

    const chip = "pica-chip";
    if (state === "checking" || loggedIn === null) {
        return compact ? null : <button type="button" disabled className="flex h-[42px] w-full items-center justify-center gap-1.5 rounded-full bg-soft text-[14px] font-bold text-ink-soft"><BellRing size={15} aria-hidden />알림 상태 확인 중…</button>;
    }

    if (state === "unsupported") {
        return compact ? null : <p className="py-2 text-[13px] text-ink-soft">이 브라우저는 알림을 받을 수 없어요. 크롬·사파리 최신판에서 열어 주세요.</p>;
    }
    if (state === "ios-install") {
        // 설치 방법은 «앱으로 설치» 안내(InstallApp)가 보여 준다: 홈에서는 그 한 줄로 충분하고, 내 정보에서는 바로 위에 있다
        if (compact) return null;
        return <p className="py-2 text-[13px] leading-[1.5] text-ink-soft">
            홈 화면에 추가한 피카 앱에서 알림을 켤 수 있어요. 위 <b className="text-ink">앱으로 설치</b>를 먼저 해 주세요.
        </p>;
    }
    if (!loggedIn) {
        return <Link href={loginHref(pathname, "push")} onClick={goLogin} className={compact ? chip : "flex h-[42px] items-center justify-center rounded-full bg-accent-soft text-[14px] font-bold text-accent"}>
            <BellRing size={15} aria-hidden />로그인하고 알림 받기
        </Link>;
    }
    if (state === "denied") {
        return <p className="py-2 text-[13px] text-ink-soft">알림이 막혀 있어요. 브라우저(또는 휴대폰) 설정에서 picka.news 알림을 허용해 주세요.</p>;
    }
    const invite = invited && !note;
    return (
        <>
            <button ref={box} type="button" onClick={click} disabled={busy} aria-pressed={state === "on"}
                className={`${compact ? chip : `flex h-[42px] w-full items-center justify-center gap-1.5 rounded-full text-[14px] font-bold ${state === "on" ? "bg-soft text-ink" : "bg-accent text-on-accent"}`}${invite && state === "off" ? " ring-2 ring-[var(--pk-accent)] ring-offset-2" : ""}`}>
                {state === "on" ? <BellOff size={15} aria-hidden /> : <BellRing size={15} aria-hidden />}
                {busy ? "잠시만요…" : state === "on" ? (compact ? "알림 켜짐" : "이 기기 알림 끄기") : "휴대폰 알림 켜기"}
            </button>
            {note && <p className="basis-full text-[12.5px] text-[var(--pk-accent)]" role="status">{note}</p>}
            {invite && <p className="basis-full text-[13px] font-bold text-ink" role="status">
                {state === "on" ? "로그인했어요. 이 기기는 알림이 이미 켜져 있어요." : "로그인했어요. «휴대폰 알림 켜기»를 누르면 알림 허락 창이 떠요."}
            </p>}
        </>
    );
}
