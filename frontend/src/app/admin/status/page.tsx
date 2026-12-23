"use client";

import { useEffect, useRef, useState } from "react";
import InstaTrends from "@/components/admin/InstaTrends";
import { PeriodPicker } from "@/components/admin/TrendCharts";
import { Chips, LinkPill, PageHead, SectionHead, Tabs } from "@/components/admin/ui";
import { todayKST } from "@/lib/utils";
import { Collect } from "./Collect";
import { readTime } from "./data";
import { Events } from "./Events";
import { Overview } from "./Overview";
import { Users } from "./Users";

// 운영 현황: 지금 DB(행사·수집분·장소·회원)와 수집기가 올린 숫자(ops_snapshots).
// 숫자는 모두 이 화면을 연 관리자의 권한(RLS)으로 바로 읽는다. 쓰는 것은 수집기 경고 «확인»(ops_alert_acks) 하나뿐이다(Overview.tsx).
// 탭: 피카 · 인스타그램(운영자 2026-12-15 «피카와 인스타그램 운영현황을 분리해서 볼수 있도록 탭 형태로»).
// 피카 안은 보기 넷 — 고른 것만 그리고 그 보기의 자료만 읽는다(2026-12-24 화면 통일: 블록 17개가 한 줄로 이어져 있었다).

type View = "overview" | "users" | "events" | "collect" | "insta";
const VIEWS: { key: Exclude<View, "insta">; label: string }[] = [
    { key: "overview", label: "한눈에" }, { key: "users", label: "이용자" }, { key: "events", label: "행사·출처" }, { key: "collect", label: "수집" },
];
// 주소 #이름 → 보기. 화면을 나누기 전의 묶음 주소도 그 묶음이 있는 보기로 잇는다
const VIEW_OF: Record<string, View> = {
    insta: "insta", users: "users", events: "events", collect: "collect",
    members: "users", "site-visits": "users", people: "users", "push-stats": "users", "member-stats": "users", "utm-visits": "users", "install-counts": "users",
    spread: "events", "new-by-day": "events", "app-daily": "events", "by-region": "events", "by-busan": "events", "by-category": "events",
    "collector-runs": "collect", "routine-steps": "collect", queues: "collect",
};
const fromHash = (): View => (typeof window !== "undefined" && VIEW_OF[window.location.hash.slice(1)]) || "overview";

export default function AdminDashboard() {
    // 주소의 # 를 읽기 전에는 null — 다른 화면에서 옮겨 온 첫 그리기 때는 주소가 아직 이전 화면 것이라 그리는 도중에 읽으면 «한눈에»로 굳는다
    const [view, setView] = useState<View | null>(null);
    const last = useRef<View>("overview");   // 인스타그램 탭에 다녀와도 보던 보기로 돌아온다
    const [period, setPeriod] = useState(30);   // 추이 기간(일)
    const [readAt] = useState(readTime);
    useEffect(() => {
        const read = () => setView(fromHash());
        const sync = () => {
            read();
            if (!document.getElementById(window.location.hash.slice(1))) window.scrollTo({ top: 0 });   // 경고 줄의 링크로 보기를 바꾸면 맨 위부터
        };
        read();
        window.addEventListener("hashchange", sync);
        return () => window.removeEventListener("hashchange", sync);
    }, []);
    const go = (v: View) => {
        setView(v);
        try { history.replaceState(null, "", v === "overview" ? window.location.pathname + window.location.search : `#${v}`); } catch { /* 주소만 못 바꿈 */ }
    };
    const pick = { period, setPeriod };

    return (
        <div className="pb-8">
            <PageHead title="운영 현황" desc={`${readAt}에 읽음 · 새로 읽으려면 위 «새로고침»`} help={
                <ul className="m-0 list-disc space-y-1 pl-5">
                    <li>행사·수집분·장소·회원은 지금 자료를 바로 읽고, 인스타·출처·접수 숫자와 실행 기록은 정기 실행(매일 10:00·16:00)이 올린 것을 읽습니다.</li>
                    <li>«살펴볼 것»에서 «확인»을 누른 경고는 메뉴의 «경고» 숫자와 목록에서 빠지고, 같은 문제가 다시 켜지면 다시 보입니다. «확인»이 없는 줄은 상태가 풀리면 저절로 사라집니다.</li>
                    <li>그래프 위에 마우스나 손가락을 올리면 그날 값이 보입니다. 그래프마다 «누적 / 날짜별»(그날 값은 «그날 값 / 전날 대비»)을 바꿔 볼 수 있습니다.</li>
                    <li>«활성 행사» 추이는 지금 공개된 행사로 지난날을 되짚어 센 값이라, 그사이 숨긴 행사는 빠져 있습니다.</li>
                </ul>} />
            <Tabs label="운영 현황 보기" value={view === "insta" ? "insta" : "pica"} onChange={t => { if (t === "insta") { if (view && view !== "insta") last.current = view; go("insta"); } else if (view === "insta") go(last.current); }}
                items={[{ key: "pica", label: "피카" }, { key: "insta", label: "인스타그램" }]} />
            {view !== "insta" && <Chips label="피카에서 볼 것" value={view || "overview"} onChange={go} items={VIEWS} />}

            {view === "overview" && <Overview {...pick} />}
            {view === "users" && <Users {...pick} />}
            {view === "events" && <Events {...pick} />}
            {view === "collect" && <Collect />}
            {view === "insta" && <>
                <SectionHead title="인스타그램 (@picka.news)" right={<><PeriodPicker value={period} onChange={setPeriod} /><LinkPill href="/admin/insta">인스타 활동</LinkPill></>} />
                <InstaTrends compact today={todayKST()} period={period} />
            </>}
        </div>
    );
}
