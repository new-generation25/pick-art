"use client";

// 관리자 첫 화면 = «공개 판단» (운영자 2026-11-29 «5개 메뉴로 하고» «할일이 없어도 되지 않아?»).
// 예전 «오늘 할 일» 요약 화면은 없앴다: 건수는 각 메뉴 숫자(공개 판단·받은 것·행사)로, 정기 실행 한 줄과 경고는
// «현황 › 운영 현황» 맨 위로 옮겼다. 옛 주소 /admin 은 공개 판단(/admin/inbox)으로 넘긴다(?tab= 은 그대로).

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function AdminHome() {
    const router = useRouter();
    useEffect(() => { router.replace(`/admin/inbox${window.location.search}`); }, [router]);
    return <div className="pt-6"><p className="text-[15px] font-semibold text-ink-soft" role="status">공개 판단으로 가는 중…</p></div>;
}
