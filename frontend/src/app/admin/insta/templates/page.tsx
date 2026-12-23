"use client";

// SNS 관리 › 인스타 문안(2026-12-24 현황에서 옮김 — 고치면 실제 나가는 글이 바뀌는 작업 화면) (운영자 2026-11-29 «문안을 저장하고 이 인스타그램 문안이 들어갈 수 있는 피카앱 페이지를 만들어서 넣어(수정 가능하도록)»,
// 문화정보 수집 세션이 전달). 표 insta_templates(관리자만 읽고 고침, 마이그레이션 20261129180000).
// 인스타 회차 에이전트는 collector/tools/insta_state.py template <key> 로 같은 표를 읽으므로, 여기서 저장하면 다음 회차부터 그 문안으로 보낸다.
// 줄바꿈은 그대로 저장한다. 〈행사명〉 같은 꺾쇠 자리는 보낼 때 실제 값으로 바꾸는 자리라 지우지 않는다.
// 문안은 접힌 줄로 보이고 누르면 그 자리에 편집 칸이 열린다. 고친 것이 남은 줄은 접히지 않는다.

import { useCallback, useEffect, useState } from "react";
import { Button } from "@mantine/core";
import { Save } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { dayTime } from "@/lib/adminTime";
import { useAdmin } from "@/components/admin/AdminShell";
import { Empty, ErrorNote, List, Loading, PageHead, Pill, Row } from "@/components/admin/ui";

type Tpl = { key: string; title: string; body: string; note: string | null; sort: number; updated_at: string; updated_by: string | null };

function Editor({ t, by, onSaved }: { t: Tpl; by: string; onSaved: (t: Tpl) => void }) {
    const [body, setBody] = useState(t.body);
    const [busy, setBusy] = useState(false);
    const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
    const [open, setOpen] = useState(false);
    const dirty = body !== t.body;
    // 고친 채 창을 닫거나 새로 읽으면 브라우저가 한 번 묻는다
    useEffect(() => {
        if (!dirty) return;
        const ask = (ev: BeforeUnloadEvent) => ev.preventDefault();
        window.addEventListener("beforeunload", ask);
        return () => window.removeEventListener("beforeunload", ask);
    }, [dirty]);
    const toggle = () => { if (!dirty) setOpen(v => !v); };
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
        <Row title={t.title} titleLabel={`${t.title} ${open ? "접기" : "고치기"}`} expanded={open} onOpen={toggle}
            badges={dirty && <Pill tone="warn">저장 안 됨</Pill>}
            meta={<>
                {t.note && <span className={open ? "block whitespace-pre-wrap" : "line-clamp-1"}>{t.note}</span>}
                <span className="block text-[12.5px]">{body.length}자 · 마지막 저장 {dayTime(t.updated_at)}{t.updated_by ? ` · ${t.updated_by.split("@")[0]}` : ""}</span>
            </>}
            right={<Button variant="default" size="xs" radius="xl" aria-expanded={open} disabled={dirty} onClick={toggle}
                title={dirty ? "저장하거나 되돌린 뒤 접을 수 있습니다" : undefined}>{open ? "접기" : "고치기"}</Button>}>
            {open && (
                <div className="mt-2.5 max-w-[720px] cursor-default" onClick={ev => ev.stopPropagation()}>
                    <textarea value={body} onChange={e => setBody(e.currentTarget.value)} rows={Math.min(18, Math.max(4, body.split("\n").length + 1))}
                        aria-label={`${t.title} 문안`}
                        className="w-full rounded-[10px] border border-line bg-card px-3 py-2.5 text-[15px] leading-relaxed text-ink" />
                    {lost.length > 0 && <p className="mt-1 text-[13px] font-semibold text-warn">바꿀 자리 {lost.join(" · ")} 가 빠졌습니다. 보낼 때 행사 이름이 들어갈 자리라 지우지 않는 것이 좋습니다.</p>}
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                        <span className="text-[12px] text-ink-soft">PC가 부르는 이름 <code>{t.key}</code></span>
                        <span className="ml-auto flex gap-2">
                            {dirty && <Button variant="subtle" color="gray" size="xs" radius="xl" disabled={busy} onClick={() => { setBody(t.body); setMsg(null); }}>되돌리기</Button>}
                            <Button size="xs" radius="xl" disabled={busy || !dirty} onClick={save} leftSection={<Save size={14} aria-hidden />}>저장</Button>
                        </span>
                    </div>
                    {msg && (msg.ok ? <p className="mt-1.5 text-[13px] font-semibold text-accent" role="status">{msg.text}</p> : <ErrorNote className="mt-1.5">{msg.text}</ErrorNote>)}
                </div>
            )}
        </Row>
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
        <div>
            <PageHead title="인스타 문안" desc="인스타 회차가 보내는 DM 문안입니다. 고쳐 저장하면 다음 회차부터 이 문안으로 보냅니다."
                help={<p>줄바꿈은 그대로 들어갑니다. <b className="text-ink">〈행사명〉처럼 꺾쇠로 싼 자리는 보낼 때 실제 행사 이름으로 바뀌는 자리라 그대로 두세요.</b></p>} />
            {err ? <ErrorNote>{err}</ErrorNote>
                : rows === null ? <Loading />
                    : rows.length === 0 ? <Empty>저장된 문안이 없습니다.</Empty>
                        : <List className="mt-3">{rows.map(t => <Editor key={t.key} t={t} by={email} onSaved={n => setRows(prev => (prev || []).map(x => x.key === n.key ? n : x))} />)}</List>}
        </div>
    );
}
