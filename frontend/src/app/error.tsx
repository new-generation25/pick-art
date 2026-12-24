"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { RELOAD_KEY, isMissingFile, shouldReload } from "@/lib/chunkError";

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
    // 새 판을 배포하면 열어 두었던 화면의 파일이 없어질 수 있다. «다시 시도»로는 받지 못하므로 화면을 새로 고친다(lib/chunkError)
    const missing = isMissingFile(error);
    const [offline, setOffline] = useState(false);
    const [reloading, setReloading] = useState(false);
    useEffect(() => {
        console.error(error);
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 브라우저에서만 알 수 있는 값
        if (navigator.onLine === false) setOffline(true);
        try {
            const now = Date.now();
            if (!shouldReload(error, window.location.pathname, sessionStorage.getItem(RELOAD_KEY), now, navigator.onLine !== false)) return;
            sessionStorage.setItem(RELOAD_KEY, String(now));   // 적지 못하면(아래 catch) 되풀이를 막을 수 없으니 새로 고치지 않는다
            setReloading(true);
            window.location.reload();
        } catch { /* 저장소를 쓸 수 없는 브라우저: 단추만 보인다 */ }
    }, [error]);

    return (
        <main className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-start justify-center px-4 py-16 text-ink">
            <h1 className="pica-display text-[32px] leading-tight">{reloading ? "새 화면을 불러오고 있어요" : offline ? "인터넷 연결이 끊겼어요" : missing ? "화면을 새로 받아야 해요" : "화면을 불러오지 못했어요"}</h1>
            <p className="mt-3 text-[15px] text-ink-soft">{reloading ? "잠시만 기다려 주세요." : offline ? "연결을 확인한 뒤 아래 단추를 눌러 주세요." : missing ? "아래 단추를 누르면 이어서 볼 수 있어요." : "잠시 뒤에 다시 시도해 주세요. 계속 안 되면 홈에서 다시 들어와 주세요."}</p>
            <div className="mt-8 flex flex-wrap gap-2">
                <button type="button" onClick={() => (missing ? window.location.reload() : reset())} className="rounded-full bg-ink px-5 py-3 text-[15px] font-bold text-paper">{missing ? "새로 고침" : "다시 시도"}</button>
                <Link href="/" className="pica-chip">홈으로</Link>
            </div>
        </main>
    );
}
