"use client";

// 현황 › 인스타 문안 (운영자 2026-11-29 «문안을 저장하고 이 인스타그램 문안이 들어갈 수 있는 피카앱 페이지를 만들어서 넣어(수정 가능하도록)»,
// 문화정보 수집 세션이 전달). 표 insta_templates(관리자만 읽고 고침, 마이그레이션 20261129180000).
// 인스타 회차 에이전트는 collector/tools/insta_state.py template <key> 로 같은 표를 읽으므로, 여기서 저장하면 다음 회차부터 그 문안으로 보낸다.
// 줄바꿈은 그대로 저장한다. 〈행사명〉 같은 꺾쇠 자리는 보낼 때 실제 값으로 바꾸는 자리라 지우지 않는다.

import { useCallback, useEffect, useState } from "react";
import { Save } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAdmin } from "@/components/admin/AdminShell";

type Tpl = { key: string; title: string; body: string; note: string | null; sort: number; updated_at: string; updated_by: string | null };

const fmt = (iso: string) => new Date(iso).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Seoul" });

function Editor({ t, by, onSaved }: { t: Tpl; by: string; onSaved: (t: Tpl) => void }) {
    const [body, setBody] = useState(t.body);
    const [busy, setBusy] = useState(false);
    const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
    const dirty = body !== t.body;
    // 꺾쇠 자리(〈행사명〉 등)가 원래 문안에 있었는데 고친 문안에서 빠졌으면 저장 전에 알린다
    const slots = (s: string) => [...new Set(s.match(/〈[^〉]+〉/g) || [])];
    const lost = slots(t.body).filter(x => !body.includes(x));

    const save = async () => {
        if (!body.trim()) { setMsg({ ok: false, text: "문안이 비어 있습니다." }); return; }
        setBusy(true); setMsg(null);
        const { data, error } = await supabase.from("insta_templates")
            .update({ body, updated_at: new Date().toISOString(), updated_by: by || null })
            .eq("key", t.key).select("key,title,body,note,sort,updated_at,updated_by");
        setBusy(false);
        if (error || !data?.length) { setMsg({ ok: false, text: `저장하지 못했습니다: ${error?.message || "관리자 권한을 확인해 주세요"}` }); return; }
        onSaved(data[0] as Tpl);
        setMsg({ ok: true, text: "저장했습니다. 다음 인스타 회차부터 이 문안으로 보냅니다." });
    };

    return (
        <section className="rounded-[14px] bg-card p-4 shadow-[0_1px_4px_rgba(30,26,21,.08)]" aria-label={t.title}>
            <div className="flex flex-wrap items-baseline gap-x-2">
                <h2 className="text-[16px] font-bold text-ink">{t.title}</h2>
                <code className="text-[12px] text-ink-soft">{t.key}</code>
            </div>
            {t.note && <p className="mt-1 whitespace-pre-wrap text-[13px] leading-relaxed text-ink-soft">{t.note}</p>}
            <textarea value={body} onChange={e => setBody(e.currentTarget.value)} rows={Math.min(18, Math.max(4, body.split("\n").length + 1))}
                aria-label={`${t.title} 문안`}
                className="mt-2.5 w-full rounded-[10px] border border-line bg-card px-3 py-2.5 text-[15px] leading-relaxed text-ink" />
            {lost.length > 0 && <p className="mt-1 text-[13px] font-semibold text-[#9a4b12]">바꿀 자리 {lost.join(" · ")} 가 빠졌습니다. 보낼 때 행사 이름이 들어갈 자리라 지우지 않는 것이 좋습니다.</p>}
            <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className="text-[12px] text-ink-soft">{body.length}자 · 마지막 저장 {fmt(t.updated_at)}{t.updated_by ? ` · ${t.updated_by.split("@")[0]}` : ""}</span>
                <span className="ml-auto flex gap-2">
                    {dirty && <button type="button" disabled={busy} onClick={() => { setBody(t.body); setMsg(null); }} className="h-9 rounded-full px-3 text-[13.5px] font-semibold text-ink-soft">되돌리기</button>}
                    <button type="button" disabled={busy || !dirty} onClick={save}
                        className="flex h-9 items-center gap-1.5 rounded-full bg-accent px-4 text-[13.5px] font-bold text-on-accent disabled:opacity-50"><Save size={15} aria-hidden />저장</button>
                </span>
            </div>
            {msg && <p className={`mt-1.5 text-[13px] font-semibold ${msg.ok ? "text-accent" : "pica-err"}`} role={msg.ok ? "status" : "alert"}>{msg.text}</p>}
        </section>
    );
}

export default function InstaTemplatesPage() {
    const { email } = useAdmin();
    const [rows, setRows] = useState<Tpl[] | null>(null);
    const [err, setErr] = useState("");
    const load = useCallback(async () => {
        const { data, error } = await supabase.from("insta_templates").select("key,title,body,note,sort,updated_at,updated_by").order("sort");
        if (error) { setErr(`문안을 읽지 못했습니다: ${error.message}`); return; }
        setRows((data || []) as Tpl[]);
    }, []);
    useEffect(() => { (async () => { await load(); })(); }, [load]);

    return (
        <div className="max-w-2xl pt-4">
            <h1 className="pica-display text-[25px] leading-tight text-ink">인스타 문안</h1>
            <p className="mt-0.5 text-[13px] leading-relaxed text-ink-soft">
                인스타 회차가 보내는 DM 문안입니다. 고쳐 저장하면 다음 회차부터 이 문안으로 보냅니다. 줄바꿈은 그대로 들어갑니다.
                <b className="text-ink"> 〈행사명〉처럼 꺾쇠로 싼 자리는 보낼 때 실제 행사 이름으로 바뀌는 자리라 그대로 두세요.</b>
            </p>
            {err && <p className="pica-err mt-3" role="alert">{err}</p>}
            {rows === null ? <p className="mt-4 text-[13px] text-ink-soft">불러오는 중…</p>
                : rows.length === 0 ? <p className="mt-4 text-[13px] text-ink-soft">저장된 문안이 없습니다.</p>
                    : <div className="mt-4 flex flex-col gap-3">{rows.map(t => <Editor key={t.key} t={t} by={email} onSaved={n => setRows(prev => (prev || []).map(x => x.key === n.key ? n : x))} />)}</div>}
        </div>
    );
}
