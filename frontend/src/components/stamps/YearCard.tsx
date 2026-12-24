"use client";

import { useEffect, useMemo, useState } from "react";
import { inAppBrowser } from "@/lib/inApp";
import { yearCard, type Stamp } from "@/lib/stamps";
import { yearImage } from "./yearImage";
import { BTN } from "./ui";

const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

/** 올해 한 장 (specs/035 US4). 보이는 그림이 곧 저장되는 그림이다(앱 안 브라우저에서는 길게 눌러 저장한다) */
export function YearCardView({ list, year, say }: { list: Stamp[]; year: string; say: (t: string) => void }) {
    const [hint, setHint] = useState(false);
    const card = useMemo(() => yearCard(list, year), [list, year]);
    const [src, setSrc] = useState<string | null>(null);
    useEffect(() => {
        let off = false;
        void yearImage(card).then(u => { if (!off) setSrc(u); });
        return () => { off = true; };
    }, [card]);

    const save = async () => {
        if (!src) return;
        if (inAppBrowser(navigator.userAgent)) { setHint(true); return; }
        const name = `pica-${year}.png`;
        const blob = await (await fetch(src)).blob();
        // 아이폰·아이패드는 공유 창의 «이미지 저장»이 사진첩으로 들어간다. 안드로이드와 컴퓨터는 바로 내려받는다
        if (isApple() && navigator.canShare) {
            const file = new File([blob], name, { type: "image/png" });
            if (navigator.canShare({ files: [file] })) {
                try { await navigator.share({ files: [file] }); return; }
                catch (e) { if ((e as Error).name === "AbortError") return; }   // 닫은 것은 실패가 아니다
            }
        }
        const a = document.createElement("a");
        const url = URL.createObjectURL(blob);
        a.href = url; a.download = name;
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
        say("이미지를 저장했어요");
    };
    return (
        <>
            <div className="mx-4 mt-3 aspect-[4/5] bg-accent">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {src && <img src={src} alt={`${year}년에 내가 본 무대 ${card.count}번${card.solo || card.together ? `. 혼자 ${card.solo}번, 같이 ${card.together}번` : ""}`} className="block w-full" />}
            </div>
            <div className="mt-4 grid gap-2 px-4">
                <button type="button" className={BTN} disabled={!src} onClick={() => void save()}>이미지로 저장</button>
                {hint && <p role="status" className="text-center text-[14.5px] font-semibold">그림을 길게 눌러 저장해 주세요. 안 되면 화면을 캡처해 주세요.</p>}
                <p className="text-center text-[13.5px] text-ink-soft">한 줄과 공연 이름은 그림에 넣지 않아요.</p>
            </div>
        </>
    );
}
