"use client";

// 출처·단체 › 공간 설문 — 공간 안내 설문(specs/033) 결과 (2026-12-23 운영자 «이 항목이 출처 단체에 들어가야 하지 않겠어?», «내가 확인을 눌러야 한다고?»).
// 시안 docs/partner/venue_survey_report_mock.html 을 옮겼다. 응답마다 «확인·반려»를 누르지 않는다: 공간이 쓰고 동의한 답은 바로 쓸 수 있는 답이고,
// 그대로 실을 수 없는 것만 «살펴볼 것»에 자동으로 모인다(lib/venueSurveyReport). 숫자는 DB 에서 센다(시험 응답 뺌).
// 쓰는 것: «기타»(설문 밖에서 받은 내용, venue_surveys.extra)와 «페이지 만들지 않음»(venue_survey_invites.no_page_note). 두 표는 RLS 로 관리자만 읽고 고친다.
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { SURVEY_V2 } from "@/lib/venueSurveyDefV2";
import { VenueSurveyAdmin } from "@/components/admin/VenueSurveyAdmin";
import type { Confirm, TypeId } from "@/lib/venueSurveyV2";
import {
    GROUPS, analyze, byDay, byType, isTestResponse, questionStats, showAnswer, storyItems, todos,
    type ExtraItem, type NoPage, type Resp, type Sent,
} from "@/lib/venueSurveyReport";

const def = SURVEY_V2;
type Invite = { token: string; venue_id: string | null; target_name: string; type: string | null; region: string | null; source: string; prefill: Record<string, { value?: string }> | null; sent_at: string | null; no_page_note: string | null };
type Survey = { id: string; invite_token: string | null; type: string | null; answers: Record<string, unknown> | null; confirm: Confirm | null; photos: string[] | null; photo_consent: boolean; self_name: string | null; part1_at: string | null; part2_at: string | null; extra: ExtraItem[] | null };

const kst = (iso: string) => new Date(new Date(iso).getTime() + 9 * 3600 * 1000).toISOString().slice(0, 16).replace("T", " ");
const md = (s: string) => s.slice(5, 10).replace("-", "/");
const typeName = (t: string | null) => def.types.find(x => x.id === t)?.label || "유형 없음";
const card = "rounded-2xl bg-card p-4 shadow-[0_1px_4px_rgba(30,26,21,.1)]";
const h2 = "pica-display mt-8 text-[19px] text-ink";
const field = "h-10 rounded-xl border border-line bg-paper px-3 text-[14px] text-ink";

