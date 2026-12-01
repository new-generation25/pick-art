"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Pencil } from "lucide-react";
import { supabase } from "@/lib/supabase";

/**
 * 앱 행사 상세의 «수정» (운영자 2026-12-01 «관리자는 앱 화면에서도 고칠수 있도록 관리자만 보이는 '수정' 버튼»).
 * 관리자에게만 보인다. 누르면 관리자 «행사 › 고치기» 창이 이 행사로 열리고, 저장·닫기 뒤 이 화면으로 돌아온다.
 */
export function AdminEditButton({ eventId }: { eventId: string }) {
    const [isAdmin, setIsAdmin] = useState(false);

    useEffect(() => {
        let cancelled = false;
        (async () => {
            const { data: { session } } = await supabase.auth.getSession();
            if (!session?.user) return;
            const { data: profile } = await supabase.from("profiles").select("role").eq("id", session.user.id).maybeSingle();
            if (!cancelled && profile?.role === "admin") setIsAdmin(true);
        })();
        return () => { cancelled = true; };
    }, []);

    if (!isAdmin) return null;
    const back = `/events/${eventId}`;
    return (
        <Link href={`/admin/events?edit=${encodeURIComponent(eventId)}&back=${encodeURIComponent(back)}`} prefetch={false}
            className="inline-flex h-9 items-center gap-1 rounded-full border-[1.5px] border-dashed border-ink-soft bg-paper px-3 text-[13px] font-bold text-ink"
            title="관리자에게만 보입니다">
            <Pencil className="h-3.5 w-3.5" aria-hidden />수정
        </Link>
    );
}
