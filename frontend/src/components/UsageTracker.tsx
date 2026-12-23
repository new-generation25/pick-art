"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { initHumanGate, type HumanGate } from "@/lib/humanGate";
import { kstDay, usageLogOpen } from "@/lib/privacyVersion";
import { countBotOnce, countLeftFast, isAutomated, sendTrack } from "@/lib/track";
import {
    clockOnInput, clockOnVisible, clockStart, clockTake, dwellBucket, eventIdFromPath, type Clock,
} from "@/lib/usageRules";

/**
 * 공개 화면 전체의 숫자·이용 기록 (2026-12-23). 화면에는 아무것도 그리지 않는다. MainLayout 이 관리자 화면 밖에서만 둔다.
 *   - 사람 확인(lib/humanGate)을 시작하고, 사람으로 보지 못한 채 떠나면 «5초 안에 행동 없이 나감»을 센다. 로봇 이름이면 «로봇 이름으로 뺌»
 *   - A 회원 방문: 로그인했으면 그날 처음 한 번 날짜를 남기고(이 기기에서 오늘 보냈는지는 localStorage), 화면이 가려지거나 떠날 때
 *     그동안 화면을 본 초를 더한다(화면이 보이는 동안만, 30분 움직임이 없으면 멈춤). 어느 화면인지는 보내지 않는다
 *   - B 행사 화면(/events/<id>)에 머문 시간: 그 화면을 떠나거나 가려질 때 구간(10초 미만·10~29·30~119·120 이상) 하나를 한 번 보낸다
 *   A 는 처리방침 새 판 시행일(lib/privacyVersion) 전에는 세지도 보내지도 않는다. B 는 계정과 잇지 않는 합계라 배포하는 날부터 센다
 *   (2026-12-23 운영자 결정). 로봇 이름·자동 브라우저면 아무것도 듣지 않는다.
 */
const MEMBER_DAY_KEY = "pica-member-day";

const visibleNow = () => document.visibilityState === "visible";

export function UsageTracker() {
    const pathname = usePathname() || "/";
    const gate = useRef<HumanGate | null>(null);
    const active = useRef(false);      // 로봇이 아니어서 B 를 센다
    const memberOn = useRef(false);    // A: 시행일이 지났다
    const auth = useRef<{ uid: string | null; token: string | null }>({ uid: null, token: null });
    const member = useRef<Clock | null>(null);
    const screen = useRef<{ eventId: string; clock: Clock; sent: boolean } | null>(null);

    // B: 지금 행사 화면의 구간을 한 번 보낸다. leaving 이면(가려짐·떠남) 사람 확인 대기열을 거치지 않고, 사람으로 본 경우만
    const sendDwell = (leaving: boolean) => {
        const s = screen.current;
        if (!s || s.sent || !s.clock.seen) return;
        if (leaving && !gate.current?.isHuman()) return;
        const [sec, clock] = clockTake(s.clock, Date.now());
        s.clock = clock;
        s.sent = true;
        sendTrack({ t: "dwell", e: s.eventId, b: dwellBucket(sec) }, { now: leaving, token: auth.current.token });
    };

    // A: 모은 초를 보낸다(로그인 회원, 사람으로 본 경우만)
    const flushMember = () => {
        const { uid, token } = auth.current;
        if (!member.current || !uid || !token || !gate.current?.isHuman()) return;
        const [sec, clock] = clockTake(member.current, Date.now());
        member.current = clock;
        if (sec >= 1) sendTrack({ t: "member", s: sec }, { now: true, token });
    };

    useEffect(() => {
        if (isAutomated()) { countBotOnce(); return; }
        gate.current = initHumanGate(countLeftFast);
        active.current = true;
        memberOn.current = usageLogOpen(kstDay(Date.now()));
        if (memberOn.current) member.current = clockStart(Date.now(), visibleNow());

        const markDay = () => {
            const { uid, token } = auth.current;
            if (!memberOn.current || !uid || !token) return;
            const key = `${uid}|${kstDay(Date.now())}`;
            try {
                if (localStorage.getItem(MEMBER_DAY_KEY) === key) return;
                localStorage.setItem(MEMBER_DAY_KEY, key);
            } catch { /* 저장소를 못 쓰면 그냥 보낸다(서버는 하루 한 줄로 합친다) */ }
            sendTrack({ t: "member", s: 0 }, { token });
        };

        void supabase.auth.getSession().then(({ data }) => {
            auth.current = { uid: data.session?.user.id ?? null, token: data.session?.access_token ?? null };
            markDay();
        }, () => undefined);
        const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => {
            const was = auth.current.uid;
            auth.current = { uid: s?.user.id ?? null, token: s?.access_token ?? null };
            if (auth.current.uid && auth.current.uid !== was) markDay();
        });

        const onInput = () => {
            const now = Date.now();
            if (member.current) member.current = clockOnInput(member.current, now);
            if (screen.current) screen.current.clock = clockOnInput(screen.current.clock, now);
        };
        const onVisibility = () => {
            const now = Date.now();
            const v = visibleNow();
            if (!v) { sendDwell(true); }
            if (member.current) member.current = clockOnVisible(member.current, v, now);
            if (screen.current) screen.current.clock = clockOnVisible(screen.current.clock, v, now);
            if (!v) flushMember();
        };
        const onHide = () => { sendDwell(true); flushMember(); };
        const inputs = ["scroll", "touchstart", "pointerdown", "keydown", "wheel"];
        for (const t of inputs) window.addEventListener(t, onInput, { passive: true, capture: true });
        document.addEventListener("visibilitychange", onVisibility);
        window.addEventListener("pagehide", onHide);
        return () => {
            sub.subscription.unsubscribe();
            for (const t of inputs) window.removeEventListener(t, onInput, { capture: true });
            document.removeEventListener("visibilitychange", onVisibility);
            window.removeEventListener("pagehide", onHide);
        };
    }, []);

    // 화면이 바뀔 때(첫 화면 포함 — 위 효과 다음에 돈다): 떠난 행사 화면의 구간을 보내고, 새 화면이 행사 화면이면 시계를 새로 잡는다
    useEffect(() => {
        if (!active.current) return;
        sendDwell(false);
        const id = eventIdFromPath(pathname);
        screen.current = id ? { eventId: id, clock: clockStart(Date.now(), visibleNow()), sent: false } : null;
    }, [pathname]);

    return null;
}
