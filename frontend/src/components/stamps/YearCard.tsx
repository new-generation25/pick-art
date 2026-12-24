"use client";

import { useEffect, useMemo, useState } from "react";
import { inAppBrowser } from "@/lib/inApp";
import { yearCard, type Stamp } from "@/lib/stamps";
import { yearImage } from "./yearImage";
import { BTN } from "./ui";

/** 올해 한 장 (specs/035 US4). 보이는 그림이 곧 저장되는 그림이다(앱 안 브라우저에서는 길게 눌러 저장한다) */
export function YearCardView({ list, year, say }: { list: Stamp[]; year: string; say: (t: string) => void }) {
    const card = useMemo(() => yearCard(list, year), [list, year]);
    const [src, setSrc] = useState<string | null>(null);
    useEffect(() => {
        let off = false;
        void yearImage(card).then(u => { if (!off) setSrc(u); });
        return () => { off = true; };
    }, [card]);

    const save = async () => {
        if (!src) return;
        if (inAppBrowser(navigator.userAgent)) { say("그림을 길게 눌러 저장해 주세요"); return; }
        const name = `pica-${year}.png`;
        // 휴대폰은 공유 창의 «이미지 저장»이 사진첩으로 들어간다. 컴퓨터는 내려받는다
        if (window.matchMedia("(pointer: coarse)").matches && navigator.canShare) {
            const file = new File([await (await fetch(src)).blob()], name, { type: "image/png" });
            if (navigator.canShare({ files: [file] })) {
                try { await navigator.share({ files: [file] }); return; }
                catch (e) { if ((e as Error).name === "AbortError") return; }   // 닫은 것은 실패가 아니다
            }
        }
        const a = document.createElement("a");
        a.href = src; a.download = name;
        document.body.append(a); a.click(); a.remove();
        say("이미지를 저장했어요");
    };
    return (
        <>
            <div className="mx-4 mt-3 aspect-[4/5] bg-accent">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {src && <img src={src} alt={`${year}년에 내가 본 무대 ${card.count}번. 혼자 ${card.solo}번, 같이 ${card.together}번`} className="block w-full" />}
            </div>
            <div className="mt-4 grid gap-2 px-4">
                <button type="button" className={BTN} disabled={!src} onClick={() => void save()}>이미지로 저장</button>
                <p className="text-center text-[13.5px] text-ink-soft">한 줄과 공연 이름은 그림에 넣지 않아요.</p>
            </div>
        </>
    );
}
