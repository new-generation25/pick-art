"use client";

// 공간 페이지 사진 넘겨 보기·크게 보기 (2026-12-23, 요청서 7절 «이미지 클릭하면 크게 볼수 있도록», «맨 처음에서 슬라이드로», «아래에는 조그맣게 사진이 더 있다는 표시»).
// 동작은 시안 docs/partner/venue_page_mock.html 을 옮겼다.
//  - 첫 화면: 사진을 옆으로 넘겨 본다(스크롤 맞춤). 아래 작은 점(지금 몇 번째인지, 눌러서 옮길 수 있음). 한 장이면 점·화살표를 숨긴다.
//    화살표는 마우스를 쓰는 기기에서만 보인다
//  - 누르면 화면 전체로 크게(자르지 않고 전체). 옆으로 넘기기·화살표 키·Esc·바깥 누르기·닫기 단추. 아래에 «사진 제공 ○○»
//    크게 보기는 기본 <dialog>(showModal)라 뒤 화면이 inert 가 되어 초점이 창 안에 갇힌다. 닫으면 연 단추로 초점을 돌려준다
//  - 행사 포스터도 같은 크게 보기로 열고, 그 안의 «행사 보기»로 행사 상세에 간다
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, X } from "lucide-react";

export type ViewItem = { src: string; alt: string; caption: string; href?: string };
type Sets = Record<string, ViewItem[]>;
const Ctx = createContext<(set: string, n: number) => void>(() => {});
const calm = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** 넘기기 줄의 지금 자리(가장 가까운 칸) */
function useTrack(count: number) {
    const ref = useRef<HTMLDivElement>(null);
    const [i, setI] = useState(0);
    const onScroll = useCallback(() => {
        const t = ref.current;
        if (t && t.clientWidth) setI(Math.min(count - 1, Math.max(0, Math.round(t.scrollLeft / t.clientWidth))));
    }, [count]);
    const go = useCallback((n: number, smooth = true) => {
        const t = ref.current;
        if (!t) return;
        const k = Math.min(count - 1, Math.max(0, n));
        t.scrollTo({ left: k * t.clientWidth, behavior: smooth && !calm() ? "smooth" : "auto" });
        setI(k);
    }, [count]);
    return { ref, i, onScroll, go };
}

const arrow = "absolute top-1/2 -mt-[22px] grid h-11 w-11 place-items-center rounded-full bg-[rgba(26,26,26,.72)] text-white disabled:invisible";

function Lightbox({ items, start, opener, onClose }: { items: ViewItem[]; start: number; opener: HTMLElement | null; onClose: () => void }) {
    const dlg = useRef<HTMLDialogElement>(null);
    const close = useRef<HTMLButtonElement>(null);
    const { ref, i, onScroll, go } = useTrack(items.length);
    useEffect(() => {
        const d = dlg.current;
        if (!d) return;
        if (!d.open) d.showModal();
        go(start, false);
        close.current?.focus();
        return () => { opener?.focus(); };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- 열릴 때 한 번
    }, []);
    const many = items.length > 1;
    return (
        <dialog
            ref={dlg}
            aria-label="사진 크게 보기"
            className="m-0 h-dvh max-h-none w-screen max-w-none border-0 bg-[#14110d] p-0 text-[#f4efe6] backdrop:bg-[#14110d]"
            onClose={onClose}
            onKeyDown={e => {
                if (!many) return;
                if (e.key === "ArrowLeft") { e.preventDefault(); go(i - 1); }
                if (e.key === "ArrowRight") { e.preventDefault(); go(i + 1); }
            }}
            // 사진 바깥(검은 바탕)을 누르면 닫는다
            onClick={e => { if (e.target === e.currentTarget || (e.target as HTMLElement).dataset.backdrop) dlg.current?.close(); }}
        >
            <div ref={ref} onScroll={onScroll} className="flex h-full snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {items.map((it, k) => (
                    <figure key={k} data-backdrop="1" className="m-0 flex h-full w-full flex-none snap-center snap-always flex-col pt-[60px]" inert={k !== i}>
                        {/* eslint-disable-next-line @next/next/no-img-element -- 사진 주소는 서명 주소로 넘겨주는 라우트라 이미지 최적화를 거치지 않는다 */}
                        <img src={it.src} alt={it.alt} loading={Math.abs(k - start) <= 1 ? "eager" : "lazy"} className="min-h-0 w-full flex-1 object-contain" />
                        <figcaption className="flex min-h-[68px] flex-none items-center justify-center gap-3.5 px-4 pb-4 pt-3 text-center text-[14.5px]">
                            {it.caption}
                            {it.href && <Link href={it.href} prefetch={false} className="flex h-10 flex-none items-center rounded-full bg-accent px-[18px] font-bold text-on-accent no-underline">행사 보기</Link>}
                        </figcaption>
                    </figure>
                ))}
            </div>
            <button ref={close} type="button" onClick={() => dlg.current?.close()} aria-label="닫기" className="absolute right-2 top-2 z-[1] grid h-11 w-11 place-items-center">
                <X className="h-[22px] w-[22px]" aria-hidden />
            </button>
            {many && (
                <>
                    <span className="pica-num absolute left-3.5 top-4 text-[13px] font-semibold" aria-live="polite">{i + 1} / {items.length}</span>
                    <button type="button" className={`${arrow} left-3`} onClick={() => go(i - 1)} disabled={i <= 0} aria-label="앞 사진"><ChevronLeft className="h-5 w-5" aria-hidden /></button>
                    <button type="button" className={`${arrow} right-3`} onClick={() => go(i + 1)} disabled={i >= items.length - 1} aria-label="다음 사진"><ChevronRight className="h-5 w-5" aria-hidden /></button>
                </>
            )}
        </dialog>
    );
}

