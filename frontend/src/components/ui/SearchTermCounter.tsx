"use client";

import { useEffect } from "react";
import { sendTrack } from "@/lib/track";
import { cleanRegion, cleanSearchTerm } from "@/lib/usageRules";

/**
 * 검색어 숫자 (2026-12-23 C). 홈·지역 화면의 «찾은 결과» 줄 옆에 두면 그 검색어·지역·결과 수를 날짜별 숫자 하나로 센다.
 * 계정과 잇지 않는다. 이메일·전화번호 모양·주소는 여기서 걸러 보내지 않는다(lib/usageRules cleanSearchTerm, DB 도 한 번 더).
 * 뒤로 가기·새로 고침으로 같은 창에서 되풀이되면 한 번만(sessionStorage). 처리방침 새 판 시행일 전에는 보내지 않는다(lib/track).
 * 화면에는 아무것도 그리지 않는다.
 */
export function SearchTermCounter({ q, region, results }: { q: string; region: string; results: number }) {
    useEffect(() => {
        const term = cleanSearchTerm(q);
        if (!term) return;
        const r = cleanRegion(region);
        try {
            const key = `pica-search-${term}|${r}`;
            if (sessionStorage.getItem(key)) return;
            sessionStorage.setItem(key, "1");
        } catch { /* 저장소를 못 쓰면 그냥 센다 */ }
        sendTrack({ t: "search", q: term, r, n: results });
    }, [q, region, results]);
    return null;
}
