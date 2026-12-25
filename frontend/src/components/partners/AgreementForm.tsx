"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { BUSAN_DISTRICTS } from "@/lib/regions";
import {
    ACTIVITY_FIELDS, ACTIVITY_FIELD_VALUES, AFTER_SUBMIT, CONTACT_REQUIRED, GN_CITIES, LINK_REQUIRED, APPLICANT_TYPES, CONSENT_ITEMS, CONSENT_KEYS, CONSENT_ORG_AUTH, CONSENT_PRIVACY, CONSENT_SUMMARY, CONTACT_EMAIL, EMPTY_AGREEMENT, EXTRAS, IS_DRAFT, PRIVACY_NOTICE, STATUS_LABEL,
    TERMS_SECTIONS, TERMS_VERSION, checkAgreement, toRow, type AgreementInput,
} from "@/lib/partnerAgreement";
import { loginHref } from "@/lib/reports";
import { agreementHandoff, fillAgreement, fitsFill } from "@/lib/spaceHandoff";
import { SpaceSurveyCard, SpaceSurveyLink, type SurveyState } from "./SpaceSurveyCard";

// 정보 제공 협약(동의) 받기 (specs/016). /partners 맨 끝 #join 에 들어간다.
// 로그인한 사람만 보낸다 (specs/023, 운영자 2026-11-27 «카톡은 채널구독, 피카에서는 로그인»).
// 다만 양식은 로그인 없이 그대로 보인다(운영자 «프로필에서의 링크는 클릭하자마자 구글로그인이 뜨면 안되고. 피카가 먼저 떠야지»).
// 로그인하지 않았으면 맨 아래 버튼이 «로그인하고 보내기»이고, 적던 내용은 이 탭에 잠깐 넣어 두었다가(DRAFT_KEY) 돌아오면 되살린다.
// 앱 안 브라우저 안내는 로그인 화면(/login)에서만 보인다.
// 보내기는 DB 함수 submit_partner_agreement() 로만(회원 하루 3건·같은 연락처 하루 1번). 운영자가 확인해야 협약으로 표시된다.
// 필수 동의 체크는 «전체 동의» 하나다(네 항목은 그 아래 목록, 개인정보는 따로 구분).
// 순서(2026-12-18 개편, 시안 docs/design/partners_landing_2026-12-18): 누구인가요 → 이름 → 활동 분야(선택, 칩 2단계) → 공식 계정(인스타·홈페이지 하나 필수)
// → 주로 활동하는 곳(선택, 부산·경남 → 구·군/시·군) → 단체만: 공연장·직접 운영 공간 주소 → 담당자 이름 → 연락처(전화·이메일 하나 필수) → 더 적기 → 동의 → 보내기.
// 공간이면 보낸 뒤 «공간 안내 설문»으로 잇고, 설문에서 건너오면 거기 적은 내용으로 빈칸을 채운다(운영자 2026-12-24, lib/spaceHandoff.ts).
// 고유번호 칸은 뺐다(운영자 12/18 «고유번호나 사업자등록번호는 삭제해» — DB 칼럼과 옛 값은 남김).
const DRAFT_KEY = "pica-agreement-draft";
type Mine = { id: string; org_name: string; status: string; created_at: string; withdraw_requested_at: string | null; applicant_type: string | null; runs_space: boolean | null };

function day(iso: string) {
    const d = new Date(iso);
    return `${d.getMonth() + 1}월 ${d.getDate()}일`;
}

