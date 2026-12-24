"use client";

import { Drawer } from "@mantine/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const pill = "flex min-h-[50px] items-center justify-center gap-2 rounded-full px-5 text-center !text-[16px] !font-bold no-underline disabled:opacity-50";
// 글씨 크기·굵기에 !: Mantine 이 단추·입력 칸에 거는 font: inherit 이 Tailwind 보다 앞선다
/** 우표첩 단추 두 가지 (시안): 초록 · 흰 바탕 테두리 */
export const BTN = `${pill} bg-accent text-on-accent`;
export const BTN_LINE = `${pill} bg-card text-ink shadow-[inset_0_0_0_1.5px_#CFC5B4]`;
export const TEXT_BTN = "min-h-11 !text-[14px] !font-semibold text-ink-soft underline underline-offset-[3px]";
export const FIELD = "mt-[7px] block w-full rounded-xl bg-card px-[13px] py-3 !text-[16px] !font-medium text-ink shadow-[inset_0_0_0_1.5px_#CFC5B4] placeholder:text-[#766C60]";
export const LABEL = "mt-[18px] block text-[13.5px] font-bold text-ink-soft";
export const CHIP = "min-h-[42px] rounded-full px-[15px] !text-[14.5px] !font-semibold disabled:opacity-40 aria-pressed:bg-accent aria-pressed:text-on-accent aria-pressed:shadow-none bg-card text-ink shadow-[inset_0_0_0_1.5px_#CFC5B4]";

/** 아래에서 올라오는 창. 바깥을 누르거나 Esc 로 닫히고, 닫으면 누른 자리로 초점이 돌아간다 */
export function Sheet({ opened, onClose, label, children }: { opened: boolean; onClose: () => void; label: string; children: React.ReactNode }) {
    return (
        <Drawer.Root opened={opened} onClose={onClose} position="bottom" zIndex={1200}
            styles={{ inner: { justifyContent: "center" }, content: { flex: "0 1 480px", height: "auto", maxHeight: "92dvh", borderRadius: "24px 24px 0 0" }, body: { padding: "22px 18px 18px" } }}>
            <Drawer.Overlay backgroundOpacity={0.5} color="#1E1A15" />
            <Drawer.Content className="pica-portal pica-stamp-sheet" aria-label={label}><Drawer.Body>{children}</Drawer.Body></Drawer.Content>
        </Drawer.Root>
    );
}

/** 잠깐 보이는 한 줄 */
export function useToast(): [(text: string) => void, React.ReactNode] {
    const [text, setText] = useState("");
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
    const say = useCallback((t: string) => {
        setText(t);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => setText(""), 2600);
    }, []);
    const node = typeof document === "undefined" || !text ? null : createPortal(
        <div role="status" className="pica-portal pointer-events-none fixed inset-x-0 bottom-[92px] z-[1300] flex justify-center px-4">
            <span className="rounded-full bg-ink px-5 py-3 text-center text-[14.5px] font-semibold text-white">{text}</span>
        </div>, document.body);
    return [say, node];
}
