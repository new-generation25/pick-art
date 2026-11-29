"use client";

// 출처·단체 › 개인 (운영자 2026-11-29 «출처/단체 > 출처/단체/개인»). 종류가 «개인»이거나 협약 신청을 «개인»으로 한 곳.
// 본문은 단체 화면과 같은 틀(admin/orgs/OrgDirectory.tsx).
import OrgDirectory from "../orgs/OrgDirectory";

export default function AdminPeoplePage() {
    return <OrgDirectory person />;
}
