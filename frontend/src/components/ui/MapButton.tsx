"use client";

import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { Map as MapIcon, PencilLine } from "lucide-react";
import type { SheetEvent } from "./MapSheet";
import type { ShelfCard } from "./Shelf";

// 지도 시트는 누를 때만 내려받는다 (홈 첫 화면에 지도 코드·지도 요청 0건, specs/014 SC-002)
const MapSheet = dynamic(() => import("./MapSheet"), { ssr: false });

/**
 * 홈 아래 가운데에 떠 있는 알약 (시안 f01, 운영자: 목록 맨 아래 지도 칸·늘 떠 있는 지도는 넣지 않음).
 * «지도» 옆에 «제보하기»(운영자 2026-11-27 «지도 옆에 제보하기 버튼 만들어. 피카에서 어디로 제보를 보내는거야 이게 있어야지»).
 * 제보하기는 /tip 으로 간다(로그인 안 했으면 그 화면이 로그인을 안내). 지도 시트가 열리면 둘 다 숨는다(시트의 «목록» 알약만).
 * 알약은 화면 아래에 늘 떠 있다. 11/28 에는 «새 소식 받아 보기» 칸이 화면에 들어오면 숨겼는데(꼬리말과 겹침), 그 칸이 화면 아래
 * 끝에 걸리기만 해도 숨어 목록을 다 보기 전에 사라졌다(운영자 2026-12-08 «하단에 닫지도 않았는데 너무 일찍 없어지고, 하단에는
 * 지도로 보기가 없는데 없어질 이유가 없을것 같은데»). 이제 숨기지 않고, 대신 꼬리말 아래에 알약 높이만큼 여백을 둬
 * 맨 아래까지 내려도 꼬리말 글자가 알약 밑에 깔리지 않게 한다.
 * 휴대폰 아래 «앱으로 설치» 띠(InstallBand, 12/19)가 보이면 알약은 띠 높이(--pk-install-band)만큼 위로 올라간다.
 */
/** 지도 핀 하나에 필요한 최소 정보. 행사 칸 자료는 누를 때 /api/map-cards 에서 받는다(2026-12-23 홈 무게) */
export type MapPoint = { id: string; venueId: string | null; today?: boolean };

export function MapButton({ points, filters, summary, showTip = false }: {
    points: MapPoint[]; filters: Record<string, unknown>; summary: string; showTip?: boolean;
}) {
    const [open, setOpen] = useState(false);
    const [events, setEvents] = useState<SheetEvent[] | null>(null);
    const [loading, setLoading] = useState(false);
    const [failed, setFailed] = useState(false);
    const close = useCallback(() => setOpen(false), []);
    const shown = points.length > 0 || showTip;
    // 처음 누를 때 한 번 받는다. 같은 화면에서 다시 열면 받은 것을 쓴다
    const openMap = async () => {
        if (events) { setOpen(true); return; }
        setLoading(true); setFailed(false);
        try {
            const res = await fetch("/api/map-cards", { method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ filters, ids: points.map(p => p.id) }) });
            if (!res.ok) throw new Error(String(res.status));
            const { cards } = await res.json() as { cards: ShelfCard[] };
            const byId = new Map(cards.map(c => [c.id, c]));
            setEvents(points.flatMap(p => { const c = byId.get(p.id); return c ? [{ ...c, venueId: p.venueId, today: p.today }] : []; }));
            setOpen(true);
        } catch {
            setFailed(true);
        }
        setLoading(false);
    };
    useEffect(() => {
        if (!shown) return;
        // 꼬리말 아래에 알약 높이만큼(46px + 아래 18px + 틈) 여백. body 에 주면 body 바탕(#0a0a0a)이 검은 띠로 보여
        // 종이색 꼬리말 안쪽에 준다(12/8 배포 뒤 확인)
        const el = document.querySelector("footer") || document.body;
        const prev = el.style.paddingBottom;
        el.style.paddingBottom = `${parseFloat(getComputedStyle(el).paddingBottom || "0") + 80}px`;
        return () => { el.style.paddingBottom = prev; };
    }, [shown]);
    if (!shown) return null;
    const pill = "flex h-[46px] flex-none items-center gap-[7px] rounded-full pl-4 pr-[18px] text-[15px] font-bold shadow-[0_6px_16px_rgba(20,23,28,.3)]";
    // «지도로 보기»는 흰 바탕 + 초록 안쪽 테두리·글자(운영자 2026-11-28 시안 «D 초록 글자»), «제보하기»는 꽉 찬 초록
    const outline = "bg-white text-accent shadow-[inset_0_0_0_1.5px_var(--pk-accent),0_6px_16px_rgba(20,23,28,.3)]";
    return (
        <>
            {!open && (
                <div className="fixed bottom-[calc(18px+var(--pk-install-band,0px))] left-1/2 z-[70] flex -translate-x-1/2 items-center gap-2">
                    {points.length > 0 && (
                        <button type="button" onClick={openMap} disabled={loading} aria-busy={loading} className={`${pill} ${outline}`}>
                            <MapIcon size={18} aria-hidden /> {loading ? "지도 여는 중…" : failed ? "다시 눌러 주세요" : "지도로 보기"}
                        </button>
                    )}
                    {showTip && (
                        <Link href="/tip" className={`${pill} bg-accent text-white no-underline`}>
                            <PencilLine size={18} aria-hidden /> 제보하기
                        </Link>
                    )}
                </div>
            )}
            {open && events && <MapSheet events={events} summary={summary} onClose={close} />}
        </>
    );
}
