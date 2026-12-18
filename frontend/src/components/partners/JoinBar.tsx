"use client";

import { useEffect, useState } from "react";

// /partners 아래 고정 «파트너십 맺기» 버튼(2026-12-18 개편 시안). 첫 화면 버튼(#partners-hero-cta)이 화면 밖으로 지나간 뒤부터 보이고,
// 신청 칸(#join)에 닿으면(또는 지나가면) 숨긴다.
export function JoinBar() {
    const [show, setShow] = useState(false);
    useEffect(() => {
        const hero = document.getElementById("partners-hero-cta");
        const join = document.getElementById("join");
        if (!hero || !join || typeof IntersectionObserver === "undefined") return;
        let heroIn = true, joinIn = false, joinPast = false;
        const upd = () => setShow(!(heroIn || joinIn || joinPast));
        const o1 = new IntersectionObserver(([e]) => { heroIn = e.isIntersecting || e.boundingClientRect.top > 0; upd(); });
        const o2 = new IntersectionObserver(([e]) => { joinIn = e.isIntersecting; joinPast = !e.isIntersecting && e.boundingClientRect.top < 0; upd(); });
        o1.observe(hero); o2.observe(join);
        return () => { o1.disconnect(); o2.disconnect(); };
    }, []);
    if (!show) return null;
    return (
        <div className="fixed inset-x-0 bottom-0 z-40 bg-gradient-to-t from-paper from-70% to-transparent px-4 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))]">
            <a href="#join" className="mx-auto flex min-h-[52px] max-w-[448px] items-center justify-center rounded-full bg-accent px-6 text-[16px] font-bold text-on-accent no-underline shadow-[0_8px_20px_rgba(46,107,78,.25)]">
                파트너십 맺기
            </a>
        </div>
    );
}