export default function AdminVenueSurveyPage() {
    const [inv, setInv] = useState<Invite[]>([]);
    const [sv, setSv] = useState<Survey[]>([]);
    const [addr, setAddr] = useState<Map<string, string>>(new Map());
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [group, setGroup] = useState(0);
    const [names, setNames] = useState(false);
    const [now] = useState(() => kst(new Date().toISOString()));

    const load = useCallback(async () => {
        const [i, s] = await Promise.all([
            supabase.from("venue_survey_invites").select("token,venue_id,target_name,type,region,source,prefill,sent_at,no_page_note").limit(1000),
            supabase.from("venue_surveys").select("id,invite_token,type,answers,confirm,photos,photo_consent,self_name,part1_at,part2_at,extra").not("part1_at", "is", null).limit(1000),
        ]);
        if (i.error || s.error) { setError(`설문을 읽지 못했습니다: ${(i.error || s.error)?.message}`); setLoading(false); return; }
        const invites = (i.data || []) as Invite[];
        const ids = [...new Set(invites.map(x => x.venue_id).filter(Boolean))] as string[];
        const vs = ids.length ? await supabase.from("venues").select("id,address").in("id", ids) : { data: [] };
        setAddr(new Map(((vs.data || []) as { id: string; address: string | null }[]).filter(v => v.address).map(v => [v.id, v.address as string])));
        setInv(invites);
        setSv((s.data || []) as Survey[]);
        setLoading(false);
    }, []);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 처음 한 번 읽는다
    useEffect(() => { load(); }, [load]);

    const byTok = useMemo(() => new Map(inv.map(x => [x.token, x])), [inv]);
    const rs: Resp[] = useMemo(() => sv.flatMap(s => {
        const iv = s.invite_token ? byTok.get(s.invite_token) : undefined;
        const nm = iv?.target_name || s.self_name || "(이름 없음)";
        if (isTestResponse(iv?.source, nm)) return [];
        return [{
            id: s.id, nm, type: (s.type || iv?.type || null) as TypeId | null, region: iv?.region || "", p1: kst(s.part1_at as string), p2: s.part2_at ? kst(s.part2_at) : null,
            photos: (s.photos || []).length, photoConsent: !!s.photo_consent, answers: s.answers || {}, confirm: s.confirm || {}, prefill: iv?.prefill || {},
            extra: Array.isArray(s.extra) ? s.extra : [], venueAddress: iv?.venue_id ? addr.get(iv.venue_id) || null : null,
        }];
    }).sort((a, b) => b.p1.localeCompare(a.p1)), [sv, byTok, addr]);
    const sent: Sent[] = useMemo(() => inv.filter(x => x.sent_at && !isTestResponse(x.source, x.target_name)).map(x => ({ nm: x.target_name, type: x.type, sentAt: kst(x.sent_at as string) })), [inv]);
    const noPage: NoPage[] = useMemo(() => inv.filter(x => x.no_page_note).map(x => ({ nm: x.target_name, note: x.no_page_note as string })), [inv]);
    const todo = useMemo(() => todos(def, rs, noPage), [rs, noPage]);
    const fixed = useMemo(() => rs.flatMap(r => analyze(def, r).fixed.map(x => ({ nm: r.nm, ...x }))).sort((a, b) => Number(b.label === "주소") - Number(a.label === "주소")), [rs]);
    const story = useMemo(() => storyItems(def), []);

    if (loading) return <p className="py-10 text-center text-ink-soft">불러오는 중…</p>;

    const last = rs[0]?.p1 || "";
    const first = (sent.map(s => s.sentAt).sort()[0] || rs.map(r => r.p1).sort()[0] || now).slice(0, 10);
    const days = byDay(rs, first, now.slice(0, 10));
    const quiet = last ? days.filter(d => d.day > last.slice(0, 10)).length : 0;
    const types = byType(def, rs, sent);
    const maxT = Math.max(1, ...types.map(t => Math.max(t.sent, t.answered)));
    const qstats = questionStats(def, rs, GROUPS[group]);

    return (
        <div className="pb-12 pt-4">
            <h1 className="pica-display text-[25px] leading-tight text-ink">공간 설문 결과</h1>
            <p className="mt-0.5 text-[13px] text-ink-soft">{now} 기준 · 응답마다 확인을 누르지 않습니다. 그대로 실을 수 없는 것만 «살펴볼 것»에 모입니다.</p>
            {error && <p className="mt-3 font-semibold text-red-700">{error}</p>}

            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
                <Stat label="답한 곳" value={`${rs.length}`} sub={sent.length ? `보낸 ${sent.length}곳 · 응답률 ${(rs.length / sent.length * 100).toFixed(1)}%` : "보낸 기록이 아직 DB에 없습니다"} />
                <Stat label="2부까지 낸 곳" value={`${rs.filter(r => r.p2).length}`} />
                <Stat label="받은 사진" value={`${rs.reduce((a, r) => a + r.photos, 0)}장`} />
                <Stat label="살펴볼 것" value={`${todo.length}건`} />
                <Stat label="마지막 답" value={last ? md(last) : "—"} />
            </div>
            <p className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[13px] text-ink-soft">
                <b className="text-ink">날짜별 받은 답</b>
                {days.map(d => <span key={d.day}>{md(d.day)} <b className="pica-num text-ink">{d.n}</b>곳</span>)}
                {quiet > 0 && <span>마지막 답 뒤로 {quiet}일째 새 답이 없습니다.</span>}
            </p>

            <h2 className={h2}>유형별 응답</h2>
            <div className={`${card} mt-3 grid gap-2`}>
                {types.map(t => (
                    <div key={t.label} className="grid grid-cols-[minmax(0,11rem)_1fr_auto] items-center gap-2 text-[13.5px]">
                        <span className="truncate text-ink">{t.label}</span>
                        <div className="relative h-3 rounded-full bg-paper" title={`${t.label}: 보낸 ${t.sent}곳, 답한 ${t.answered}곳`}>
                            <span className="absolute inset-y-0 left-0 rounded-full bg-line" style={{ width: `${t.sent / maxT * 100}%` }} />
                            <span className="absolute inset-y-0 left-0 rounded-full bg-accent" style={{ width: `${t.answered / maxT * 100}%` }} />
                        </div>
                        <span className="pica-num text-ink-soft">{sent.length ? `${t.sent}곳 중 ${t.answered}곳` : `${t.answered}곳`}</span>
                    </div>
                ))}
            </div>

            <h2 className={h2}>문항별 집계</h2>
            <div className="mt-3 flex flex-wrap gap-2">
                {GROUPS.map((g, i) => {
                    const n = rs.filter(r => r.type && g.types.includes(r.type)).length;
                    return <button key={g.label} type="button" disabled={!n} aria-pressed={i === group} onClick={() => setGroup(i)}
                        className={`h-9 rounded-full px-3.5 text-[13.5px] font-bold disabled:opacity-40 ${i === group ? "bg-[var(--pk-ink)] text-[var(--pk-paper)]" : "bg-card text-ink shadow-[0_1px_5px_rgba(30,26,21,.13)]"}`}>{g.label} {n ? `${n}곳` : "답 없음"}</button>;
                })}
                <button type="button" aria-pressed={names} onClick={() => setNames(v => !v)} className="h-9 rounded-full px-3.5 text-[13.5px] font-semibold text-accent underline underline-offset-4">{names ? "공간 이름 접기" : "공간 이름 모두 보기"}</button>
            </div>
            {qstats.map(sec => (
                <div key={sec.section}>
                    <p className="mt-4 text-[13px] font-bold text-ink-soft">{sec.section}</p>
                    <div className="mt-2 grid gap-2 md:grid-cols-2">
                        {sec.qs.map(q => (
                            <div key={q.id} className={card}>
                                <h3 className="text-[14.5px] font-bold text-ink">{q.q}</h3>
                                <p className="mt-0.5 text-[12.5px] text-ink-soft">{q.answered ? `${q.answered}곳이 답함${q.multi ? " · 여러 개 고름" : ""}` : ""}{q.answered > 1 && q.options[0]?.who.length === q.answered ? ` · ${q.answered}곳 모두 같은 답` : ""}</p>
                                <ul className="mt-2 grid gap-1.5">
                                    {q.options.map(o => (
                                        <li key={o.option} title={o.who.join(", ")}>
                                            <div className="flex justify-between gap-2 text-[13.5px]"><span className="text-ink">{o.option}</span><span className="pica-num shrink-0 text-ink-soft">{q.answered}곳 중 {o.who.length}곳</span></div>
                                            <div className="mt-0.5 h-1.5 rounded-full bg-paper"><div className="h-full rounded-full bg-accent" style={{ width: `${o.who.length / q.answered * 100}%` }} /></div>
                                            {names && <p className="mt-0.5 text-[12px] text-ink-soft">{o.who.join(", ")}</p>}
                                        </li>
                                    ))}
                                </ul>
                                {q.pre.length > 0 && <p className="mt-2 text-[12.5px] text-ink-soft"><b>미리 채운 값 확인 {q.pre.length}곳</b> · {q.pre.map(p => `${p.nm} «${p.value}»`).join(" / ")}</p>}
                                {q.missing.length > 0 && <p className="mt-1 text-[12.5px] text-ink-soft">답 없음 {q.missing.length}곳 · {q.missing.join(", ")}</p>}
                            </div>
                        ))}
                    </div>
                </div>
            ))}
            <p className="mt-3 text-[12.5px] text-ink-soft">글·숫자로 적은 답은 아래 «공간별 답»에 있습니다.</p>

            <h2 className={h2}>살펴볼 것 <span className="pica-num text-accent">{todo.length}</span></h2>
            {todo.length === 0 ? <p className="mt-2 text-[14px] text-ink-soft">그대로 실을 수 없는 답이 없습니다.</p> : (
                <ul className="mt-3 grid gap-2">
                    {todo.map((t, i) => (
                        <li key={i} className={`${card} flex flex-wrap items-start justify-between gap-2`}>
                            <div className="min-w-0"><p className="text-[14.5px] font-bold text-ink">{t.nm}</p><p className="text-[14px] text-ink">{t.what}</p><p className="text-[12.5px] text-ink-soft">{t.detail}</p></div>
                            <span className={`shrink-0 rounded-full px-2.5 py-1 text-[12.5px] font-bold ${t.tone === "ask" ? "bg-[#fff1e0] text-[#8a4b00]" : "bg-paper text-ink-soft"}`}>{t.badge}</span>
                        </li>
                    ))}
                </ul>
            )}

            <h2 className={h2}>공간이 고쳐 준 정보 <span className="pica-num text-accent">{fixed.length}</span></h2>
            <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[560px] text-[13.5px]">
                    <thead><tr className="text-left text-ink-soft"><th className="py-1 pr-2">공간</th><th className="pr-2">항목</th><th className="pr-2">미리 채운 값</th><th>고쳐 준 값</th></tr></thead>
                    <tbody>{fixed.map((x, i) => (
                        <tr key={i} className="border-t border-line align-top"><td className="py-1.5 pr-2 font-semibold">{x.nm}</td><td className="pr-2">{x.label}</td><td className="pr-2 text-ink-soft line-through decoration-line">{x.old}</td><td>{x.now}</td></tr>
                    ))}</tbody>
                </table>
            </div>

            <h2 className={h2}>기타 — 설문 밖에서 받은 내용</h2>
            <div className="mt-3 grid gap-3">
                {rs.filter(r => r.extra.length).map(r => (
                    <div key={r.id} className={card}>
                        <h3 className="text-[15px] font-bold text-ink">{r.nm}</h3>
                        <dl className="mt-2 grid gap-1.5">
                            {r.extra.map((x, i) => (
                                <div key={i} className="grid grid-cols-[minmax(0,10rem)_1fr_auto] gap-2 text-[13.5px]">
                                    <dt className="text-ink-soft">{x.label}</dt>
                                    <dd className="text-ink">{x.value}{x.source && <span className="block text-[12px] text-ink-soft">{x.source}</span>}
                                        {/* public: 참이면 공간 페이지 기본 정보에 싣는다(12/23). 누르면 바뀐다 */}
                                        <button type="button" className={`mt-0.5 rounded-full px-2 py-0.5 text-[11.5px] font-bold ${x.public ? "bg-[#e6f4ea] text-[#1e6b35]" : "bg-paper text-ink-soft"}`}
                                            onClick={async () => { const next = r.extra.map((y, j) => (j === i ? { ...y, public: !y.public } : y)); const { error: e } = await supabase.from("venue_surveys").update({ extra: next }).eq("id", r.id); if (e) setError(`저장하지 못했습니다: ${e.message}`); else load(); }}>
                                            {x.public ? "페이지에 실음" : "페이지에 안 실음"}
                                        </button></dd>
                                    <button type="button" aria-label={`${r.nm} «${x.label}» 지우기`} className="h-7 w-7 rounded-full text-ink-soft hover:bg-paper"
                                        onClick={async () => { if (!window.confirm(`«${x.label}» 줄을 지울까요?`)) return; const next = r.extra.filter((_, j) => j !== i); const { error: e } = await supabase.from("venue_surveys").update({ extra: next }).eq("id", r.id); if (e) setError(`지우지 못했습니다: ${e.message}`); else load(); }}>×</button>
                                </div>
                            ))}
                        </dl>
                    </div>
                ))}
                <ExtraForm rs={rs} onSaved={load} onError={setError} />
            </div>

            <h2 className={h2}>소개 글과 한마디</h2>
            <div className="mt-3 grid gap-2 md:grid-cols-2">
                {rs.map(r => [r, story.filter(it => r.answers[it.id] !== undefined && String(r.answers[it.id]).trim())] as const).filter(([, q]) => q.length).map(([r, q]) => (
                    <div key={r.id} className={card}>
                        <h3 className="flex flex-wrap items-center gap-2 text-[15px] font-bold text-ink">{r.nm}
                            {r.answers.c_publish_consent === true ? <span className="rounded-full bg-[#e6f4ea] px-2 py-0.5 text-[12px] text-[#1e6b35]">싣는 데 동의함</span> : <span className="rounded-full bg-[#fff1e0] px-2 py-0.5 text-[12px] text-[#8a4b00]">동의 표시 없음</span>}</h3>
                        <dl className="mt-2 grid gap-2">{q.map(it => <div key={it.id}><dt className="text-[12.5px] text-ink-soft">{it.q}</dt><dd className="whitespace-pre-wrap text-[14px] text-ink">{String(r.answers[it.id])}</dd></div>)}</dl>
                    </div>
                ))}
            </div>

            <h2 className={h2}>공간별 답</h2>
            <div className="mt-3 grid gap-2">
                {rs.map(r => <PlaceAnswers key={r.id} r={r} />)}
            </div>

            <h2 className={h2}>초대 링크</h2>
            <details className={`${card} mt-3`}>
                <summary className="cursor-pointer text-[14px] font-semibold text-ink">링크 복사·끊기, 답한 분과 연락처 (공간마다)</summary>
                <VenueSurveyAdmin review={false} />
            </details>

            <h2 className={h2}>페이지를 만들지 않을 공간</h2>
            <NoPageForm inv={inv} onSaved={load} onError={setError} />
            <p className="mt-6 text-[12px] text-ink-soft">설문 판 {def.version} · 응답 venue_surveys · 보낸 기록 venue_survey_invites.sent_at</p>
        </div>
    );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
    return (
        <div className="rounded-xl bg-card p-3 shadow-[0_1px_4px_rgba(30,26,21,.08)]">
            <p className="text-[12px] text-ink-soft">{label}</p>
            <p className="pica-num text-[21px] font-bold text-ink">{value}</p>
            {sub && <p className="text-[11.5px] leading-snug text-ink-soft">{sub}</p>}
        </div>
    );
}

