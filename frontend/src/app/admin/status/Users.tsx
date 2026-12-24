"use client";

import { InstallCountsPanel, SpecialCountsPanel, StampCountsPanel } from "@/components/admin/InstallCountsPanel";
import { MemberActivityPanel } from "@/components/admin/MemberActivityPanel";
import { PushMemberStats } from "@/components/admin/OpsExtras";
import { SiteVisitsPanel } from "@/components/admin/SiteVisitsPanel";
import { PeriodPicker, TrendChart } from "@/components/admin/TrendCharts";
import { Fold, Loading, SectionHead } from "@/components/admin/ui";
import { UtmVisitsPanel } from "@/components/admin/UtmVisitsPanel";
import { appDays } from "./appDaily";
import { loadUsers, useRead, visitsOf } from "./data";
import { ReadErrors } from "./parts";

// 이용자(2026-12-23 운영자 «운영현황을 볼 수 있는 수치를 대시보드에 추가해»): 회원·접속 → 방문 → 알림·찜·카카오 친구 → 앱 설치
export function Users({ period, setPeriod }: { period: number; setPeriod: (n: number) => void }) {
    const data = useRead(loadUsers);
    if (!data) return <Loading>이용자 숫자를 읽는 중…</Loading>;
    const visits = visitsOf(data.snaps);
    return (
        <>
            <ReadErrors errors={data.errors} />
            <MemberActivityPanel visits={visits} visitsRead={!!data.snaps} />
            {data.snaps && <SiteVisitsPanel data={visits} updatedAt={data.snaps.site_visits?.updated_at} />}
            <div id="people">
                <PushMemberStats beside={data.app && <>
                    <SectionHead title="카카오채널" right={<PeriodPicker value={period} onChange={setPeriod} />} />
                    <TrendChart basis="level" title="카카오채널 친구" unit="명" points={appDays(data.app, period).kakao} sub="카카오 관리자센터 숫자라 다음 날 집계됩니다(오늘은 비어 있음)" />
                </>} />
            </div>
            <StampCountsPanel />
            <SpecialCountsPanel />
            <InstallCountsPanel />
            <div id="utm-visits"><Fold title="링크 이름표로 들어온 수, 날짜별" lazy className="mt-5"><UtmVisitsPanel /></Fold></div>
        </>
    );
}
