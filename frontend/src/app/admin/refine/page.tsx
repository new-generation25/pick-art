"use client";

import { useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/AdminShell";
import { GenrePending } from "@/components/admin/GenrePending";
import { PlaceholderCandidates } from "@/components/admin/PlaceholderCandidates";
import { PageHead, Tabs } from "@/components/admin/ui";

// 행사 › 안내 그림·세부 갈래 (specs/019): 여러 행사에 같은 그림이 쓰인 안내 그림 후보와, 규칙으로 정하지 못한 세부 갈래.
// 메뉴 숫자가 안내 그림을 세므로 그 탭이 먼저다. 고른 탭만 그 자료를 읽는다. 주소 #placeholder-images · #genre-pending 이면 그 탭을 연다
type Tab = "placeholder-images" | "genre-pending";

export default function RefinePage() {
    const { counts } = useAdmin();
    const [tab, setTab] = useState<Tab | null>(null);   // 주소를 읽기 전에는 어느 쪽도 그리지 않는다
    const [left, setLeft] = useState<Partial<Record<Tab, number>>>({});   // 연 탭이 직접 센 수
    useEffect(() => {
        const sync = () => setTab(window.location.hash === "#genre-pending" ? "genre-pending" : "placeholder-images");
        sync();
        window.addEventListener("hashchange", sync);
        return () => window.removeEventListener("hashchange", sync);
    }, []);
    const go = (t: Tab) => {
        setTab(t);
        try { history.replaceState(null, "", `#${t}`); } catch { /* 주소만 못 바꿈 */ }
    };
    // 아직 열지 않은 탭은 메뉴 숫자로 읽어 둔 값을 쓴다(새 질의 없음). 그 값을 읽지 못했으면 숫자를 비운다
    const n = (t: Tab, key: string, label: string) => left[t] ?? (counts && !counts.errors.some(e => e.startsWith(label)) ? counts.items.find(i => i.key === key)?.count : null);

    return (
        <div>
            <PageHead title="안내 그림·세부 갈래" desc="정기 실행이 규칙으로 정하지 못해 넘긴 것을 사람이 고릅니다." />
            <Tabs label="다듬을 것" value={tab ?? "placeholder-images"} onChange={go} items={[
                { key: "placeholder-images", label: "안내 그림", n: n("placeholder-images", "placeholders", "안내 그림 후보") },
                { key: "genre-pending", label: "세부 갈래", n: n("genre-pending", "genre", "세부 갈래") },
            ]} />
            {tab === "placeholder-images" && <PlaceholderCandidates onCount={c => setLeft(x => ({ ...x, "placeholder-images": c }))} />}
            {tab === "genre-pending" && <GenrePending onCount={c => setLeft(x => ({ ...x, "genre-pending": c }))} />}
        </div>
    );
}
