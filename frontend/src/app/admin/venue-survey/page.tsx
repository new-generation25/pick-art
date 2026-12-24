"use client";

// 출처·단체 › 공간 설문 — 공간 안내 설문(specs/033) 결과 (2026-12-23 운영자 «이 항목이 출처 단체에 들어가야 하지 않겠어?», «내가 확인을 눌러야 한다고?»).
// 시안 docs/partner/venue_survey_report_mock.html 을 옮겼다. 응답마다 «확인·반려»를 누르지 않는다: 공간이 쓰고 동의한 답은 바로 쓸 수 있는 답이고,
// 그대로 실을 수 없는 것만 «살펴볼 것»에 자동으로 모인다(lib/venueSurveyReport). 숫자는 DB 에서 센다(시험 응답 뺌).
// 보기 다섯(2026-12-25): 현황(숫자·살펴볼 것) / 문항별 집계 #totals / 공간별 답 #answers / 고치기 #edits(specs/036) / 링크·제외 #links. 초대 링크 목록은 그 보기를 열 때만 읽는다.
// 쓰는 것: «기타»(설문 밖에서 받은 내용, venue_surveys.extra)와 «페이지 만들지 않음»(venue_survey_invites.no_page_note). 두 표는 RLS 로 관리자만 읽고 고친다.
import { useCallback, useEffect, useMemo, useState } from "react";
import { ActionIcon, Button, Checkbox, TextInput } from "@mantine/core";
import { ExternalLink, X } from "lucide-react";
import { Card, Chip, Chips, Empty, ErrorNote, Fold, InfoNote, List, Loading, PageHead, Pill, Row, SectionHead, SelectPill, StatGrid, Table, Tabs, useNotice } from "@/components/admin/ui";
import { md } from "@/lib/adminTime";
import { supabase } from "@/lib/supabase";
import { SURVEY_V2 } from "@/lib/venueSurveyDefV2";
import { VenueSurveyAdmin } from "@/components/admin/VenueSurveyAdmin";
import { SpaceEditAdmin, fetchSpaceBoard, spaceTodos, type SpaceBoard } from "@/components/admin/SpaceEditAdmin";
import { refreshPublic } from "@/lib/refreshPublic";
import { PAGE_STATE_KO, pageState, type PageState } from "@/lib/spaceList";
import type { Confirm, TypeId } from "@/lib/venueSurveyV2";
import {
    GROUPS, analyze, byDay, byType, isTestResponse, questionStats, showAnswer, storyItems, todos,
    type ExtraItem, type NoPage, type Resp, type Sent,
} from "@/lib/venueSurveyReport";

const def = SURVEY_V2;
type Invite = { token: string; venue_id: string | null; target_name: string; type: string | null; region: string | null; source: string; prefill: Record<string, { value?: string }> | null; sent_at: string | null; no_page_note: string | null };
type Survey = { id: string; invite_token: string | null; venue_id: string | null; type: string | null; answers: Record<string, unknown> | null; confirm: Confirm | null; photos: string[] | null; photo_consent: boolean; self_name: string | null; part1_at: string | null; part2_at: string | null; extra: ExtraItem[] | null };

const kst = (iso: string) => new Date(new Date(iso).getTime() + 9 * 3600 * 1000).toISOString().slice(0, 16).replace("T", " ");
const typeName = (t: string | null) => def.types.find(x => x.id === t)?.label || "유형 없음";
type View = "now" | "totals" | "answers" | "edits" | "links";
const viewOf = (hash: string): View => { const h = hash.replace("#", ""); return h === "totals" || h === "answers" || h === "edits" || h === "links" ? h : "now"; };

