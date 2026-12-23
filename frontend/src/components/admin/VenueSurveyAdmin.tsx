"use client";

import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { SITE_URL } from "@/lib/site";
import { SURVEY } from "@/lib/venueSurveyDef";
import { PUBLISH_LABEL, kstStamp, showValue, typeLabel } from "@/lib/venueSurvey";

// 공간 안내 설문 관리 (specs/033). /admin/venues 의 「공간 설문」 탭.
// 초대 링크(venue_survey_invites)와 받은 답(venue_surveys)을 한 줄로 묶어 본다. 두 표는 RLS 로 관리자만 읽고 고친다.
// 「확인」을 누른 답(confirmed)만 나중에 공개 화면(공간 페이지 «처음 오시는 분께»)에 쓴다.

type Invite = {
    token: string; venue_id: string | null; target_name: string; handle: string | null; type: string | null; region: string | null;
    consent_kind: string | null; source: string; created_at: string; opened_at: string | null; part1_at: string | null; part2_at: string | null; revoked: boolean;
};
type Survey = {
    id: string; invite_token: string | null; type: string | null; answers: Record<string, unknown>; respondent: string | null; contact_private: string | null;
    consent: boolean; photo_consent: boolean; status: string; self_address: string | null; updated_at: string; confirmed_at: string | null; confirmed_by: string | null;
};
type Row = Invite & { survey: Survey | null };
type Filter = "answered" | "opened" | "unopened" | "confirmed" | "self" | "all";

const STATUS_KO: Record<string, string> = { new: "확인 대기", confirmed: "확인", rejected: "반려", stale: "오래됨" };
const FILTER_KO: Record<Filter, string> = { answered: "답 받음", opened: "열기만 함", unopened: "안 열림", confirmed: "확인함", self: "스스로 답함", all: "전체" };