function PlaceAnswers({ r }: { r: Resp }) {
    const { pre } = analyze(def, r);
    const secs = def.sections.filter(s => !r.type || s.applies.includes(r.type));
    const rowsNoItem = Object.entries(r.confirm).filter(([k]) => !(def.prefill_fields.find(p => p.key === k)?.items || []).some(id => secs.some(s => s.items.some(i => i.id === id))));
    return (
        <details className={card}>
            <summary className="cursor-pointer text-[14px]"><b className="text-ink">{r.nm}</b> <span className="text-ink-soft">{typeName(r.type)}{r.region ? ` · ${r.region}` : ""} · 1부 {md(r.p1)}{r.p2 ? ` · 2부 ${md(r.p2)}` : ""} · 답 {Object.keys(r.answers).length}개</span>{r.extra.length > 0 && <span className="ml-2 rounded-full bg-[#e6f4ea] px-2 py-0.5 text-[12px] text-[#1e6b35]">기타 있음</span>}</summary>
            <div className="mt-3 grid gap-3 text-[13.5px]">
                {rowsNoItem.length > 0 && <Dl title="미리 채운 기본 정보" rows={rowsNoItem.map(([k, x]) => [def.prefill_fields.find(p => p.key === k)?.label || k, x.status === "confirmed" ? `맞다고 확인 · ${r.prefill[k]?.value || ""}` : x.status === "corrected" ? `고침 · ${x.value || "값 없음"}` : x.status === "unknown" ? "모르겠다고 함" : "공연마다 다름"])} />}
                {secs.map(s => {
                    const q = s.items.filter(i => i.kind !== "photo" && (r.answers[i.id] !== undefined || pre[i.id] !== undefined));
                    return q.length ? <Dl key={s.id} title={`${s.part}부 · ${s.label}`} rows={q.map(i => [i.q, r.answers[i.id] !== undefined ? showAnswer(r.answers[i.id]) : `맞다고 확인 · ${pre[i.id]}`])} /> : null;
                })}
                {r.photos > 0 && <p className="text-ink-soft">사진 {r.photos}장 · 사용 동의 {r.photoConsent ? "함" : "안 함"}</p>}
                {r.extra.length > 0 && <Dl title="기타" rows={r.extra.map(x => [x.label, x.value])} />}
            </div>
        </details>
    );
}