export default function AdminVenueSurveyPage() {
    const notice = useNotice();
    const [view, setView] = useState<View>("now");
    useEffect(() => {
        const sync = () => setView(viewOf(window.location.hash));
        sync();
        window.addEventListener("hashchange", sync);
        return () => window.removeEventListener("hashchange", sync);
    }, []);
    const goView = (v: View) => {
        setView(v);
        try { history.replaceState(null, "", v === "now" ? window.location.pathname + window.location.search : `#${v}`); } catch { /* 주소만 못 바꿈 */ }
    };
    const [inv, setInv] = useState<Invite[]>([]);
    const [sv, setSv] = useState<Survey[]>([]);
    const [addr, setAddr] = useState<Map<string, string>>(new Map());
    const [geo, setGeo] = useState<Map<string, string>>(new Map());   // 장소 좌표 상태. 확인된 곳만 공간 페이지가 열린다
    const [loading, setLoading] = useState(true);
    const [loaded, setLoaded] = useState(false);   // 한 번이라도 읽었는지. 못 읽었으면 0을 그리지 않는다
    const [error, setError] = useState("");
    const [group, setGroup] = useState(0);
    const [names, setNames] = useState(false);
    const [board, setBoard] = useState<{ board: SpaceBoard | null; error: string }>({ board: null, error: "" });   // 공간이 고친 것·신청
    const loadBoard = useCallback(async () => setBoard(await fetchSpaceBoard()), []);
    const [now] = useState(() => kst(new Date().toISOString()));

    const load = useCallback(async () => {
        const [i, s] = await Promise.all([
            supabase.from("venue_survey_invites").select("token,venue_id,target_name,type,region,source,prefill,sent_at,no_page_note").limit(1000),
            supabase.from("venue_surveys").select("id,invite_token,venue_id,type,answers,confirm,photos,photo_consent,self_name,part1_at,part2_at,extra").not("part1_at", "is", null).limit(1000),
        ]);
        if (i.error || s.error) { setError(`설문을 읽지 못했습니다: ${(i.error || s.error)?.message}`); setLoading(false); return; }
        const invites = (i.data || []) as Invite[];
        const ids = [...new Set([...invites, ...((s.data || []) as Survey[])].map(x => x.venue_id).filter(Boolean))] as string[];
        const vs = ids.length ? await supabase.from("venues").select("id,address,geo_status").in("id", ids) : { data: [], error: null };
        setAddr(new Map(((vs.data || []) as { id: string; address: string | null }[]).filter(v => v.address).map(v => [v.id, v.address as string])));
        setGeo(new Map(((vs.data || []) as { id: string; geo_status: string }[]).map(v => [v.id, v.geo_status])));
        setInv(invites);
        setSv((s.data || []) as Survey[]);
        setError(vs.error ? `장소를 읽지 못해 «살펴볼 것»에 주소가 다른 곳이 빠졌을 수 있고 공간 페이지 상태도 알 수 없습니다: ${vs.error.message}` : "");
        setLoaded(true);
        setLoading(false);
    }, []);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 처음 한 번 읽는다
    useEffect(() => { load(); void loadBoard(); }, [load, loadBoard]);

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
    // 응답마다 공간 페이지가 열려 있는지 (2026-12-24 운영자 «설문에 응답한 공간 페이지는 어디서 확인해?»)
    const declined = useMemo(() => new Set(inv.filter(x => x.no_page_note && x.venue_id).map(x => x.venue_id)), [inv]);   // 공간 페이지와 같게 장소 기준으로
    const pages = useMemo(() => new Map(sv.map(s => {
        const iv = s.invite_token ? byTok.get(s.invite_token) : undefined;
        const venueId = iv?.venue_id || s.venue_id || null;
        return [s.id, { venueId, state: pageState({ venueId, geo: venueId ? geo.get(venueId) : null, declined: !!iv?.no_page_note || (!!venueId && declined.has(venueId)) }) }] as const;
    })), [sv, byTok, geo, declined]);
    const spaceTodo = useMemo(() => spaceTodos(board.board), [board]);
    const todo = useMemo(() => todos(def, rs, noPage), [rs, noPage]);
    const fixed = useMemo(() => rs.flatMap(r => analyze(def, r).fixed.map(x => ({ nm: r.nm, ...x }))).sort((a, b) => Number(b.label === "주소") - Number(a.label === "주소")), [rs]);
    const story = useMemo(() => storyItems(def), []);

    const head = <PageHead title="공간 설문" desc={`${md(now)} ${now.slice(11)} 기준 · 그대로 실을 수 없는 답만 «살펴볼 것»에 모입니다.`}
        help={<p>응답마다 확인을 누르지 않습니다. 공간이 쓰고 동의한 답은 바로 쓸 수 있는 답입니다. 숫자는 받은 답과 초대 링크 기록에서 바로 세고, 시험 응답은 뺍니다. 설문 판은 {def.version}입니다.</p>} />;
    if (loading) return <div className="pb-10">{head}<Loading /></div>;
    if (!loaded) return <div className="pb-10">{head}<ErrorNote>{error}</ErrorNote></div>;

    const last = rs[0]?.p1 || "";
    const first = (sent.map(s => s.sentAt).sort()[0] || rs.map(r => r.p1).sort()[0] || now).slice(0, 10);
    const days = byDay(rs, first, now.slice(0, 10));
    const quiet = last ? days.filter(d => d.day > last.slice(0, 10)).length : 0;
    const types = byType(def, rs, sent);
    const maxT = Math.max(1, ...types.map(t => Math.max(t.sent, t.answered)));
    const qstats = questionStats(def, rs, GROUPS[group]);

    const stories = rs.map(r => [r, story.filter(it => r.answers[it.id] !== undefined && String(r.answers[it.id]).trim())] as const).filter(([, q]) => q.length);

    return (
        <div className="pb-10">
            {head}
            {error && <ErrorNote>{error}</ErrorNote>}
            <Tabs<View> label="공간 설문 보기" value={view} onChange={goView}
                items={[{ key: "now", label: "현황" }, { key: "totals", label: "문항별 집계" }, { key: "answers", label: "공간별 답", n: rs.length }, { key: "edits", label: "고치기", n: spaceTodo.length || null }, { key: "links", label: "링크·제외" }]} />
            {board.error && (view === "now" || view === "edits") && <ErrorNote>{`공간이 고친 것을 읽지 못했습니다: ${board.error}`}</ErrorNote>}

            {view === "now" && <>
                <div className="mt-3"><StatGrid cols="sm:grid-cols-5" items={[
                    { label: "답한 곳", value: rs.length, sub: sent.length ? `보낸 ${sent.length}곳 · 응답률 ${(rs.length / sent.length * 100).toFixed(1)}%` : "보낸 기록이 아직 없습니다" },
                    { label: "2부까지 낸 곳", value: rs.filter(r => r.p2).length },
                    { label: "받은 사진", value: `${rs.reduce((a, r) => a + r.photos, 0)}장` },
                    { label: "살펴볼 것", value: `${todo.length + spaceTodo.length}건`, tone: todo.length + spaceTodo.length ? "warn" : undefined },
                    { label: "마지막 답", value: last ? md(last) : "—" },
                ]} /></div>

                <SectionHead title="살펴볼 것" n={todo.length + spaceTodo.length} />
                {spaceTodo.length > 0 && <List className="mb-2">{spaceTodo.map(t => (
                    <Row key={t.key} title={t.nm} titleLabel={`${t.nm} 고치기 보기 열기`} onOpen={() => goView("edits")} meta={<><span className="block text-[13.5px] text-ink">{t.what}</span>{t.detail}</>} right={<Pill tone="warn">{t.badge}</Pill>} />
                ))}</List>}
                {todo.length === 0 ? spaceTodo.length > 0 ? null : <InfoNote className="">그대로 실을 수 없는 답이 없습니다.</InfoNote> : (
                    <List>{todo.map((t, i) => (
                        <Row key={i} title={t.nm} meta={<><span className="block text-[13.5px] text-ink">{t.what}</span>{t.detail}</>}
                            right={<Pill tone={t.tone === "ask" ? "warn" : "plain"}>{t.badge}</Pill>} />
                    ))}</List>
                )}

                <SectionHead title="공간 페이지" n={rs.filter(r => pages.get(r.id)?.state === "open").length} sub="답한 공간의 이용자 화면. 누르면 새 창으로 열립니다" />
                {rs.length === 0 ? <Empty>받은 답이 없습니다.</Empty> : (
                    <Card className="flex flex-wrap items-center gap-x-4 gap-y-1">
                        {rs.map(r => <PageLink key={r.id} nm={r.nm} page={pages.get(r.id)} named />)}
                    </Card>
                )}

                <SectionHead title="날짜별 받은 답" sub={quiet > 0 ? `마지막 답 뒤로 ${quiet}일째 새 답이 없습니다` : undefined} />
                <Card className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-ink-soft">
                    {days.map(d => <span key={d.day}>{md(d.day)} <b className={`pica-num ${d.n ? "text-accent" : "font-normal"}`}>{d.n}</b>곳</span>)}
                </Card>

                <SectionHead title="유형별 응답" sub={sent.length ? "옅은 막대 = 보낸 곳, 초록 = 답한 곳" : undefined} />
                {types.length === 0 ? <Empty>보낸 곳과 받은 답이 없습니다.</Empty> : (
                    <Card className="grid gap-2">
                        {types.map(t => (
                            <div key={t.label} className="grid grid-cols-[1fr_auto] items-center gap-x-2 gap-y-1 text-[13.5px] sm:grid-cols-[14rem_1fr_auto]">
                                <span className="text-ink">{t.label}</span>
                                <div className="relative order-last col-span-2 h-3 rounded-full bg-paper sm:order-none sm:col-span-1" title={`${t.label}: 보낸 ${t.sent}곳, 답한 ${t.answered}곳`}>
                                    <span className="absolute inset-y-0 left-0 rounded-full bg-line" style={{ width: `${t.sent / maxT * 100}%` }} />
                                    <span className="absolute inset-y-0 left-0 rounded-full bg-accent" style={{ width: `${t.answered / maxT * 100}%` }} />
                                </div>
                                <span className="pica-num text-right text-ink-soft sm:min-w-[84px]">{sent.length ? `${t.sent}곳 중 ${t.answered}곳` : `${t.answered}곳`}</span>
                            </div>
                        ))}
                    </Card>
                )}
            </>}

            {view === "totals" && <>
                <Chips label="공간 묶음" value={group} onChange={setGroup}
                    items={GROUPS.map((g, i) => { const n = rs.filter(r => r.type && g.types.includes(r.type)).length; return { key: i, label: n ? g.label : `${g.label} 답 없음`, n: n || null, disabled: !n }; })}
                    right={<Chip on={names} onClick={() => setNames(v => !v)}>공간 이름 모두 보기</Chip>} />
                <p className="mt-2 px-1 text-[13px] text-ink-soft">고르는 문항만 셉니다. 글·숫자로 적은 답은 «공간별 답»에 있습니다.</p>
                {qstats.length === 0 && <Empty>받은 답이 없습니다.</Empty>}
                {qstats.map(sec => (
                    <section key={sec.section} aria-label={sec.section}>
                        <SectionHead title={sec.section} />
                        <div className="grid gap-2 md:grid-cols-2">
                            {sec.qs.map(q => (
                                <Card key={q.id}>
                                    <h3 className="text-[14px] font-bold text-ink">{q.q}</h3>
                                    <p className="mt-0.5 text-[12.5px] text-ink-soft">{q.answered ? `${q.answered}곳이 답함${q.multi ? " · 여러 개 고름" : ""}` : ""}{q.answered > 1 && q.options[0]?.who.length === q.answered ? ` · ${q.answered}곳 모두 같은 답` : ""}</p>
                                    <ul className="mt-2 grid gap-1.5">
                                        {q.options.map(o => (
                                            <li key={o.option} title={o.who.join(", ")}>
                                                <div className="flex justify-between gap-2 text-[13.5px]"><span className="text-ink">{o.option}</span><span className="pica-num shrink-0 text-ink-soft">{q.answered}곳 중 {o.who.length}곳</span></div>
                                                <div className="mt-0.5 h-1.5 rounded-full bg-paper"><div className="h-full rounded-full bg-accent" style={{ width: `${o.who.length / q.answered * 100}%` }} /></div>
                                                {names && <p className="mt-0.5 text-[12.5px] text-ink-soft">{o.who.join(", ")}</p>}
                                            </li>
                                        ))}
                                    </ul>
                                    {q.pre.length > 0 && <p className="mt-2 text-[12.5px] text-ink-soft"><b>미리 채운 값 확인 {q.pre.length}곳</b> · {q.pre.map(p => `${p.nm} «${p.value}»`).join(" / ")}</p>}
                                    {q.missing.length > 0 && <p className="mt-1 text-[12.5px] text-ink-soft">답 없음 {q.missing.length}곳 · {q.missing.join(", ")}</p>}
                                </Card>
                            ))}
                        </div>
                    </section>
                ))}
            </>}

            {view === "answers" && <>
                <SectionHead title="공간별 답" n={rs.length} />
                {rs.length === 0 ? <Empty>받은 답이 없습니다.</Empty> : <List>{rs.map(r => <PlaceAnswers key={r.id} r={r} page={pages.get(r.id)} />)}</List>}

                <SectionHead title="공간이 고쳐 준 정보" n={fixed.length} />
                {fixed.length === 0 ? <Empty>고쳐 준 정보가 없습니다.</Empty> : (
                    <Table caption="공간이 고쳐 준 정보" head={[{ label: "공간" }, { label: "항목" }, { label: "미리 채운 값" }, { label: "고쳐 준 값" }]}>
                        {fixed.map((x, i) => <tr key={i}><td className="break-keep font-semibold">{x.nm}</td><td className="break-keep">{x.label}</td><td className="text-ink-soft line-through decoration-line">{x.old}</td><td>{x.now}</td></tr>)}
                    </Table>
                )}

                <SectionHead title="소개 글과 한마디" n={stories.length} />
                {stories.length === 0 ? <Empty>받은 소개 글이 없습니다.</Empty> : (
                    <div className="grid gap-2 md:grid-cols-2">
                        {stories.map(([r, q]) => (
                            <Card key={r.id}>
                                <h3 className="flex flex-wrap items-center gap-2 text-[15px] font-bold text-ink">{r.nm}
                                    {r.answers.c_publish_consent === true ? <Pill tone="ok">싣는 데 동의함</Pill> : <Pill tone="warn">동의 표시 없음</Pill>}</h3>
                                <dl className="mt-2 grid gap-2">{q.map(it => <div key={it.id}><dt className="text-[12.5px] text-ink-soft">{it.q}</dt><dd className="whitespace-pre-wrap text-[13.5px] text-ink">{String(r.answers[it.id])}</dd></div>)}</dl>
                            </Card>
                        ))}
                    </div>
                )}

                <SectionHead title="기타" sub="설문 밖에서 받은 내용" />
                <div className="grid gap-2">
                    {rs.filter(r => r.extra.length).map(r => (
                        <Card key={r.id}>
                            <h3 className="text-[15px] font-bold text-ink">{r.nm}</h3>
                            <dl className="mt-2 grid gap-3">
                                {r.extra.map((x, i) => (
                                    <div key={i} className="grid grid-cols-[1fr_auto] gap-x-2 text-[13.5px] sm:grid-cols-[10rem_1fr_auto]">
                                        <dt className="text-ink-soft">{x.label}</dt>
                                        <dd className="order-last col-span-2 text-ink sm:order-none sm:col-span-1">{x.value}{x.source && <span className="block text-[12.5px] text-ink-soft">{x.source}</span>}
                                            {/* public: 참이면 공간 페이지 기본 정보에 싣는다(12/23). 누르면 바로 바뀐다 */}
                                            <Checkbox className="mt-1.5" size="xs" label="공간 페이지에 싣기" checked={!!x.public}
                                                onChange={async () => { const next = r.extra.map((y, j) => (j === i ? { ...y, public: !y.public } : y)); const { error: e } = await supabase.from("venue_surveys").update({ extra: next }).eq("id", r.id); if (e) notice.bad(`저장하지 못했습니다: ${e.message}`); else load(); }} />
                                        </dd>
                                        <ActionIcon variant="subtle" color="gray" aria-label={`${r.nm} «${x.label}» 지우기`} title="지우기"
                                            onClick={async () => { if (!window.confirm(`«${x.label}» 줄을 지울까요?`)) return; const next = r.extra.filter((_, j) => j !== i); const { error: e } = await supabase.from("venue_surveys").update({ extra: next }).eq("id", r.id); if (e) notice.bad(`지우지 못했습니다: ${e.message}`); else load(); }}><X size={15} aria-hidden /></ActionIcon>
                                    </div>
                                ))}
                            </dl>
                        </Card>
                    ))}
                    <ExtraForm rs={rs} onSaved={load} onError={notice.bad} />
                </div>
            </>}

            {view === "edits" && board.board && <SpaceEditAdmin board={board.board} onChanged={loadBoard} />}

            {view === "links" && <>
                <SectionHead title="초대 링크" sub="링크 복사·끊기, 답한 분과 연락처" />
                <VenueSurveyAdmin review={false} />

                <SectionHead title="페이지를 만들지 않을 공간" n={noPage.length} />
                <NoPageForm inv={inv} onSaved={load} onError={notice.bad} />
            </>}
        </div>
    );
}

