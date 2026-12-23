"use client";

import { useEffect, useMemo, useState } from "react";
import { Button } from "@mantine/core";
import { Chips, Empty, ErrorNote, Inset, LinkPill, List, Loading, MoreButton, Pill, ResultLine, Row, useNotice } from "@/components/admin/ui";
import { dayTime } from "@/lib/adminTime";
import { supabase } from "@/lib/supabase";
import { SITE_URL } from "@/lib/site";
import { SURVEY } from "@/lib/venueSurveyDef";
import { SURVEY_V2 } from "@/lib/venueSurveyDefV2";
import { PUBLISH_LABEL, showValue, typeLabel } from "@/lib/venueSurvey";

// 공간 안내 설문의 초대 링크 (specs/033). «출처·단체 › 공간 설문»의 «링크·제외» 보기에서 그린다(열 때만 읽는다).
// 초대 링크(venue_survey_invites)와 받은 답(venue_surveys)을 한 줄로 묶어 본다. 두 표는 RLS 로 관리자만 읽고 고친다.

type Invite = {
    token: string; venue_id: string | null; target_name: string; handle: string | null; type: string | null; region: string | null;
    consent_kind: string | null; source: string; created_at: string; opened_at: string | null; part1_at: string | null; part2_at: string | null; revoked: boolean;
};
type Survey = {
    id: string; invite_token: string | null; type: string | null; answers: Record<string, unknown>; respondent: string | null; contact_private: string | null;
    consent: boolean; photo_consent: boolean; status: string; self_address: string | null; updated_at: string; confirmed_at: string | null; confirmed_by: string | null;
};
type InviteRow = Invite & { survey: Survey | null };
type Filter = "answered" | "opened" | "unopened" | "confirmed" | "self" | "all";

const STATUS_KO: Record<string, string> = { new: "확인 대기", confirmed: "확인", rejected: "반려", stale: "오래됨" };
const SHOW = 60;
/** 유형 이름은 «공간별 답»과 같은 새 설문(v2)의 것을 쓰고, 거기 없는 옛 유형만 옛 설문에서 읽는다 */
const typeName = (t: string | null | undefined) => SURVEY_V2.types.find(x => x.id === t)?.label || typeLabel(SURVEY, t);
const FILTER_KO: Record<Filter, string> = { answered: "답 받음", opened: "열기만 함", unopened: "안 열림", confirmed: "확인함", self: "스스로 답함", all: "전체" };