function Dl({ title, rows }: { title: string; rows: [string, string][] }) {
    return (
        <div>
            <p className="text-[12.5px] font-bold text-ink-soft">{title}</p>
            <dl className="mt-1 grid gap-1">{rows.map(([k, v], i) => <div key={i} className="grid gap-x-3 sm:grid-cols-[minmax(0,16rem)_1fr]"><dt className="text-ink-soft">{k}</dt><dd className="whitespace-pre-wrap break-words text-ink">{v}</dd></div>)}</dl>
        </div>
    );
}

function ExtraForm({ rs, onSaved, onError }: { rs: Resp[]; onSaved: () => void; onError: (s: string) => void }) {
    const [id, setId] = useState("");
    const [label, setLabel] = useState("");
    const [value, setValue] = useState("");
    const [source, setSource] = useState("");
    const [pub, setPub] = useState(false);
    const [busy, setBusy] = useState(false);
    const save = async () => {
        const r = rs.find(x => x.id === id);
        if (!r || !label.trim() || !value.trim()) return;
        setBusy(true);
        const next = [...r.extra, { label: label.trim().slice(0, 60), value: value.trim().slice(0, 500), source: source.trim().slice(0, 120) || undefined, at: new Date().toISOString(), public: pub }];
        const { error } = await supabase.from("venue_surveys").update({ extra: next }).eq("id", r.id);
        setBusy(false);
        if (error) { onError(`기타를 저장하지 못했습니다: ${error.message}`); return; }
        setLabel(""); setValue(""); onSaved();
    };
    return (
        <div className={`${card} grid gap-2`}>
            <p className="text-[14px] font-bold text-ink">기타 더하기</p>
            <div className="grid gap-2 sm:grid-cols-[minmax(0,12rem)_minmax(0,10rem)_1fr]">
                <select aria-label="공간" value={id} onChange={e => setId(e.currentTarget.value)} className={field}>
                    <option value="">공간 고르기</option>
                    {rs.map(r => <option key={r.id} value={r.id}>{r.nm}</option>)}
                </select>
                <input aria-label="항목" placeholder="항목 (예: 대관료)" value={label} onChange={e => setLabel(e.currentTarget.value)} className={field} />
                <input aria-label="내용" placeholder="내용 (예: 별도 문의)" value={value} onChange={e => setValue(e.currentTarget.value)} className={field} />
            </div>
            <div className="flex flex-wrap gap-2">
                <input aria-label="받은 곳" placeholder="받은 곳 (예: 인스타 DM 12/23)" value={source} onChange={e => setSource(e.currentTarget.value)} className={`${field} min-w-0 flex-1`} />
                <label className="flex h-10 items-center gap-1.5 text-[13.5px] text-ink"><input type="checkbox" checked={pub} onChange={e => setPub(e.currentTarget.checked)} />공간 페이지에 싣기</label>
                <button type="button" disabled={busy || !id || !label.trim() || !value.trim()} onClick={save} className="h-10 rounded-full bg-accent px-4 text-[14px] font-bold text-on-accent disabled:opacity-40">{busy ? "저장 중…" : "더하기"}</button>
            </div>
        </div>
    );
}