type PageInfo = { venueId: string | null; state: PageState };
/** 공간 페이지로 가는 링크. 페이지가 없으면 까닭을 적는다 */
function PageLink({ nm, page, named = false }: { nm: string; page?: PageInfo; named?: boolean }) {
    if (!page) return null;
    if (page.state === "open") return (
        <a href={`/venues/${page.venueId}`} target="_blank" rel="noopener noreferrer" aria-label={`${nm} 공간 페이지 보기 (새 창)`}
            className="inline-flex min-h-9 items-center gap-1 text-[13.5px] font-semibold text-accent underline-offset-4 hover:underline">{named ? nm : "페이지 보기"}<ExternalLink size={12} aria-hidden /></a>
    );
    return <span className="inline-flex min-h-9 items-center gap-1.5 text-[13px] text-ink-soft">{named && nm}<Pill tone={page.state === "declined" ? "plain" : "warn"}>{named || page.state === "declined" || page.state === "unknown" ? PAGE_STATE_KO[page.state] : "페이지 없음"}</Pill></span>;
}

function PlaceAnswers({ r, page }: { r: Resp; page?: PageInfo }) {
    const { pre } = analyze(def, r);
    const secs = def.sections.filter(s => !r.type || s.applies.includes(r.type));
    const rowsNoItem = Object.entries(r.confirm).filter(([k]) => !(def.prefill_fields.find(p => p.key === k)?.items || []).some(id => secs.some(s => s.items.some(i => i.id === id))));
    return (
        <div className="flex items-start gap-3 pr-4">
        <Fold lazy className="min-w-0 flex-1 px-4 py-2" title={<><b className="mr-1 text-[14.5px] text-ink">{r.nm}</b> <span className="font-normal">{typeName(r.type)}{r.region ? ` · ${r.region}` : ""} · 1부 {md(r.p1)}{r.p2 ? ` · 2부 ${md(r.p2)}` : ""} · 답 {Object.keys(r.answers).length}개</span>{r.extra.length > 0 && <> <Pill>기타 있음</Pill></>}</>}>
            <div className="grid gap-3 pb-2 text-[13.5px] sm:pl-5">
                {rowsNoItem.length > 0 && <Dl title="미리 채운 기본 정보" rows={rowsNoItem.map(([k, x]) => [def.prefill_fields.find(p => p.key === k)?.label || k, x.status === "confirmed" ? `맞다고 확인 · ${r.prefill[k]?.value || ""}` : x.status === "corrected" ? `고침 · ${x.value || "값 없음"}` : x.status === "unknown" ? "모르겠다고 함" : "공연마다 다름"])} />}
                {secs.map(s => {
                    const q = s.items.filter(i => i.kind !== "photo" && (r.answers[i.id] !== undefined || pre[i.id] !== undefined));
                    return q.length ? <Dl key={s.id} title={`${s.part}부 · ${s.label}`} rows={q.map(i => [i.q, r.answers[i.id] !== undefined ? showAnswer(r.answers[i.id]) : `맞다고 확인 · ${pre[i.id]}`])} /> : null;
                })}
                {r.photos > 0 && <p className="text-ink-soft">사진 {r.photos}장 · 사용 동의 {r.photoConsent ? "함" : "안 함"}</p>}
                {r.extra.length > 0 && <Dl title="기타" rows={r.extra.map(x => [x.label, x.value])} />}
            </div>
        </Fold>
        <div className="shrink-0 pt-1"><PageLink nm={r.nm} page={page} /></div>
        </div>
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
        <Card className="grid gap-2">
            <h3 className="text-[14px] font-bold text-ink">기타 더하기</h3>
            <div className="flex flex-wrap items-center gap-2">
                <SelectPill label="공간" value={id} onChange={setId} options={[{ value: "", label: "공간 고르기" }, ...rs.map(r => ({ value: r.id, label: r.nm }))]} />
                <TextInput aria-label="항목" placeholder="항목 (예: 대관료)" value={label} onChange={e => setLabel(e.currentTarget.value)} radius="xl" className="w-full sm:w-[190px]" />
                <TextInput aria-label="내용" placeholder="내용 (예: 별도 문의)" value={value} onChange={e => setValue(e.currentTarget.value)} radius="xl" className="min-w-0 flex-1 basis-[220px]" />
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <TextInput aria-label="받은 곳" placeholder="받은 곳 (예: 인스타 DM 12/23)" value={source} onChange={e => setSource(e.currentTarget.value)} radius="xl" className="min-w-0 flex-1 basis-[220px]" />
                <Checkbox size="xs" label="공간 페이지에 싣기" checked={pub} onChange={e => setPub(e.currentTarget.checked)} />
                <Button size="xs" loading={busy} disabled={!id || !label.trim() || !value.trim()} onClick={save}>더하기</Button>
            </div>
        </Card>
    );
}

