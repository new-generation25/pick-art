"use client";

// 행사 › 새 행사 (specs/026). 운영자는 원본 안내 주소 하나만 붙여 넣는다(운영자 2026-11-29 «행사 > 새 행사는 그냥 주소만 붙여 넣도록해.
// 나머지는 클로드가 다음 처리 때 할 수 있도록. 바로실행 버튼(api)도 만들고»).
// 저장하면 행사를 바로 만들지 않고 event_url_requests 에 요청(대기)으로 남는다. 다음 처리(10:00·16:00) 때 이 PC 의 Claude 예약작업이
// 원문을 읽어 칸을 채우고 기존 검증(add_curated → publish_verified --curated)을 거쳐 공개한다. 확인 못 하면 «보류 — 이유».
// «바로 실행»은 대기 중인 요청의 처리 시각을 지금으로 당긴다(url_requests_run_now) — 예약작업이 30분 안에 집는다. 서버에 API 키를 두지 않는다.
// 제보(/admin/reports «행사로 등록»)에서 넘어오면 ?report=&url=&title=… 로 열린다: 주소 칸을 채우고, 제보 내용은 참고(note)로 남긴다.
// 행사가 공개되면 수집기 도구가 그 제보를 «반영함»으로 닫고 event_id 를 잇는다(주간 쿠폰 집계, specs/020).

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Button, Checkbox, TextInput } from "@mantine/core";
import { Play, RotateCcw, Send, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { clearAdminReadCache } from "@/lib/adminReadCache";
import { dayTime } from "@/lib/adminTime";
import { Card, Empty, ErrorNote, InfoNote, Inset, List, Loading, PageHead, Pill, Row, SectionHead, type Tone } from "@/components/admin/ui";

type Req = {
    id: string; url: string; note: string | null; report_id: string | null; created_at: string; due_at: string;
    status: "queued" | "running" | "done" | "held" | "failed"; started_at: string | null; finished_at: string | null;
    result: { title?: string; event_id?: string; already?: boolean; reason?: string } | null; error: string | null;
};

const URL_OK = /^https?:\/\/\S+\.\S+/;

export default function NewEventPage() {
    return <Suspense fallback={null}><NewEvent /></Suspense>;
}

/** 요청 한 줄의 상태: 배지 + 풀이 */
function stateOf(r: Req, now: number): { tone: Tone; label: string; text: string } {
    if (r.status === "queued") return { tone: "plain", label: "대기", text: Date.parse(r.due_at) > now ? `다음 처리 ${dayTime(r.due_at)}` : "«바로 실행»을 누르면 지금 처리합니다" };
    if (r.status === "running") return { tone: "plain", label: "처리 중", text: `${dayTime(r.started_at)}에 시작` };
    if (r.status === "done") return r.result?.event_id
        ? { tone: "ok", label: "공개됨", text: r.result.already ? "이미 공개된 행사가 있음" : "" }
        : { tone: "ok", label: "끝남", text: r.result?.reason || "" };
    if (r.status === "held") return { tone: "warn", label: "보류", text: r.result?.reason || "이유 없음" };
    return { tone: "bad", label: "실패", text: r.error || "이유 없음" };
}

function NewEvent() {
    const sp = useSearchParams();
    const reportId = sp.get("report");
    // 제보에서 넘어온 내용은 근거가 아니라 단서 — 요청에 참고로 남긴다
    const hint = [sp.get("title") && `제목 ${sp.get("title")}`, (sp.get("start") || sp.get("end")) && `날짜 ${[sp.get("start"), sp.get("end")].filter(Boolean).join("~")}`,
        sp.get("venue") && `장소 ${sp.get("venue")}`, sp.get("region") && `지역 ${sp.get("region")}`].filter(Boolean).join(" · ");
    const [url, setUrl] = useState(() => URL_OK.test(sp.get("url") || "") ? sp.get("url")! : "");
    const [credit, setCredit] = useState("");
    const [showCredit, setShowCredit] = useState(true);
    const [email, setEmail] = useState<string | null>(null);
    const [rows, setRows] = useState<Req[] | null>(null);
    const [readError, setReadError] = useState("");
    const [busy, setBusy] = useState(false);
    const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
    const [now, setNow] = useState(() => Date.now());

    useEffect(() => {
        supabase.auth.getSession().then(({ data }) => setEmail(data.session?.user?.email || null));
        if (!reportId) return;
        supabase.from("reports").select("credit_name").eq("id", reportId).maybeSingle()
            .then(({ data }) => setCredit(((data as { credit_name?: string | null } | null)?.credit_name || "").trim()));
    }, [reportId]);

    const load = useCallback(async () => {
        const { data, error } = await supabase.from("event_url_requests").select("id,url,note,report_id,created_at,due_at,status,started_at,finished_at,result,error")
            .order("created_at", { ascending: false }).limit(30);
        if (error) { setReadError(`맡긴 주소를 읽지 못했습니다: ${error.message}`); return; }
        setReadError(""); setRows((data || []) as Req[]); setNow(Date.now());
    }, []);
    useEffect(() => { (async () => { await load(); })(); }, [load]);
    const open = (rows || []).some(r => r.status === "queued" || r.status === "running");
    useEffect(() => {   // 대기·처리 중인 것이 있으면 1분마다 다시 읽는다
        if (!open) return;
        const t = setInterval(() => { clearAdminReadCache(); void load(); }, 60_000);   // PC 가 바꾼 것을 보려고 기억을 비우고 읽는다
        return () => clearInterval(t);
    }, [open, load]);

    const submit = async () => {
        const u = url.trim();
        if (!URL_OK.test(u)) { setMsg({ ok: false, text: "http:// 또는 https:// 로 시작하는 원본 안내 주소를 넣어 주세요." }); return; }
        setBusy(true); setMsg(null);
        const { error } = await supabase.from("event_url_requests").insert({
            url: u, note: hint ? `제보 참고: ${hint}`.slice(0, 1000) : null, report_id: reportId || null,
            tip_credit: credit && showCredit ? credit.slice(0, 40) : null, requested_by: email,
        });
        setBusy(false);
        if (error) { setMsg({ ok: false, text: `맡기지 못했습니다: ${error.message}` }); return; }
        setUrl(""); setMsg({ ok: true, text: "맡겼습니다. 다음 처리 때 Claude가 원문을 읽어 확인한 뒤 공개합니다. 지금 처리하려면 «바로 실행»을 누르세요." });
        load();
    };

    // «바로 실행»: 서버 API(app/api/admin/url-requests/run)가 한 건씩 그 자리에서 처리한다(운영자 2026-11-29 «바로실행 누르면 API로 처리 하라니까»).
    // id 를 주면 그 한 건(보류·실패한 것 «다시 시도»), 안 주면 대기 중인 것 모두를 차례로
    const runNow = async (id?: string) => {
        const ids = id ? [id] : (rows || []).filter(r => r.status === "queued").map(r => r.id);
        if (!ids.length) return;
        const { data: s } = await supabase.auth.getSession();
        const token = s.session?.access_token;
        if (!token) { setMsg({ ok: false, text: "로그인이 끊겼습니다. 다시 로그인해 주세요." }); return; }
        setBusy(true);
        let done = 0, held = 0, failed = 0;
        for (const [i, rid] of ids.entries()) {
            setMsg({ ok: true, text: `처리 중 ${i + 1}/${ids.length} — Claude가 원문을 읽고 확인합니다(한 건에 20초쯤)` });
            try {
                const r = await fetch("/api/admin/url-requests/run", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ id: rid }) });
                const j = await r.json().catch(() => ({}));
                clearAdminReadCache();   // 서버가 DB 를 바꿨다 — 관리자 읽기 기억을 비운다
                if (j.status === "done") done++; else if (j.status === "held") held++; else failed++;
            } catch { failed++; }
            await load();
        }
        setBusy(false);
        setMsg({ ok: failed === 0, text: `처리 끝 — 공개·닫음 ${done} · 보류 ${held}${failed ? ` · 실패 ${failed}` : ""}. 결과는 아래 목록에 있습니다.` });
    };

    const cancel = async (id: string) => {
        setBusy(true);
        const { error } = await supabase.from("event_url_requests").delete().eq("id", id).in("status", ["queued", "held", "failed"]);
        setBusy(false);
        if (error) { setMsg({ ok: false, text: `지우지 못했습니다: ${error.message}` }); return; }
        load();
    };

    const waiting = (rows || []).filter(r => r.status === "queued").length;

    return (
        <div>
            <PageHead title="새 행사" desc="원본 안내 주소(누리집·예매 페이지)만 붙여 넣으면 Claude가 원문을 읽어 확인한 뒤 공개합니다."
                help={<ul className="m-0 list-disc space-y-1 pl-5">
                    <li>«바로 실행»을 누르면 그 자리에서, 누르지 않으면 다음 정기 처리(매일 10:00·16:00) 때 읽습니다.</li>
                    <li>Claude가 제목·기간·장소·포스터를 채우고, 날짜·링크·중복·포스터를 확인한 뒤 공개합니다. 확인하지 못하면 공개하지 않고 이유를 남깁니다.</li>
                    <li>인스타그램·스레드 주소는 이 길로 읽지 않습니다(인스타 게시물은 계정을 출처에 넣으면 정기 수집이 가져옵니다).</li>
                </ul>} />

            <Card className="mt-3">
                <div className="max-w-2xl">
                    <TextInput id="new-event-url" label="원본 안내 주소" size="md" value={url} onChange={e => setUrl(e.currentTarget.value)} inputMode="url" autoCapitalize="none" autoCorrect="off"
                        onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); if (!busy) submit(); } }}
                        placeholder="https://" />
                    <p className="mt-1 text-[12.5px] leading-relaxed text-ink-soft">인스타그램·스레드 주소는 읽지 않습니다.</p>
                    {reportId && (
                        <Inset className="mt-3">
                            <b>제보에서 넘어왔습니다.</b> {hint ? `참고: ${hint}. ` : ""}행사가 공개되면 이 제보가 «반영함»으로 닫힙니다.
                            {!url && " 제보에 주소가 없으면 원문을 찾아 넣어 주세요."}
                            {credit && <Checkbox mt={8} size="xs" label={`행사 화면에 «제보: ${credit}» 보이기`} checked={showCredit} onChange={e => setShowCredit(e.currentTarget.checked)} />}
                        </Inset>
                    )}
                    <Button className="mt-3" size="xs" onClick={submit} disabled={busy} leftSection={<Send size={14} aria-hidden />}>맡기기</Button>
                    {msg && (msg.ok ? <InfoNote>{msg.text}</InfoNote> : <ErrorNote>{msg.text}</ErrorNote>)}
                </div>
            </Card>

            <SectionHead title="맡긴 주소" n={rows ? rows.length : null} sub="최근 30개까지" right={
                <Button size="xs" variant="default" onClick={() => runNow()} disabled={busy || waiting === 0} leftSection={<Play size={14} aria-hidden />}
                    title={waiting === 0 ? "대기 중인 주소가 없습니다" : "대기 중인 주소를 모두, 다음 정기 처리를 기다리지 않고 지금 처리합니다"}>
                    바로 실행{waiting ? ` (${waiting})` : ""}
                </Button>} />
            {readError && <ErrorNote className="mb-2">{readError}</ErrorNote>}
            {rows === null ? !readError && <Loading />
                : rows.length === 0 ? <Empty>아직 맡긴 주소가 없습니다.</Empty> : (
                    <List>
                        {rows.map(r => {
                            const st = stateOf(r, now), title = r.result?.title;
                            const link = <a href={r.url} target="_blank" rel="noopener noreferrer" className="break-all text-ink-soft">{r.url}</a>;
                            return (
                                <Row key={r.id}
                                    title={title ? (r.result?.event_id ? <Link href={`/events/${r.result.event_id}`} className="text-ink">{title}</Link> : title) : <span className="text-[13.5px] font-semibold">{link}</span>}
                                    badges={<Pill tone={st.tone}>{st.label}</Pill>}
                                    meta={<>
                                        {st.text && <p className="text-ink">{st.text}</p>}
                                        {title && <p>{link}</p>}
                                        <p>맡김 {dayTime(r.created_at)}{r.finished_at ? ` · 처리 ${dayTime(r.finished_at)}` : ""}{r.report_id ? " · 제보에서" : ""}</p>
                                    </>}
                                    right={r.status === "queued" || r.status === "held" || r.status === "failed" ? <>
                                        {r.status !== "queued" && <Button size="xs" variant="default" disabled={busy} onClick={() => runNow(r.id)} leftSection={<RotateCcw size={13} aria-hidden />}>다시 시도</Button>}
                                        <Button size="xs" {...(r.status === "queued" ? { variant: "default" } : { variant: "light", color: "red" })} disabled={busy} onClick={() => cancel(r.id)} leftSection={<X size={13} aria-hidden />}>{r.status === "queued" ? "취소" : "지우기"}</Button>
                                    </> : undefined} />
                            );
                        })}
                    </List>
                )}
        </div>
    );
}