function NoPageForm({ inv, onSaved, onError }: { inv: Invite[]; onSaved: () => void; onError: (s: string) => void }) {
    const [token, setToken] = useState("");
    const [note, setNote] = useState("");
    const marked = inv.filter(x => x.no_page_note);
    const set = async (t: string, v: string | null) => {
        const { error } = await supabase.from("venue_survey_invites").update({ no_page_note: v }).eq("token", t);
        if (error) onError(`저장하지 못했습니다: ${error.message}`); else { setToken(""); setNote(""); onSaved(); }
    };
    return (
        <div className={`${card} mt-3 grid gap-2`}>
            {marked.length === 0 ? <p className="text-[13.5px] text-ink-soft">없습니다.</p> : marked.map(x => (
                <div key={x.token} className="flex flex-wrap items-start justify-between gap-2 text-[13.5px]">
                    <p><b className="text-ink">{x.target_name}</b> <span className="text-ink-soft">{x.no_page_note}</span></p>
                    <button type="button" className="text-[13px] font-semibold text-accent underline" onClick={() => { if (window.confirm(`${x.target_name}의 «페이지 만들지 않음» 표시를 지울까요?`)) set(x.token, null); }}>표시 지우기</button>
                </div>
            ))}
            <div className="mt-1 flex flex-wrap gap-2">
                <select aria-label="공간" value={token} onChange={e => setToken(e.currentTarget.value)} className={field}>
                    <option value="">공간 고르기</option>
                    {inv.filter(x => !x.no_page_note && !isTestResponse(x.source, x.target_name)).sort((a, b) => a.target_name.localeCompare(b.target_name, "ko")).map(x => <option key={x.token} value={x.token}>{x.target_name}</option>)}
                </select>
                <input aria-label="사유와 근거" placeholder="사유와 근거 (예: 12/20 DM — 태그만으로 충분)" value={note} onChange={e => setNote(e.currentTarget.value)} className={`${field} min-w-0 flex-1`} />
                <button type="button" disabled={!token || !note.trim()} onClick={() => set(token, note.trim().slice(0, 300))} className="h-10 rounded-full bg-[var(--pk-ink)] px-4 text-[14px] font-bold text-[var(--pk-paper)] disabled:opacity-40">표시하기</button>
            </div>
        </div>
    );
}