const field = "h-[52px] w-full rounded-[14px] border-0 bg-paper px-4 text-[16px] text-ink shadow-[inset_0_0_0_1.5px_var(--pk-line)] outline-none placeholder:text-[#a39a8c] focus:bg-card focus:shadow-[inset_0_0_0_2px_var(--pk-accent)] disabled:opacity-55";
const label = "mb-2 block text-[15px] font-bold text-ink";
const hint = "font-medium text-[13px] text-ink-soft";
const sub = "mb-1.5 block text-[14px] font-semibold text-ink";
const chip = (on: boolean) => `h-10 rounded-full px-4 text-[15px] font-semibold ${on ? "bg-accent-soft text-accent shadow-[inset_0_0_0_1.5px_var(--pk-accent)]" : "bg-card text-ink shadow-[inset_0_0_0_1.5px_#cfc5b4]"}`;
const group = (bad: boolean) => `m-0 grid gap-3 rounded-[16px] border-0 bg-paper p-4 ${bad ? "shadow-[inset_0_0_0_2px_#b3261e]" : ""}`;
const check = "mt-0.5 h-6 w-6 shrink-0 accent-[var(--pk-accent)]";

export function AgreementForm() {
    const [form, setForm] = useState<AgreementInput>(EMPTY_AGREEMENT);
    const [errors, setErrors] = useState<string[]>([]);
    const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
    const [loggedIn, setLoggedIn] = useState<boolean | undefined>(undefined);   // undefined = 확인 중
    const [mine, setMine] = useState<Mine[]>([]);
    const [surveys, setSurveys] = useState<Record<string, SurveyState> | null>(null);   // 신청별 공간 설문 상태(null = 읽는 중)
    const [sentId, setSentId] = useState<string | null>(null);
    const [filled, setFilled] = useState<string[]>([]);   // 설문에서 가져와 채운 칸 이름
    const [uid, setUid] = useState<string | null>(null);
    const [trap, setTrap] = useState("");
    const [groupPicked, setGroupPicked] = useState("");   // 활동 분야 칩 1단계(공연·전시·그 밖)
    const [areaPicked, setAreaPicked] = useState("");     // 주로 활동하는 곳 1단계(부산·경남) — 시군을 아직 안 고른 경남
    const [bad, setBad] = useState({ link: false, contact: false });   // 둘 중 하나 필수 묶음의 빨간 테두리

    // 내가 보낸 것만 고른다. 일반 회원은 DB 정책으로도 자기 것만 읽히지만, 관리자는 모든 신청이 읽혀서
    // 걸러 주지 않으면 남이 보낸 신청까지 «내가 보낸 신청»에 보인다 (운영자 2026-11-28 «내가 보낸것도 아니고 나는 관리자인데»)
    const loadMine = useCallback(async (uid: string) => {
        const { data } = await supabase.from("partner_agreements")
            .select("id, org_name, status, created_at, withdraw_requested_at, applicant_type, runs_space")
            .eq("user_id", uid)
            .order("created_at", { ascending: false }).limit(20);
        setMine((data || []) as Mine[]);
        // 이미 설문에 답했거나 DM 으로 링크를 받은 공간에 새 설문을 또 권하지 않으려고 읽는다. 못 읽으면 «모름»으로 두고 안내는 보인다
        const { data: st } = await supabase.rpc("my_space_survey_states");
        setSurveys(Object.fromEntries(((st || []) as { agreement_id: string; state: SurveyState }[]).map(s => [s.agreement_id, s.state])));
    }, []);

    useEffect(() => {
        supabase.auth.getSession().then(({ data: { session } }) => {
            setLoggedIn(!!session?.user);
            if (session?.user) { setUid(session.user.id); loadMine(session.user.id); }
        });
        // 로그인하러 가기 전에 적던 내용을 되살린다(이 탭에서만, 보낸 뒤에는 지운다)
        let start = EMPTY_AGREEMENT;
        try {
            const saved = sessionStorage.getItem(DRAFT_KEY);
            if (saved) {
                const d = JSON.parse(saved) as Partial<AgreementInput>;
                // 옛 한 칸 주소(official_url)로 적어 둔 임시 저장은 인스타그램·홈페이지 칸으로 옮긴다
                const old = (d.official_url || "").trim();
                const moved = old && !d.insta_handle && !d.homepage ? (/instagram\.com\//i.test(old) ? { insta_handle: old } : { homepage: old }) : {};
                start = { ...EMPTY_AGREEMENT, ...d, ...moved, official_url: "", reg_no: "", fields: Array.isArray(d.fields) ? d.fields : [] };
            }
        } catch { /* 저장소를 못 쓰면 빈 양식으로 */ }
        // 공간 안내 설문이나 공간 고치기에서 건너왔으면 거기 적은 내용으로 채운다. 로그인하러 갈 때 지우므로(goLogin) 남아 있으면 임시 저장보다 새것이다
        // — 다른 단체를 적다 만 임시 저장과 섞이지 않게 그때는 빈 양식에서 시작한다
        const fromSurvey = agreementHandoff.read();
        if (fromSurvey) {
            const of = (a: Partial<AgreementInput>) => ({ name: a.org_name, insta: a.insta_handle, address: a.space_address });
            // 넘어온 값에 계정이 없으면 견줄 것이 이름뿐이다 — 이름이 비었거나 지역이 다른 임시 저장은 다른 곳의 것으로 본다
            const other = !fitsFill(of(start), of(fromSurvey))
                || (!fromSurvey.insta_handle && (!start.org_name.trim() || (!!start.region && !!fromSurvey.region && start.region !== fromSurvey.region)));
            const r = fillAgreement(other ? EMPTY_AGREEMENT : start, fromSurvey);
            start = r.form;
            // eslint-disable-next-line react-hooks/set-state-in-effect -- 이 탭에 넣어 둔 값을 처음 한 번 읽는다
            setFilled(r.filled);
        }
        if (start !== EMPTY_AGREEMENT) setForm(start);
    }, [loadMine]);

    const goLogin = () => {
        try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify(form)); agreementHandoff.clear(); } catch { /* 못 넣으면 돌아와서 다시 적는다 */ }
        window.location.assign(loginHref("/partners#join"));
    };

    // 값은 이벤트 처리 중에 먼저 읽는다(나중에 도는 상태 갱신 함수 안에서는 currentTarget 이 비어 있다)
    const setText = (k: keyof AgreementInput) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
        const value = e.currentTarget.value;
        setForm(f => ({ ...f, [k]: value }));
    };
    const setCheck = (k: keyof AgreementInput) => (e: React.ChangeEvent<HTMLInputElement>) => {
        const checked = e.currentTarget.checked;
        setForm(f => ({ ...f, [k]: checked }));
    };

    const send = async (e: React.FormEvent) => {
        e.preventDefault();
        if (trap) return;
        if (!loggedIn) { goLogin(); return; }
        const errs = checkAgreement(form);
        setErrors(errs);
        const nb = { link: errs.includes(LINK_REQUIRED), contact: errs.includes(CONTACT_REQUIRED) };
        setBad(nb);
        if (nb.link) document.getElementById("pa-link-box")?.scrollIntoView({ block: "center", behavior: "smooth" });
        else if (nb.contact) document.getElementById("pa-contact-box")?.scrollIntoView({ block: "center", behavior: "smooth" });
        if (errs.length) return;
        setState("sending");
        const { data: newId, error } = await supabase.rpc("submit_partner_agreement", { p: toRow(form) });
        if (error) {
            setState("idle");
            setErrors([
                error.message.includes("login_required") ? "로그인이 풀렸어요. 화면을 새로 고쳐 다시 로그인한 뒤 보내 주세요."
                    : error.message.includes("name_required") ? "담당자 이름을 적어 주세요."
                    : error.message.includes("official_required") ? LINK_REQUIRED
                    : error.message.includes("contact_required") ? CONTACT_REQUIRED
                    : error.message.includes("bad_email") ? "이메일 주소 모양을 확인해 주세요."
                    : error.message.includes("bad_homepage") ? "홈페이지 주소는 https:// 로 시작하게 적어 주세요."
                    : error.message.includes("bad_insta") ? "인스타그램 계정은 @계정 모양으로 적어 주세요."
                    : error.message.includes("daily_limit") ? "오늘 신청이 많아 더 받을 수 없어요. 내일 다시 보내 주시거나 메일로 알려 주세요."
                    : error.message.includes("duplicate") ? "같은 이름·연락처로 오늘 이미 받았어요. 확인한 뒤 연락드릴게요."
                        : `보내지 못했어요. 잠시 뒤 다시 해 주시거나 메일(${CONTACT_EMAIL})로 알려 주세요.`,
            ]);
            return;
        }
        setSurveys(null);
        setSentId(typeof newId === "string" ? newId : null);
        setState("sent");
        setForm(EMPTY_AGREEMENT);
        setFilled([]);
        agreementHandoff.clear();
        try { sessionStorage.removeItem(DRAFT_KEY); } catch { /* 무시 */ }
        if (uid) loadMine(uid);
    };

    const withdraw = async (m: Mine) => {
        if (!window.confirm(`«${m.org_name}» 협약 철회를 요청할까요? 피카가 7일 안에 단체 정보를 내리고 협약 표시를 지워요.`)) return;
        const { data, error } = await supabase.rpc("request_partner_withdrawal", { p_id: m.id });
        if (error || !data) { window.alert(`요청하지 못했어요. 메일(${CONTACT_EMAIL})로 알려 주세요.`); return; }
        if (uid) loadMine(uid);
    };

    const myList = mine.length > 0 && (
        <div className="mt-8">
            <h3 className="text-[17px] font-bold text-ink">내가 보낸 신청</h3>
            <ul className="mt-2 flex flex-col gap-2">
                {mine.map(m => (
                    <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 border-[1.5px] border-line bg-[var(--pk-card)] px-4 py-3 text-[15px] text-ink">
                        <span><b>{m.org_name}</b> · {day(m.created_at)} · {STATUS_LABEL[m.status] || m.status}
                            {m.withdraw_requested_at && m.status !== "withdrawn" && " · 철회 요청함"}</span>
                        {(m.status === "new" || m.status === "confirmed") && !m.withdraw_requested_at && (
                            <button type="button" onClick={() => withdraw(m)} className="min-h-11 text-[14px] underline underline-offset-4">철회 요청</button>
                        )}
                        {!(state === "sent" && m.id === sentId) && (m.status === "new" || m.status === "confirmed") && !m.withdraw_requested_at && surveys
                            && <SpaceSurveyLink id={m.id} state={surveys[m.id]} runsSpace={!!m.runs_space} />}
                    </li>
                ))}
            </ul>
        </div>
    );

    if (state === "sent") {
        const sentRow = mine.find(m => m.id === sentId);
        return (
            <div>
                <div className="border-2 border-[var(--pk-accent)] bg-[var(--pk-card)] p-5 text-[15px] leading-relaxed text-ink">
                    <p className="text-[18px] font-bold">받았어요. 고맙습니다.</p>
                    <ol className="mt-3 list-decimal space-y-1.5 pl-5">
                        {AFTER_SUBMIT.map(t => <li key={t}>{t}</li>)}
                    </ol>
                    <p className="mt-3 text-[14px] text-ink-soft">메일: <span className="select-all font-mono">{CONTACT_EMAIL}</span></p>
                    <button type="button" onClick={() => setState("idle")} className="mt-4 min-h-11 underline underline-offset-4">다른 단체로 하나 더 보내기</button>
                </div>
                {sentRow && surveys && <SpaceSurveyCard id={sentRow.id} state={surveys[sentRow.id]} runsSpace={!!sentRow.runs_space} person={sentRow.applicant_type === "person"} />}
                {myList}
            </div>
        );
    }

    // 활동 분야 2단계(칩): 1단계 분야를 누르면 세부 칩이 열리고, 세부는 여러 개 고를 수 있다.
    // 저장: 세부를 골랐으면 세부들, 공연·전시만 골랐으면 [분야], «그 밖»만이면 [](DB 허용 목록에 «그 밖»은 없다)
    const savedGroup = ACTIVITY_FIELDS.find(g => form.fields.some(v => v === g.group || g.items.includes(v)))?.group || "";
    const fieldGroup = groupPicked || savedGroup;
    const subs = ACTIVITY_FIELDS.find(g => g.group === fieldGroup)?.items || [];
    const pickedSubs = form.fields.filter(v => subs.includes(v));
    const fieldsFor = (g: string, picked: string[]) => picked.length ? ACTIVITY_FIELD_VALUES.filter(v => picked.includes(v)) : g && g !== "그 밖" ? [g] : [];
    const pickGroup = (g: string) => {
        const next = fieldGroup === g ? "" : g;   // 같은 분야를 다시 누르면 끈다
        setGroupPicked(next);
        setForm(f => ({ ...f, fields: fieldsFor(next, []) }));
    };
    const toggleSub = (v: string) => {
        const next = pickedSubs.includes(v) ? pickedSubs.filter(x => x !== v) : [...pickedSubs, v];
        setForm(f => ({ ...f, fields: fieldsFor(fieldGroup, next) }));
    };

    // 주로 활동하는 곳 2단계: 부산 → 구·군(district), 경남 → 시군(region 짧은 이름)
    const area = form.region === "부산" ? "부산" : form.region ? "경남" : areaPicked;
    const pickArea = (v: string) => {
        setAreaPicked(v);
        setForm(f => ({ ...f, region: v === "부산" ? "부산" : "", district: "" }));
    };
    const city = area === "부산" ? form.district : form.region;
    const pickCity = (v: string) => setForm(f => area === "부산" ? { ...f, region: "부산", district: v } : { ...f, region: v, district: "" });
    const org = form.applicant_type !== "person";

    const allAgreed = CONSENT_KEYS.every(k => form[k]);
    const setAll = (e: React.ChangeEvent<HTMLInputElement>) => {
        const v = e.currentTarget.checked;
        setForm(f => ({ ...f, agree_listing: v, agree_collect: v, agree_confirm: v, agree_privacy: v }));
    };

    return (
        <div>
            <form onSubmit={send} className="relative flex flex-col gap-[18px]" noValidate>
                {filled.length > 0 && (
                    <p className="m-0 rounded-[14px] bg-accent-soft px-4 py-3 text-[15px] leading-relaxed text-ink" role="status">
                        가져온 내용으로 채웠어요: {filled.join(", ")}. 맞는지 보고 고쳐 주세요.
                    </p>
                )}
                <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="개인인지 단체·공간인지">
                    {APPLICANT_TYPES.map(t => (
                        <label key={t.value} className={`flex min-h-[52px] cursor-pointer items-center justify-center gap-2 rounded-full px-3 text-center text-[15px] font-bold leading-tight ${form.applicant_type === t.value ? "bg-accent-soft text-accent shadow-[inset_0_0_0_1.5px_var(--pk-accent)]" : "bg-card text-ink shadow-[inset_0_0_0_1.5px_#cfc5b4]"}`}>
                            <input type="radio" name="pa-type" className="sr-only" checked={form.applicant_type === t.value} onChange={() => setForm(f => ({ ...f, applicant_type: t.value }))} />
                            <span>{t.label}{t.value === "person" && <> · {t.hint}</>}</span>
                        </label>
                    ))}
                </div>

                <div>
                    <label htmlFor="pa-org" className={label}>{form.applicant_type === "person" ? "활동 이름" : "단체·활동 이름"} <i className="not-italic text-accent">*</i></label>
                    <input id="pa-org" value={form.org_name} onChange={setText("org_name")} maxLength={120} className={field}
                        placeholder={form.applicant_type === "person" ? "작가 이름, 활동명" : "극단 이름, 갤러리 이름, 활동명"} autoComplete={form.applicant_type === "person" ? "name" : "organization"} />
                </div>

                {/* 활동 분야(선택) — 운영자 12/18 «활동분야 장르를 밖으로 빼». 칩 2단계 */}
                <div>
                    <span className={label}>활동 분야 <span className={hint}>고르면 알맞은 분야에 실어요</span></span>
                    <div className="flex flex-wrap gap-2">
                        {ACTIVITY_FIELDS.map(g => <button key={g.group} type="button" aria-pressed={fieldGroup === g.group} onClick={() => pickGroup(g.group)} className={chip(fieldGroup === g.group)}>{g.group}</button>)}
                    </div>
                    {fieldGroup && (
                        <div className="mt-2 flex flex-wrap gap-2">
                            {subs.map(v => <button key={v} type="button" aria-pressed={pickedSubs.includes(v)} onClick={() => toggleSub(v)} className={`${chip(pickedSubs.includes(v))} !h-9 !px-3 !text-[14px]`}>{v}</button>)}
                        </div>
                    )}
                </div>

                <fieldset id="pa-link-box" className={group(bad.link)}>
                    <legend className={`${label} float-left mb-0 w-full`}>공식 계정 <i className="not-italic text-accent">*</i> <span className={hint}>둘 중 하나는 꼭 적어 주세요</span></legend>
                    <div>
                        <label htmlFor="pa-insta" className={sub}>인스타그램</label>
                        <input id="pa-insta" value={form.insta_handle} onChange={e => { setText("insta_handle")(e); if (bad.link) setBad(b => ({ ...b, link: false })); }} maxLength={80} className={`${field} bg-card`} placeholder="@계정" autoCapitalize="none" />
                    </div>
                    <div>
                        <label htmlFor="pa-home" className={sub}>홈페이지</label>
                        <input id="pa-home" type="url" inputMode="url" value={form.homepage} onChange={e => { setText("homepage")(e); if (bad.link) setBad(b => ({ ...b, link: false })); }} maxLength={500} className={`${field} bg-card`} placeholder="https://" />
                    </div>
                    {bad.link && <p className="m-0 text-[13px] font-semibold leading-snug text-[#b3261e]">{LINK_REQUIRED}</p>}
                </fieldset>

                <div>
                    <span className={label}>주로 활동하는 곳 <span className={hint}>선택</span></span>
                    <div className="grid grid-cols-[1fr_1.3fr] gap-2">
                        <select id="pa-area" aria-label="부산·경남" value={area} onChange={e => pickArea(e.currentTarget.value)} className={field}>
                            <option value="">부산·경남</option>
                            <option value="부산">부산</option>
                            <option value="경남">경남</option>
                        </select>
                        <select id="pa-city" aria-label={area === "부산" ? "구·군" : "시·군"} value={city} disabled={!area} onChange={e => pickCity(e.currentTarget.value)} className={field}>
                            <option value="">{area === "부산" ? "구·군 고르기" : area === "경남" ? "시·군 고르기" : "구·군 / 시·군"}</option>
                            {area === "부산" && BUSAN_DISTRICTS.map(d => <option key={d.name} value={d.name}>{d.name}</option>)}
                            {area === "경남" && GN_CITIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
                        </select>
                    </div>
                </div>

                {org && form.applicant_type && (
                    <div className="grid gap-3">
                        <div>
                            <label htmlFor="pa-venue" className={label}>주로 쓰는 공연장·전시장 <span className={hint}>선택</span></label>
                            <input id="pa-venue" value={form.venue_name} onChange={setText("venue_name")} maxLength={120} className={field} placeholder="예) ○○소극장" />
                        </div>
                        <label className="flex items-center gap-2.5 text-[15px] font-semibold text-ink">
                            <input type="checkbox" className="h-[22px] w-[22px] accent-[var(--pk-accent)]" checked={form.runs_space} onChange={setCheck("runs_space")} /> 직접 운영하는 공간이에요
                        </label>
                        {form.runs_space && (
                            <div>
                                <label htmlFor="pa-addr" className={label}>공간 주소 <span className={hint}>지도·길찾기에 써요</span></label>
                                <input id="pa-addr" value={form.space_address} onChange={setText("space_address")} maxLength={200} className={field} placeholder="도로명 주소" autoComplete="street-address" />
                                <p className="mt-2 text-[14px] leading-relaxed text-ink-soft">신청을 보내면 공간 안내 설문도 이어서 안내해요. 여기 적은 내용은 채워 둬요.</p>
                            </div>
                        )}
                    </div>
                )}

                <div>
                    {/* 운영자 2026-12-01 «협약하는 사람 이름도 입력칸을 만들어» — 개인·단체 모두 필수 */}
                    <label htmlFor="pa-contact-name" className={label}>담당자 이름 <i className="not-italic text-accent">*</i> <span className={hint}>공개하지 않아요</span></label>
                    <input id="pa-contact-name" value={form.contact_name} onChange={setText("contact_name")} maxLength={60} className={field} placeholder="연락받을 분 이름" autoComplete="name" />
                </div>

                <fieldset id="pa-contact-box" className={group(bad.contact)}>
                    <legend className={`${label} float-left mb-0 w-full`}>연락처 <i className="not-italic text-accent">*</i> <span className={hint}>둘 중 하나는 꼭 · 공개하지 않아요</span></legend>
                    <div>
                        <label htmlFor="pa-tel" className={sub}>전화</label>
                        <input id="pa-tel" type="tel" inputMode="tel" value={form.contact_private} onChange={e => { setText("contact_private")(e); if (bad.contact) setBad(b => ({ ...b, contact: false })); }} maxLength={40} className={`${field} bg-card`} placeholder="010-0000-0000" autoComplete="tel" />
                    </div>
                    <div>
                        <label htmlFor="pa-mail" className={sub}>이메일</label>
                        <input id="pa-mail" type="email" inputMode="email" value={form.contact_email} onChange={e => { setText("contact_email")(e); if (bad.contact) setBad(b => ({ ...b, contact: false })); }} maxLength={120} className={`${field} bg-card`} placeholder="노출·클릭 정리와 안내를 보낼 곳" autoComplete="email" />
                    </div>
                    {bad.contact && <p className="m-0 text-[13px] font-semibold leading-snug text-[#b3261e]">{CONTACT_REQUIRED}</p>}
                </fieldset>

                <details className="rounded-[14px] px-4 shadow-[inset_0_0_0_1.5px_var(--pk-line)]">
                    <summary className="flex min-h-[52px] cursor-pointer items-center text-[15px] font-bold text-ink">더 적기 (선택)</summary>
                    <div className="grid gap-3 pb-4">
                        {org && form.applicant_type && (
                            <div>
                                <label htmlFor="pa-rep" className={sub}>대표자</label>
                                <input id="pa-rep" value={form.representative} onChange={setText("representative")} maxLength={60} className={field} />
                            </div>
                        )}
                        <div>
                            <label htmlFor="pa-public" className={sub}>공개해도 되는 문의 연락처</label>
                            <input id="pa-public" value={form.contact_public} onChange={setText("contact_public")} maxLength={200} className={field} placeholder="예매 문의 전화 등" />
                        </div>
                        {EXTRAS.map(x => (
                            <label key={x.key} className="flex gap-3 text-[15px] text-ink"><input type="checkbox" className={check} checked={form[x.key]} onChange={setCheck(x.key)} /><span>{x.label}</span></label>
                        ))}
                        {form.grant_alerts && (
                            <div>
                                <label htmlFor="pa-grant" className={sub}>지원사업 알림용: 지역·장르·단체 형태·활동 연수</label>
                                <textarea id="pa-grant" value={form.grant_profile} onChange={setText("grant_profile")} maxLength={500} rows={2} className={`${field} h-auto py-3`} placeholder="예) 김해 · 연극 · 비영리 민간단체 · 7년" />
                            </div>
                        )}
                    </div>
                </details>
                <div aria-hidden="true" className="absolute left-[-9999px] h-0 w-0 overflow-hidden">
                    <label htmlFor="pa-website">비워 두세요</label>
                    <input id="pa-website" tabIndex={-1} autoComplete="off" value={trap} onChange={e => setTrap(e.currentTarget.value)} />
                </div>

                <fieldset>
                    <legend className="sr-only">동의</legend>
                    <div className="rounded-[14px] bg-paper p-4">
                        <label className="flex cursor-pointer items-center gap-3">
                            <input type="checkbox" className={check} checked={allAgreed} onChange={setAll} />
                            <span className="text-[16px] font-bold leading-snug text-ink">아래 내용에 모두 동의해요 *</span>
                        </label>
                        <ul className="mt-3 flex flex-col gap-1.5 text-[14.5px] leading-relaxed text-ink">
                            {CONSENT_ITEMS.map(it => <li key={it.title}><b>{it.title}</b> · {it.text}</li>)}
                            {form.applicant_type === "org" && <li><b>{CONSENT_ORG_AUTH.title}</b> · {CONSENT_ORG_AUTH.text}</li>}
                            <li><b>{CONSENT_PRIVACY.title}</b> · {CONSENT_PRIVACY.text}</li>
                        </ul>
                        <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-line pt-3 text-[15px] text-ink" role="radiogroup" aria-label="포스터·사진 사용">
                            <b>포스터·사진 *</b>
                            <label className="flex min-h-11 cursor-pointer items-center gap-2"><input type="radio" name="pa-image" className="h-5 w-5 accent-[var(--pk-accent)]" checked={form.image_use === "yes"} onChange={() => setForm(f => ({ ...f, image_use: "yes" }))} />써도 돼요</label>
                            <label className="flex min-h-11 cursor-pointer items-center gap-2"><input type="radio" name="pa-image" className="h-5 w-5 accent-[var(--pk-accent)]" checked={form.image_use === "no"} onChange={() => setForm(f => ({ ...f, image_use: "no" }))} />글 정보만</label>
                        </div>
                        <details className="mt-1 text-[14px] leading-relaxed text-ink">
                            <summary className="flex min-h-11 cursor-pointer items-center text-[14px] font-bold text-ink-soft underline underline-offset-4">자세히 보기{IS_DRAFT ? " (동의서 초안)" : ""}</summary>
                            <p className="mt-1"><b>개인정보 안내</b> — {PRIVACY_NOTICE} <Link href="/privacy" className="underline underline-offset-2">개인정보처리방침</Link></p>
                            <p className="mt-2"><b>이미지</b> — {CONSENT_SUMMARY.image.text}</p>
                            {IS_DRAFT && <p className="mt-2 text-ink-soft">법률 검토 전 초안이에요({TERMS_VERSION}). 문구가 바뀌면 신청한 단체에 먼저 알려 드려요.</p>}
                            {TERMS_SECTIONS.map(sec => (
                                <section key={sec.title} className="mt-3">
                                    <h4 className="font-bold">{sec.title}</h4>
                                    <ol className="mt-1 list-decimal space-y-1 pl-5">
                                        {sec.items.map((it, k) => <li key={k}>{it.strong && <b>{it.strong}</b>}{it.strong && it.text ? " " : ""}{it.text}</li>)}
                                    </ol>
                                </section>
                            ))}
                        </details>
                    </div>
                </fieldset>

                {errors.length > 0 && (
                    <ul className="list-disc rounded-[12px] bg-soft py-3 pl-8 pr-3 text-[15px] text-ink" role="alert">
                        {errors.map(e => <li key={e}>{e}</li>)}
                    </ul>
                )}
                <button type="submit" disabled={state === "sending" || loggedIn === undefined} className="h-[52px] w-full rounded-full bg-accent px-5 text-[16px] font-bold text-on-accent disabled:opacity-50">
                    {state === "sending" ? "보내는 중…" : loggedIn ? "동의하고 보내기" : "로그인하고 보내기"}
                </button>
                <p className="text-[14px] leading-relaxed text-ink-soft">
                    {loggedIn
                        ? "보내면 운영자가 확인한 뒤 일주일 안에 연락드려요. 아래 «내가 보낸 신청»에서 진행 상황을 볼 수 있어요."
                        : "보내려면 로그인이 필요해요. 누르면 로그인 화면으로 가고, 적은 내용은 돌아와도 남아 있어요."}
                </p>
            </form>
            {myList}
        </div>
    );
}
