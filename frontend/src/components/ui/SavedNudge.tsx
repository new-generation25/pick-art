"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { pushState, type PushState } from "@/lib/push";
import { PushButton } from "./PushButton";

/**
 * 로그인하고 돌아와 저절로 찜한 뒤 한 번 보이는 안내 (2026-12-23 «로그인에서 놓치는 다섯 곳» ①).
 * «찜했어요. 전날 알려 드릴까요?» → 휴대폰 알림 켜기로 잇는다. 알림 허락 창은 사용자가 버튼을 눌렀을 때만 뜬다.
 * 찜 버튼이 있는 고정 막대(backdrop-blur)가 fixed 의 기준이 되므로 body 에 띄운다.
 */
const TEXT: Record<"fav" | "venue", { ask: string; on: string; ios: string; plain: string }> = {
    fav: {
        ask: "찜했어요. 전날 알려 드릴까요?",
        on: "찜했어요. 알림이 켜져 있어 전날 알려 드려요.",
        ios: "찜했어요. 홈 화면에 피카를 추가하면 전날 알림을 받을 수 있어요.",
        plain: "찜했어요. 내 정보에서 모아 볼 수 있어요.",
    },
    venue: {
        ask: "장소를 찜했어요. 새 행사가 올라오면 알려 드릴까요?",
        on: "장소를 찜했어요. 새 행사가 올라오면 알려 드려요.",
        ios: "장소를 찜했어요. 홈 화면에 피카를 추가하면 새 행사 알림을 받을 수 있어요.",
        plain: "장소를 찜했어요. 내 정보에서 모아 볼 수 있어요.",
    },
};

export function SavedNudge({ kind, onClose }: { kind: "fav" | "venue"; onClose: () => void }) {
    const [push, setPush] = useState<PushState>("checking");

    useEffect(() => {
        let off = false;
        // 서비스 워커가 늦으면 3초 뒤 «꺼짐»으로 본다(PushButton 과 같은 판단)
        Promise.race([pushState(), new Promise<PushState>(r => setTimeout(() => r("off"), 3000))])
            .then(s => { if (!off) setPush(s === "checking" ? "off" : s); })
            .catch(() => { if (!off) setPush("unsupported"); });
        return () => { off = true; };
    }, []);

    if (push === "checking" || typeof document === "undefined") return null;
    const t = TEXT[kind];
    const text = push === "off" ? t.ask : push === "on" ? t.on : push === "ios-install" ? t.ios : t.plain;

    return createPortal(
        <div className="fixed inset-x-0 bottom-[88px] z-[1100] mx-auto w-full max-w-md px-3" role="status">
            <div className="flex items-start gap-2 rounded-[14px] bg-card px-4 py-3 shadow-[0_0_0_1px_var(--pk-line),0_6px_20px_rgba(0,0,0,0.12)]">
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                    <p className="basis-full text-[14.5px] font-bold leading-snug text-ink">{text}</p>
                    {push === "off" && <PushButton compact />}
                </div>
                <button type="button" onClick={onClose} aria-label="안내 닫기" className="-mr-1 -mt-1 grid h-9 w-9 shrink-0 place-items-center rounded-full text-ink-soft hover:bg-soft">
                    <X size={18} aria-hidden />
                </button>
            </div>
        </div>,
        document.body,
    );
}