/** 크게 보기를 여는 쪽(사진·포스터 묶음)을 감싼다. 안쪽 어디서든 ZoomButton 으로 연다 */
export function PhotoViewerProvider({ sets, children }: { sets: Sets; children: React.ReactNode }) {
    const [open, setOpen] = useState<{ set: string; n: number; opener: HTMLElement | null } | null>(null);
    const show = useCallback((set: string, n: number) => {
        if (sets[set]?.length) setOpen({ set, n, opener: document.activeElement as HTMLElement | null });
    }, [sets]);
    return (
        <Ctx.Provider value={show}>
            {children}
            {open && <Lightbox items={sets[open.set]} start={open.n} opener={open.opener} onClose={() => setOpen(null)} />}
        </Ctx.Provider>
    );
}

/** 누르면 크게 보기가 열리는 사진 칸 */
export function ZoomButton({ set, n, label, className = "", children }: { set: string; n: number; label: string; className?: string; children: React.ReactNode }) {
    const show = useContext(Ctx);
    return (
        <button type="button" onClick={() => show(set, n)} aria-label={`${label} 크게 보기`} className={`block h-full w-full cursor-zoom-in p-0 focus-visible:outline-offset-[-3px] ${className}`}>
            {children}
        </button>
    );
}

/** 첫 화면 사진 넘겨 보기 */
export function HeroSlider({ set, items, name }: { set: string; items: ViewItem[]; name: string }) {
    const { ref, i, onScroll, go } = useTrack(items.length);
    const many = items.length > 1;
    return (
        <div className="relative h-full" role="group" aria-roledescription="사진 넘겨 보기" aria-label={`${name} 사진 ${items.length}장`}>
            <div ref={ref} onScroll={onScroll} className="flex h-full snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {items.map((it, k) => (
                    <div key={k} className="h-full w-full min-w-0 flex-none snap-center snap-always" inert={k !== i}>
                        <ZoomButton set={set} n={k} label={it.alt}>
                            {/* eslint-disable-next-line @next/next/no-img-element -- 사진 주소는 서명 주소로 넘겨주는 라우트라 이미지 최적화를 거치지 않는다 */}
                            <img src={it.src} alt={it.alt} loading={k === 0 ? "eager" : "lazy"} fetchPriority={k === 0 ? "high" : "auto"} className="block h-full w-full object-cover" />
                        </ZoomButton>
                    </div>
                ))}
            </div>
            {many && (
                <>
                    <button type="button" className={`${arrow} left-3 [@media(hover:none)]:hidden`} onClick={() => go(i - 1)} disabled={i <= 0} aria-label="앞 사진"><ChevronLeft className="h-5 w-5" aria-hidden /></button>
                    <button type="button" className={`${arrow} right-3 [@media(hover:none)]:hidden`} onClick={() => go(i + 1)} disabled={i >= items.length - 1} aria-label="다음 사진"><ChevronRight className="h-5 w-5" aria-hidden /></button>
                    <div className="absolute bottom-2 left-1/2 flex -translate-x-1/2 rounded-xl bg-[rgba(26,26,26,.6)] px-1">
                        {items.map((_, k) => (
                            <button key={k} type="button" onClick={() => go(k)} aria-label={`${k + 1}번째 사진 보기`} aria-current={k === i ? "true" : undefined} className="grid h-6 w-[18px] place-items-center">
                                <i className={`block h-[7px] w-[7px] rounded-full ${k === i ? "bg-white" : "bg-white/45"}`} />
                            </button>
                        ))}
                    </div>
                    <span className="sr-only" aria-live="polite">{i + 1} / {items.length}</span>
                </>
            )}
        </div>
    );
}
