"use client";
// SNS 관리 화면들이 같은 방식으로 ops_snapshots 한 줄을 읽는다(관리자만 읽는 기존 정책 그대로)
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

export function useSnapshot(name: string) {
    const [state, setState] = useState<{ data: unknown; updatedAt: string | null; error: string; loading: boolean }>(
        { data: null, updatedAt: null, error: "", loading: true });
    const [tick, setTick] = useState(0);
    useEffect(() => {
        let cancelled = false;
        (async () => {
            const { data, error } = await supabase.from("ops_snapshots").select("data,updated_at").eq("name", name).maybeSingle();
            if (cancelled) return;
            setState({ data: data?.data ?? null, updatedAt: (data?.updated_at as string) || null, error: error ? error.message : "", loading: false });
        })();
        return () => { cancelled = true; };
    }, [name, tick]);
    /** 다시 읽기(쓰레드 예약 글을 PC 가 고친 뒤 새 자료를 받는다) */
    const reload = useCallback(() => setTick(t => t + 1), []);
    return { ...state, reload };
}

/** «12/23 18:22 기준» (한국 시각) */
export function basisLabel(iso: string | null): string {
    if (!iso) return "자료가 아직 올라오지 않았습니다";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return `자료 기준 ${d.toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Seoul" })}`;
}