// review=false: «출처·단체 › 공간 설문»의 초대 링크 목록으로 쓸 때(2026-12-23 운영자 «내가 확인을 눌러야 한다고?») —
// 확인·반려 단추와 상태 표시를 숨기고 링크 복사·끊기·답한 사람 연락처만 남긴다
export function VenueSurveyAdmin({ review = true }: { review?: boolean } = {}) {
    const [rows, setRows] = useState<Row[]>([]);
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

    const pick = (f: Filter, r: Row) =>
        f === "all" ? true
            : f === "answered" ? !!r.part1_at && r.survey?.status !== "confirmed"
                : f === "opened" ? !!r.opened_at && !r.part1_at
                    : f === "unopened" ? !r.opened_at && !r.revoked
                        : f === "confirmed" ? r.survey?.status === "confirmed"
                            : r.source === "self";
    const shown = useMemo(() => rows.filter(r => pick(filter, r)).sort((a, b) => (b.part1_at || b.opened_at || "").localeCompare(a.part1_at || a.opened_at || "")), [rows, filter]);

    const setStatus = async (r: Row, status: "confirmed" | "rejected" | "new") => {
        if (!r.survey) return;
        const patch = status === "confirmed" ? { status, confirmed_at: new Date().toISOString(), confirmed_by: email } : { status, confirmed_at: null, confirmed_by: null };
        const { error: err } = await supabase.from("venue_surveys").update(patch).eq("id", r.survey.id);
        if (err) { alert(`저장 실패: ${err.message}`); return; }
        await load();
    };
    const setRevoked = async (r: Row, revoked: boolean) => {
        if (revoked && !confirm(`「${r.target_name}」 링크를 끊을까요? 끊으면 이 링크로 열거나 고칠 수 없어요(다시 살릴 수 있어요).`)) return;
        const { error: err } = await supabase.from("venue_survey_invites").update({ revoked }).eq("token", r.token);
        if (err) { alert(`저장 실패: ${err.message}`); return; }
        await load();
    };
    const copy = async (r: Row) => {
        try { await navigator.clipboard.writeText(`${SITE_URL}/venue-survey/${r.token}`); setCopied(r.token); } catch { prompt("링크", `${SITE_URL}/venue-survey/${r.token}`); }
    };

    const count = (f: Filter) => rows.filter(r => pick(f, r)).length;
    const pill = (on: boolean) => `h-9 rounded-full px-3.5 text-[14px] font-bold ${on ? "bg-accent text-white" : "bg-card text-ink shadow-[0_1px_5px_rgba(30,26,21,.13)]"}`;
    const small = "h-8 rounded-full bg-white px-3 text-[12.5px] font-bold text-ink shadow-[inset_0_0_0_1.5px_#CFC5B4]";

    return (
        <div>
            <p className="mt-1 text-[13px] text-ink-soft">
                공간에 보낸 설문 링크와 받은 답입니다. {review ? "「확인」한 답만 공개 화면에 씁니다. " : ""}연락처는 이 화면에서만 보입니다.
                랜딩: <a className="font-semibold text-accent underline" href="/venue-survey" target="_blank" rel="noopener noreferrer">/venue-survey</a>
            </p>
            {/* 2026-12-18 운영자 «2부화면 어디 있냐고» — 저장되지 않는 미리보기(유형은 미리보기 화면 위 단추로 바꾼다).
                2026-12-19 부터 새 설문(v2, 7유형·개요 한 장) 화면이고 관리자 로그인일 때만 열린다 */}
            <p className="mt-2 flex flex-wrap items-center gap-2 text-[13px] text-ink-soft">
                새 설문 미리보기(관리자만 · 저장 안 됨):
                <a className="rounded-full bg-card px-3 py-1 font-semibold text-accent no-underline shadow-[inset_0_0_0_1px_var(--pk-line)]" href="/venue-survey/preview?type=theater&part=1" target="_blank" rel="noopener noreferrer">1부 미리보기</a>
                <a className="rounded-full bg-card px-3 py-1 font-semibold text-accent no-underline shadow-[inset_0_0_0_1px_var(--pk-line)]" href="/venue-survey/preview?type=theater&part=2" target="_blank" rel="noopener noreferrer">2부 미리보기</a>
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
                {(Object.keys(FILTER_KO) as Filter[]).filter(f => review || f !== "confirmed").map(f => (
                    <button key={f} type="button" onClick={() => setFilter(f)} className={pill(filter === f)}>{FILTER_KO[f]} {count(f)}</button>
                ))}
            </div>
            {error && <p className="pica-err mt-6" role="alert">{error}</p>}
            {loading ? <p className="mt-6 text-[14px] text-ink-soft">불러오는 중…</p> : (
                <ul className="mt-6 flex flex-col gap-3">
                    {shown.length === 0 && <li className="text-[14px] text-ink-soft">해당하는 공간이 없습니다.</li>}
                    {shown.map(r => (
                        <li key={r.token} className={`rounded-[14px] bg-card p-4 shadow-[0_1px_4px_rgba(30,26,21,.08)] ${r.revoked ? "opacity-60" : ""}`}>
                            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                                <span className="text-[16.5px] font-bold text-ink">{r.target_name}</span>
                                <span className="text-[13px] text-ink-soft">
                                    {typeLabel(SURVEY, r.survey?.type || r.type)} · {r.region || r.survey?.self_address || "-"}
                                    {r.handle ? ` · ${r.handle}` : ""}{r.consent_kind ? ` · ${r.consent_kind}` : ""}{r.source === "self" ? " · 스스로 답함" : ""}
                                </span>
                                {review && r.survey && (
                                    <span className={`rounded px-2 py-0.5 text-xs font-bold ${r.survey.status === "confirmed" ? "bg-[#e6efe9] text-accent" : r.survey.status === "rejected" ? "bg-[#ebe4d7] text-ink-soft" : "bg-amber-100 text-amber-800"}`}>
                                        {STATUS_KO[r.survey.status] || r.survey.status}
                                    </span>
                                )}
                                {r.revoked && <span className="rounded bg-[#fbeae7] px-2 py-0.5 text-xs font-bold text-[#8f2218]">링크 끊음</span>}
                            </div>
                            <p className="mt-1 text-[13px] text-ink-soft">
                                연 때 {kstStamp(r.opened_at) || "-"} · 1부 {kstStamp(r.part1_at) || "-"} · 2부 {kstStamp(r.part2_at) || "-"}
                                {r.survey?.confirmed_at ? ` · 확인 ${kstStamp(r.survey.confirmed_at)} (${r.survey.confirmed_by})` : ""}
                            </p>
                            <div className="mt-2 flex flex-wrap items-center gap-2">
                                <button type="button" className={small} onClick={() => copy(r)}>{copied === r.token ? "복사함" : "링크 복사"}</button>
                                {r.survey && <button type="button" className={small} onClick={() => setOpen(open === r.token ? null : r.token)}>{open === r.token ? "답 닫기" : "답 보기"}</button>}
                                {review && r.survey && r.survey.status !== "confirmed" && <button type="button" className="h-8 rounded-full bg-accent px-3 text-[12.5px] font-bold text-white" onClick={() => setStatus(r, "confirmed")}>확인</button>}
                                {review && r.survey && r.survey.status === "new" && <button type="button" className={small} onClick={() => setStatus(r, "rejected")}>반려</button>}
                                {review && r.survey && r.survey.status !== "new" && <button type="button" className={small} onClick={() => setStatus(r, "new")}>확인 대기로</button>}
                                <button type="button" className={small} onClick={() => setRevoked(r, !r.revoked)}>{r.revoked ? "링크 살리기" : "링크 끊기"}</button>
                            </div>
                            {open === r.token && r.survey && <Answers s={r.survey} />}
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}

function Answers({ s }: { s: Survey }) {
    return (
        <div className="mt-3 border-t border-line pt-3 text-[14px] text-ink">
            <p><b>답한 분</b> {s.respondent || "-"} · <b>연락처</b> <span className="select-all">{s.contact_private || "-"}</span> · 공개 동의 {s.consent ? "함" : "안 함"} · 사진 동의 {s.photo_consent ? "함" : "안 함"}</p>
            {SURVEY.sections.map(sec => {
                const items = sec.items.filter(it => s.answers[it.id] !== undefined && s.answers[it.id] !== null && s.answers[it.id] !== "");
                if (!items.length) return null;
                return (
                    <div key={sec.id} className="mt-3">
                        <p className="text-[13px] font-bold text-ink-soft">{sec.part}부 · {sec.label}</p>
                        <dl className="mt-1 flex flex-col gap-1">
                            {items.map(it => (
                                <div key={it.id} className="flex flex-wrap gap-x-2">
                                    <dt className="text-ink-soft">{it.q} <span className="text-[11.5px]">({PUBLISH_LABEL[it.publish]})</span></dt>
                                    <dd className="font-bold">{showValue(s.answers[it.id])}</dd>
                                </div>
                            ))}
                        </dl>
                    </div>
                );
            })}
        </div>
    );
}
