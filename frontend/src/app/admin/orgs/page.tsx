"use client";

// 출처·단체 › 단체 (specs/019 A5). 화면 본문은 OrgDirectory(단체·개인이 같은 틀) — 운영자 2026-11-29 «출처/단체/개인».
import OrgDirectory from "./OrgDirectory";

export default function AdminOrgsPage() {
    return <OrgDirectory person={false} />;
}