function NoPageForm({ inv, onSaved, onError }: { inv: Invite[]; onSaved: () => void; onError: (s: string) => void }) {
    const [token, setToken] = useState("");
    const [note, setNote] = useState("");
    const marked = inv.filter(x => x.no_page_note);
    const set = async (t: string, v: string | null) => {
        const { error } = await supabase.from("venue_survey_invites").update({ no_page_note: v }).eq("token", t);
        if (error) onError(`저장하지 못했습니다: ${error.message}`); else { void refreshPublic({ refresh: () => {} }); setToken(""); setNote(""); onSaved(); }   // 공간 목록·홈·공간 페이지에서 바로 빠지게
    };
    return (
        <Card className="grid gap-2">
            {marked.length === 0 ? <p className="text-[13.5px] text-ink-soft">표시한 공간이 없습니다.</p> : marked.map(x => (
                <div key={x.token} className="flex flex-wrap items-center justify-between gap-2 text-[13.5px]">
                    <p className="min-w-0"><b className="text-ink">{x.target_name}</b> <span className="text-ink-soft">{x.no_page_note}</span></p>
                    <Button size="xs" variant="subtle" color="gray" onClick={() => { if (window.confirm(`${x.target_name}의 «페이지 만들지 않음» 표시를 지울까요?`)) set(x.token, null); }}>표시 지우기</Button>
                </div>
            ))}
            <div className="mt-1 flex flex-wrap items-center gap-2">
                <SelectPill label="공간" value={token} onChange={setToken}
                    options={[{ value: "", label: "공간 고르기" }, ...inv.filter(x => !x.no_page_note && !isTestResponse(x.source, x.target_name)).sort((a, b) => a.target_name.localeCompare(b.target_name, "ko")).map(x => ({ value: x.token, label: x.target_name }))]} />
                <TextInput aria-label="사유와 근거" placeholder="사유와 근거 (예: 12/20 DM — 태그만으로 충분)" value={note} onChange={e => setNote(e.currentTarget.value)} radius="xl" className="min-w-0 flex-1 basis-[220px]" />
                <Button size="xs" disabled={!token || !note.trim()} onClick={() => set(token, note.trim().slice(0, 300))}>표시하기</Button>
            </div>
        </Card>
    );
}