// review=false: «출처·단체 › 공간 설문»의 초대 링크 목록으로 쓸 때(2026-12-23 운영자 «내가 확인을 눌러야 한다고?») —
// 확인·반려 단추와 상태 표시를 숨기고 링크 복사·끊기·답한 사람 연락처만 남긴다
export function VenueSurveyAdmin({ review = true }: { review?: boolean } = {}) {
    const notice = useNotice();
    const [rows, setRows] = useState<InviteRow[]>([]);
    const [limit, setLimit] = useState(SHOW);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [filter, setFilter] = useState<Filter>("answered");
    const [open, setOpen] = useState<string | null>(null);
    const [email, setEmail] = useState("admin");
    const [copied, setCopied] = useState<string | null>(null);

    const load = async () => {
        setLoading(true); setError("");
        const { data: { user } } = await supabase.auth.getUser();
        if (user?.email) setEmail(user.email);
        const [inv, sv] = await Promise.all([
            supabase.from("venue_survey_invites").select("*").order("created_at").limit(2000),
            supabase.from("venue_surveys").select("*").limit(2000),
        ]);
        if (inv.error || sv.error) { setError(`설문 목록을 읽지 못했습니다: ${(inv.error || sv.error)?.message}`); setLoading(false); return; }
        const byTok = new Map(((sv.data || []) as Survey[]).map(s => [s.invite_token, s]));
        setRows(((inv.data || []) as Invite[]).map(i => ({ ...i, survey: byTok.get(i.token) || null })));
        setLoading(false);
    };
    // eslint-disable-next-line react-hooks/set-state-in-effect
    useEffect(() => { load(); }, []);

    const pick = (f: Filter, r: InviteRow) =>
        f === "all" ? true
            : f === "answered" ? !!r.part1_at && r.survey?.status !== "confirmed"
                : f === "opened" ? !!r.opened_at && !r.part1_at
                    : f === "unopened" ? !r.opened_at && !r.revoked
                        : f === "confirmed" ? r.survey?.status === "confirmed"
                            : r.source === "self";
    const shown = useMemo(() => rows.filter(r => pick(filter, r)).sort((a, b) => (b.part1_at || b.opened_at || "").localeCompare(a.part1_at || a.opened_at || "")), [rows, filter]);

    const setStatus = async (r: InviteRow, status: "confirmed" | "rejected" | "new") => {
        if (!r.survey) return;
        const patch = status === "confirmed" ? { status, confirmed_at: new Date().toISOString(), confirmed_by: email } : { status, confirmed_at: null, confirmed_by: null };
        const { error: err } = await supabase.from("venue_surveys").update(patch).eq("id", r.survey.id);
        if (err) { notice.bad(`저장하지 못했습니다: ${err.message}`); return; }
        await load();
    };
    const setRevoked = async (r: InviteRow, revoked: boolean) => {
        if (revoked && !confirm(`「${r.target_name}」 링크를 끊을까요? 끊으면 이 링크로 열거나 고칠 수 없어요(다시 살릴 수 있어요).`)) return;
        const { error: err } = await supabase.from("venue_survey_invites").update({ revoked }).eq("token", r.token);
        if (err) { notice.bad(`저장하지 못했습니다: ${err.message}`); return; }
        await load();
    };
    const copy = async (r: InviteRow) => {
        try { await navigator.clipboard.writeText(`${SITE_URL}/venue-survey/${r.token}`); setCopied(r.token); } catch { prompt("링크", `${SITE_URL}/venue-survey/${r.token}`); }
    };

    const count = (f: Filter) => rows.filter(r => pick(f, r)).length;
    const filters = (Object.keys(FILTER_KO) as Filter[]).filter(f => review || f !== "confirmed");

    return (
        <div>
            {/* 2026-12-18 운영자 «2부화면 어디 있냐고» — 저장되지 않는 미리보기(유형은 미리보기 화면 위 단추로 바꾼다).
                2026-12-19 부터 새 설문(v2, 7유형·개요 한 장) 화면이고 관리자 로그인일 때만 열린다 */}
            <div className="flex flex-wrap items-center gap-2">
                <LinkPill external href="/venue-survey/preview?type=theater&part=1">1부 미리보기</LinkPill>
                <LinkPill external href="/venue-survey/preview?type=theater&part=2">2부 미리보기</LinkPill>
                <LinkPill external href="/venue-survey">설문 첫 화면</LinkPill>
            </div>
            <p className="mt-2 px-1 text-[13px] text-ink-soft">미리보기는 관리자만 열 수 있고 저장되지 않습니다. {review ? "«확인»한 답만 공개 화면에 씁니다. " : ""}연락처는 이 화면에서만 보입니다.</p>
            {error ? <ErrorNote>{error}</ErrorNote> : loading ? <Loading /> : <>
                <Chips label="초대 링크 거르기" value={filter} onChange={f => { setFilter(f); setLimit(SHOW); }} items={filters.map(f => ({ key: f, label: FILTER_KO[f], n: count(f) }))} />
                <ResultLine total={shown.length} shown={Math.min(limit, shown.length)} unit="곳" />
                {shown.length === 0 ? <Empty>해당하는 공간이 없습니다.</Empty> : (
                    <List>{shown.slice(0, limit).map(r => (
                        <Row key={r.token} title={r.target_name}
                            badges={<>
                                {review && r.survey && <Pill tone={r.survey.status === "confirmed" ? "ok" : r.survey.status === "rejected" ? "plain" : "warn"}>{STATUS_KO[r.survey.status] || r.survey.status}</Pill>}
                                {r.revoked && <Pill tone="bad">링크 끊음</Pill>}
                            </>}
                            meta={<>
                                {typeName(r.survey?.type || r.type)} · {r.region || r.survey?.self_address || "-"}
                                {r.handle ? ` · ${r.handle}` : ""}{r.consent_kind ? ` · ${r.consent_kind}` : ""}{r.source === "self" ? " · 스스로 답함" : ""}
                                <span className="block">
                                    연 때 {dayTime(r.opened_at) || "-"} · 1부 {dayTime(r.part1_at) || "-"} · 2부 {dayTime(r.part2_at) || "-"}
                                    {r.survey?.confirmed_at ? ` · 확인 ${dayTime(r.survey.confirmed_at)}${r.survey.confirmed_by ? ` (${r.survey.confirmed_by})` : ""}` : ""}
                                </span>
                            </>}
                            right={<>
                                <Button size="xs" variant="default" onClick={() => copy(r)}>{copied === r.token ? "복사함" : "링크 복사"}</Button>
                                {r.survey && <Button size="xs" variant="default" onClick={() => setOpen(open === r.token ? null : r.token)}>{open === r.token ? "답 닫기" : "답 보기"}</Button>}
                                {review && r.survey && r.survey.status !== "confirmed" && <Button size="xs" onClick={() => setStatus(r, "confirmed")}>확인</Button>}
                                {review && r.survey && r.survey.status === "new" && <Button size="xs" color="red" variant="light" onClick={() => setStatus(r, "rejected")}>반려</Button>}
                                {review && r.survey && r.survey.status !== "new" && <Button size="xs" variant="default" onClick={() => setStatus(r, "new")}>확인 대기로</Button>}
                                <Button size="xs" variant="default" onClick={() => setRevoked(r, !r.revoked)}>{r.revoked ? "링크 살리기" : "링크 끊기"}</Button>
                            </>}>
                            {open === r.token && r.survey && <Answers s={r.survey} />}
                        </Row>
                    ))}</List>
                )}
                <MoreButton left={shown.length - limit} unit="곳" onClick={() => setLimit(n => n + SHOW)} />
            </>}
        </div>
    );
}

function Answers({ s }: { s: Survey }) {
    return (
        <Inset className="mt-2">
            <p><b>답한 분</b> {s.respondent || "-"} · <b>연락처</b> <span className="select-all">{s.contact_private || "-"}</span> · 공개 동의 {s.consent ? "함" : "안 함"} · 사진 동의 {s.photo_consent ? "함" : "안 함"}</p>
            {SURVEY.sections.map(sec => {
                const items = sec.items.filter(it => s.answers[it.id] !== undefined && s.answers[it.id] !== null && s.answers[it.id] !== "");
                if (!items.length) return null;
                return (
                    <div key={sec.id} className="mt-3">
                        <p className="text-[12.5px] font-bold text-ink-soft">{sec.part}부 · {sec.label}</p>
                        <dl className="mt-1 flex flex-col gap-1">
                            {items.map(it => (
                                <div key={it.id} className="flex flex-wrap gap-x-2">
                                    <dt className="text-ink-soft">{it.q} <span className="text-[12px]">({PUBLISH_LABEL[it.publish]})</span></dt>
                                    <dd className="font-bold">{showValue(s.answers[it.id])}</dd>
                                </div>
                            ))}
                        </dl>
                    </div>
                );
            })}
        </Inset>
    );
}
