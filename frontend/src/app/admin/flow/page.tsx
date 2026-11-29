"use client";

// 현황 › 수집·공개 흐름(운영자 2026-11-29 «피카 수집공개 흐름도를 피카 관리자 페이지 안에 넣어»).
// 흐름도는 자체 색·글꼴을 가진 한 장짜리 HTML 이라 관리자 화면 스타일과 섞이지 않게 iframe(srcDoc) 안에 보인다.
// 내용은 관리자 토큰을 확인하는 /api/admin/flow 가 내준다(정본 frontend/src/content/pipeline_flow.html).
// iframe 은 스크립트를 막고(sandbox 에 allow-scripts 없음), 높이는 문서 높이에 맞춘다. 안의 링크는 새 탭으로 연다(피카 밖 문서).

import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";

export default function AdminFlowPage() {
    const [html, setHtml] = useState<string | null>(null);
    const [err, setErr] = useState("");
    const ref = useRef<HTMLIFrameElement>(null);

    useEffect(() => {
        (async () => {
            const { data } = await supabase.auth.getSession();
            const token = data.session?.access_token;
            if (!token) { setErr("로그인이 필요합니다."); return; }
            const r = await fetch("/api/admin/flow", { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
            if (!r.ok) { setErr(r.status === 403 ? "관리자만 볼 수 있습니다." : `흐름도를 불러오지 못했습니다(${r.status}).`); return; }
            const text = await r.text();
            // 링크는 새 탭으로(iframe 안에서 다른 페이지가 열리지 않게)
            setHtml(text.replace(/<head([^>]*)>/i, `<head$1><base target="_blank">`));
        })();
    }, []);

    // 문서 높이에 맞춰 iframe 높이를 늘린다(같은 출처 sandbox 라 읽을 수 있다). 창 폭이 바뀌면 다시 잰다
    useEffect(() => {
        const f = ref.current;
        if (!f || !html) return;
        const fit = () => { const d = f.contentDocument; if (d?.documentElement) f.style.height = `${d.documentElement.scrollHeight + 8}px`; };
        f.addEventListener("load", fit);
        window.addEventListener("resize", fit);
        const t = setInterval(fit, 1500);   // 글꼴·그림이 늦게 그려지는 경우
        return () => { f.removeEventListener("load", fit); window.removeEventListener("resize", fit); clearInterval(t); };
    }, [html]);

    return (
        <div className="pt-4">
            <h1 className="pica-display text-[25px] leading-tight text-ink">수집·공개 흐름</h1>
            <p className="mt-0.5 text-[13px] text-ink-soft">피카가 행사를 모으고, 판단하고, 공개하고, 인스타에 올리는 흐름입니다. 관리자만 볼 수 있습니다.</p>
            {err && <p className="pica-err mt-3" role="alert">{err}</p>}
            {!html && !err && <p className="mt-4 text-[13px] text-ink-soft">불러오는 중…</p>}
            {html && (
                <iframe ref={ref} srcDoc={html} title="피카 수집·공개 흐름도" sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
                    className="mt-3 block w-full rounded-[14px] border-0 bg-white" style={{ height: "80vh" }} />
            )}
        </div>
    );
}
