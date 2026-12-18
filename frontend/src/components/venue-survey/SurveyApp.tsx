"use client";

import { createContext, useContext, useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { SITE_URL } from "@/lib/site";
import { SURVEY } from "@/lib/venueSurveyDef";
import {
    buildPayload, checkPart, kstStamp, serverErrorText, typeFromAnswer, typeOption, visibleSections,
    type Answers, type FieldError, type Item, type TypeId,
} from "@/lib/venueSurvey";
import { LandingBody, LandingHero, type LandingStats } from "./Landing";

// 공간 안내 설문 (specs/033). 로그인 없이 연다. 읽기·쓰기는 DB 함수 get_venue_survey / submit_venue_survey 로만.
// 토큰 링크(/venue-survey/<토큰>)는 공간 이름·유형이 미리 들어가고, 같은 링크로 이어서 답하거나 고친다.
// 토큰 없는 «우리 공간도 답하기»는 1부를 보내면 그 공간 링크가 새로 생기고 주소가 그 링크로 바뀐다.
// 2026-12-18 운영자 «2부화면 어디 있냐고», «링크주소로 열으라고»:
//  - /venue-survey/<토큰>?part=2 → 1부를 냈으면 바로 2부, 안 냈으면 1부를 먼저 열고 안내. ?part=1 → 바로 1부
//  - /venue-survey/preview?part=1|2&type=theater|gallery|music|special → 운영자 미리보기. DB 를 읽지도 쓰지도 않는다(보내기는 검사만)

type View = "loading" | "landing" | "form1" | "done1" | "form2" | "done2" | "bad";
type Loaded = {
    name: string; type: TypeId | null; source: string; answers: Answers; respondent: string | null;
    has_contact: boolean; consent: boolean; photo_consent: boolean; part1_at: string | null; part2_at: string | null;
};

// 2026-12-18 운영자 «partners 페이지 처럼 디자인 정리해»: 버튼·입력 칸·선택 카드를 /partners 신청 양식(AgreementForm)과 같은 모양으로
const btn = "inline-flex min-h-[52px] items-center justify-center rounded-full px-6 text-[16px] font-bold no-underline";
const primary = `${btn} bg-accent text-on-accent disabled:opacity-50`;
const secondary = `${btn} bg-card text-ink shadow-[inset_0_0_0_1.5px_#cfc5b4]`;
const field = "w-full rounded-[14px] border-0 bg-paper px-4 py-3.5 text-[16px] text-ink shadow-[inset_0_0_0_1.5px_var(--pk-line)] outline-none placeholder:text-[#a39a8c] focus:bg-card focus:shadow-[inset_0_0_0_2px_var(--pk-accent)]";
const bad = "!shadow-[inset_0_0_0_2px_#b3261e]";
const errText = "mt-1.5 text-[13.5px] font-semibold text-[#b3261e]";
const card = "rounded-[24px] bg-card shadow-[0_1px_4px_rgba(30,26,21,.06)]";

type Props = { token?: string; stats: LandingStats; part?: 1 | 2; preview?: boolean; previewType?: TypeId | null };

export function SurveyApp(props: Props) {
    return (
        <PreviewCtx.Provider value={props.preview ? previewLinks(props.part === 2 ? 2 : 1, props.previewType || null) : null}>
            <SurveyInner {...props} />
        </PreviewCtx.Provider>
    );
}

function SurveyInner({ token: initialToken, stats, part: startPart, preview, previewType }: Props) {
    const [token, setToken] = useState<string | null>(preview ? null : initialToken || null);
    const [view, setView] = useState<View>(preview ? (startPart === 2 ? "form2" : "form1") : initialToken ? "loading" : startPart === 1 ? "form1" : "landing");
    const [name, setName] = useState<string | null>(preview ? "미리보기 공간" : null);
    const [answers, setAnswers] = useState<Answers>(() => preview && previewType ? { c_type: typeOption(SURVEY, previewType) } : {});
    const [notice, setNotice] = useState("");
    const [hasContact, setHasContact] = useState(false);
    const [part1At, setPart1At] = useState<string | null>(null);
    const [part2At, setPart2At] = useState<string | null>(null);
    const [venue, setVenue] = useState({ name: "", address: "", insta: "" });
    const [errors, setErrors] = useState<FieldError[]>([]);
    const [serverErr, setServerErr] = useState("");
    const [sending, setSending] = useState(false);
    const [copied, setCopied] = useState(false);

    useEffect(() => {
        if (!initialToken || preview) return;
        supabase.rpc("get_venue_survey", { p_token: initialToken }).then(({ data, error }) => {
            if (error || !data) { setView("bad"); return; }
            const d = data as Loaded;
            const a: Answers = { ...(d.answers || {}) };
            if (!a.c_type && d.type) a.c_type = typeOption(SURVEY, d.type);
            if (d.respondent) a.c_respondent = d.respondent;
            if (d.part1_at) a.c_consent = d.consent;
            if (d.part2_at) a.c_photo_consent = d.photo_consent;
            setName(d.name); setAnswers(a); setHasContact(d.has_contact); setPart1At(d.part1_at); setPart2At(d.part2_at);
            // 주소의 ?part= 로 바로 연다. 2부는 1부를 낸 뒤에만(안 냈으면 1부를 열고 안내)
            if (startPart === 2 && d.part1_at) setView("form2");
            else if (startPart === 2) { setNotice("2부는 1부를 보낸 뒤에 이어서 답할 수 있어요. 1부부터 답해 주세요."); setView("form1"); }
            else if (startPart === 1) setView("form1");
            else setView("landing");
        });
    }, [initialToken, preview, startPart]);

    const type = typeFromAnswer(SURVEY, answers.c_type);
    const self = !token && !preview;
    const go = (v: View) => { setErrors([]); setServerErr(""); setNotice(""); setView(v); window.scrollTo({ top: 0 }); };
    const setA = (id: string, v: unknown) => {
        setAnswers(a => ({ ...a, [id]: v }));
        setErrors(es => es.filter(e => e.id !== id));
    };

    const submit = async (part: 1 | 2) => {
        const errs = checkPart(SURVEY, part, type, answers, { hasContact });
        if (part === 1 && self) {
            if (!venue.name.trim()) errs.unshift({ id: "v_name", msg: "공간 이름을 적어 주세요." });
            if (venue.address.trim().length < 2) errs.unshift({ id: "v_address", msg: "공간 주소를 적어 주세요." });
        }
        setErrors(errs);
        setServerErr("");
        if (errs.length) {
            document.getElementById(`q-${errs[0].id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
            return;
        }
        if (preview) { go(part === 1 ? "done1" : "done2"); return; }   // 미리보기: 검사만 하고 저장하지 않는다
        setSending(true);
        const { data, error } = await supabase.rpc("submit_venue_survey", {
            p_token: token, p_part: part, p_answers: buildPayload(SURVEY, part, type, answers),
            p_venue: self ? { name: venue.name.trim(), address: venue.address.trim(), insta: venue.insta.trim() } : null,
        });
        setSending(false);
        if (error) {
            setServerErr(serverErrorText(error.message));
            const id = error.message.match(/(?:bad_value|too_long|unknown_item):(\w+)/)?.[1];
            if (id) setErrors([{ id, msg: "이 칸을 확인해 주세요." }]);
            return;
        }
        const now = new Date().toISOString();
        const newTok = (data as { token?: string } | null)?.token;
        if (!token && newTok) {
            setToken(newTok);
            setName(venue.name.trim());
            window.history.replaceState(null, "", `/venue-survey/${newTok}`);
        }
        if (part === 1) {
            setPart1At(now);
            if (answers.c_contact) { setHasContact(true); setAnswers(a => ({ ...a, c_contact: "" })); }
            go("done1");
        } else {
            setPart2At(now);
            go("done2");
        }
    };

    const link = token ? `${SITE_URL}/venue-survey/${token}` : "";
    const copyLink = async () => {
        try { await navigator.clipboard.writeText(link); setCopied(true); } catch { setCopied(false); }
    };
    const linkBox = token && (
        <div className={`${card} mt-6 p-5 text-[14.5px] leading-relaxed text-ink`}>
            <p className="font-bold">이 공간 설문 링크</p>
            <p className="mt-2 break-all rounded-[12px] bg-paper px-3 py-2.5 font-mono text-[13px] select-all">{link}</p>
            <button type="button" onClick={copyLink} className={`${secondary} mt-3 !min-h-11 w-full`}>{copied ? "복사했어요" : "링크 복사"}</button>
            <p className="mt-1 text-ink-soft">이 링크로 들어오면 이어서 답하거나 고칠 수 있어요.</p>
        </div>
    );

    if (view === "loading") return <Shell><p className="pt-24 text-[15px] text-ink-soft">설문을 여는 중…</p></Shell>;

    if (view === "bad") {
        return (
            <Shell>
                <div className="pt-7">
                    <h1 className="pica-display text-[26px] leading-tight text-ink">링크를 열 수 없어요</h1>
                    <p className="mt-3 text-[15.5px] leading-relaxed text-ink">링크가 맞지 않거나 끊겼어요. 인스타그램 @picka.news로 DM 주시면 새 링크를 보내 드려요.</p>
                    <Link href="/venue-survey" className={`${secondary} mt-5`}>설문 안내 보기</Link>
                </div>
            </Shell>
        );
    }

    if (view === "landing") {
        const actions = (
            <div className="mt-7 grid gap-3">
                {part1At ? (
                    <>
                        <button type="button" className={primary} onClick={() => go("form2")}>{part2At ? "2부 고치기" : "2부 이어서 하기"}</button>
                        <button type="button" className={secondary} onClick={() => go("form1")}>1부 고치기</button>
                    </>
                ) : (
                    <button type="button" className={primary} onClick={() => go("form1")}>1부 시작하기</button>
                )}
                {self && <button type="button" className={secondary} onClick={() => go("form1")}>우리 공간도 답하기</button>}
            </div>
        );
        return (
            <Shell>
                <div>
                    <LandingHero name={name} stats={stats}>
                        {part1At && (
                            <p className="mt-5 rounded-[16px] bg-card px-4 py-3.5 text-[15px] leading-relaxed text-ink shadow-[0_1px_4px_rgba(30,26,21,.06)]">
                                1부를 {kstStamp(part1At)}에 받았어요{part2At ? `, 2부는 ${kstStamp(part2At)}에 받았어요` : ""}. 고칠 것이 있으면 아래에서 고쳐 주세요.
                            </p>
                        )}
                        {actions}
                    </LandingHero>
                    <LandingBody actions={actions} />
                </div>
            </Shell>
        );
    }

    if (view === "done1") {
        return (
            <Shell>
                <div className="pt-7">
                    <h1 className="pica-display text-[26px] leading-tight text-ink">1부를 받았어요. 고맙습니다.</h1>
                    <p className="mt-3 text-[15.5px] leading-relaxed text-ink">피카가 확인한 뒤 공간 페이지에 실어요. 실리면 알려 드릴게요.</p>
                    <p className="mt-2 text-[15.5px] leading-relaxed text-ink">2부(공간 이야기·숫자)도 답해 주시면 처음 가는 사람을 위한 콘텐츠와 지역 통계에 쓸 수 있어요.</p>
                    <div className="mt-7 grid gap-3">
                        <button type="button" className={primary} onClick={() => go("form2")}>2부 이어서 하기</button>
                        <button type="button" className={secondary} onClick={() => go("landing")}>나중에 할게요</button>
                    </div>
                    {linkBox}
                </div>
            </Shell>
        );
    }

    if (view === "done2") {
        return (
            <Shell>
                <div className="pt-7">
                    <h1 className="pica-display text-[26px] leading-tight text-ink">2부까지 받았어요. 고맙습니다.</h1>
                    <p className="mt-3 text-[15.5px] leading-relaxed text-ink">공간 이름이 나오는 문장은 싣기 전에 보여 드릴게요. 바뀐 것이 생기면 같은 링크로 언제든 고쳐 주세요.</p>
                    <div className="mt-7 grid gap-3">
                        <button type="button" className={secondary} onClick={() => go("landing")}>설문 안내로</button>
                        <Link href="/" className={secondary}>피카 둘러보기</Link>
                    </div>
                    {linkBox}
                </div>
            </Shell>
        );
    }

    // form1 · form2
    const part: 1 | 2 = view === "form1" ? 1 : 2;
    const sections = visibleSections(SURVEY, part, type, answers);
    const errOf = (id: string) => errors.find(e => e.id === id)?.msg;
    return (
        <Shell>
            <div className="pt-5">
                <button type="button" onClick={() => go("landing")} className="min-h-11 text-[14px] font-bold text-ink-soft underline underline-offset-4">← 설문 안내</button>
                <p className="mt-2 text-[13px] font-bold tracking-[0.02em] text-accent">{name ? `${name} · ` : ""}공간 안내 설문</p>
                <h1 className="pica-display mt-2 text-[30px] leading-[1.3] text-ink">{part === 1 ? "1부 이용 안내" : "2부 공간 이야기·숫자"}</h1>
                <p className="mt-2 text-[15px] leading-relaxed text-ink-soft">
                    {part === 1 ? "* 표시만 꼭 답해 주세요. 나머지는 아는 것만 답하시면 돼요." : "모두 선택이에요. 아는 것만 답해 주세요."}
                </p>

                {notice && <p className="mt-5 rounded-[14px] bg-accent-soft px-4 py-3 text-[15px] leading-relaxed text-ink" role="status">{notice}</p>}
                <form onSubmit={e => { e.preventDefault(); submit(part); }} noValidate className="mt-7 flex flex-col gap-4">
                    {part === 1 && self && (
                        <fieldset className={`${card} m-0 flex flex-col gap-4 border-0 px-5 py-6`}>
                            <legend className="float-left mb-1 w-full text-[19px] font-bold text-ink">어느 공간인가요</legend>
                            <TextField id="v_name" label="공간 이름 *" value={venue.name} max={60} error={errOf("v_name")} onChange={v => setVenue(s => ({ ...s, name: v }))} />
                            <TextField id="v_address" label="주소 *" value={venue.address} max={120} placeholder="예: 부산 수영구 광남로 102" error={errOf("v_address")} onChange={v => setVenue(s => ({ ...s, address: v }))} />
                            <TextField id="v_insta" label="인스타그램" value={venue.insta} max={40} placeholder="@계정" onChange={v => setVenue(s => ({ ...s, insta: v }))} />
                        </fieldset>
                    )}
                    {sections.map(sec => (
                        <fieldset key={sec.id} className={`${card} m-0 flex flex-col gap-7 border-0 px-5 py-6`}>
                            {/* 설명 글은 제목(legend) 안에 둔다 — 예전 «-mt-4» 문단은 legend 와 겹쳐 보였다(12/18 데스크톱 1024px, 2부 «공간 이야기 — 콘텐츠 재료») */}
                            <legend className="float-left w-full text-[19px] font-bold leading-snug text-ink">
                                {sec.label}
                                {sec.intro && <span className="mt-2 block text-[14.5px] font-normal leading-relaxed text-ink-soft">{sec.intro}</span>}
                            </legend>
                            {sec.items.map(it => (
                                <Question key={it.id} it={it} value={answers[it.id]} error={errOf(it.id)} hasContact={hasContact} onChange={v => setA(it.id, v)} />
                            ))}
                        </fieldset>
                    ))}
                    {part === 1 && !type && <p className="text-[15px] text-ink-soft">공간 유형을 고르면 그 유형 문항이 이어서 나와요.</p>}

                    {(errors.length > 0 || serverErr) && (
                        <div className="rounded-[14px] bg-soft px-4 py-3 text-[15px] text-ink" role="alert">
                            {serverErr && <p>{serverErr}</p>}
                            {errors.length > 0 && !serverErr && <p>답하지 않은 필수 문항 {errors.length}개가 있어요. 표시된 칸을 확인해 주세요.</p>}
                        </div>
                    )}
                    <button type="submit" disabled={sending} className={`${primary} mt-2 w-full`}>
                        {sending ? "보내는 중…" : part === 1 ? "1부 보내기" : "2부 보내기"}
                    </button>
                </form>
            </div>
        </Shell>
    );
}

function Shell({ children }: { children: React.ReactNode }) {
    const preview = useContext(PreviewCtx);
    return (
        <main className="min-h-screen pb-24">
            <div className="mx-auto max-w-[480px] px-6 pt-[76px]">
                {preview && (
                    <div className="mt-4 rounded-[16px] bg-[#fff4d6] px-4 py-3 text-[14px] leading-relaxed text-ink shadow-[inset_0_0_0_1.5px_#e8c66a]" role="note">
                        <b>미리보기 — 보내도 저장되지 않아요.</b> 운영자 확인용 화면이에요.
                        <span className="mt-2 flex flex-wrap gap-1.5">
                            {preview.links.map(l => (
                                <a key={l.href} href={l.href} className={`rounded-full px-3 py-1 text-[13px] font-bold no-underline ${l.on ? "bg-ink text-paper" : "bg-card text-ink shadow-[inset_0_0_0_1px_#cfc5b4]"}`}>{l.label}</a>
                            ))}
                        </span>
                    </div>
                )}
                {children}
            </div>
        </main>
    );
}

/** 미리보기 표시줄: 1부·2부와 유형을 바꿔 보는 주소들 */
type PreviewInfo = { links: { href: string; label: string; on: boolean }[] } | null;
const PreviewCtx = createContext<PreviewInfo>(null);
const PREVIEW_TYPES: { id: TypeId; label: string }[] = [
    { id: "theater", label: "연극 소극장" }, { id: "gallery", label: "전시 갤러리" }, { id: "music", label: "음악 공연장" }, { id: "special", label: "특수·복합" },
];
function previewLinks(part: 1 | 2, type: TypeId | null): PreviewInfo {
    const t = type || "theater";
    return {
        links: [
            ...([1, 2] as const).map(p => ({ href: `/venue-survey/preview?part=${p}&type=${t}`, label: `${p}부`, on: p === part })),
            ...PREVIEW_TYPES.map(x => ({ href: `/venue-survey/preview?part=${part}&type=${x.id}`, label: x.label, on: x.id === t })),
        ],
    };
}

function TextField({ id, label, value, max, placeholder, error, onChange }: { id: string; label: string; value: string; max: number; placeholder?: string; error?: string; onChange: (v: string) => void }) {
    return (
        <div id={`q-${id}`}>
            <label htmlFor={id} className="mb-2 block text-[15px] font-bold text-ink">{label}</label>
            <input id={id} value={value} maxLength={max} placeholder={placeholder} onChange={e => onChange(e.currentTarget.value)} className={`${field} ${error ? bad : ""}`} />
            {error && <p className={errText}>{error}</p>}
        </div>
    );
}

function Question({ it, value, error, hasContact, onChange }: { it: Item; value: unknown; error?: string; hasContact: boolean; onChange: (v: unknown) => void }) {
    const contactSaved = it.id === "c_contact" && hasContact;
    const star = it.required && !contactSaved ? " *" : "";
    const head = <p className="text-[16.5px] font-bold leading-snug text-ink">{it.q}{star}</p>;
    const err = error && <p className={errText}>{error}</p>;
    const box = `rounded-[16px] ${error ? "p-1.5 shadow-[inset_0_0_0_2px_#b3261e]" : ""}`;

    if (it.kind === "photo") {
        return (
            <div id={`q-${it.id}`}>
                {head}
                <p className="mt-1.5 text-[14.5px] leading-relaxed text-ink-soft">사진은 지금 올리지 않아요. 보내 주실 사진이 있으면 인스타그램 @picka.news DM으로 보내 주세요.</p>
            </div>
        );
    }
    if (it.kind === "check") {
        return (
            <div id={`q-${it.id}`} className={box}>
                <label className="flex cursor-pointer gap-3 rounded-[14px] bg-paper p-4">
                    <input type="checkbox" className="mt-0.5 h-6 w-6 flex-none accent-[var(--pk-accent)]" checked={value === true} onChange={e => onChange(e.currentTarget.checked)} />
                    <span className="text-[16px] font-bold leading-snug text-ink">{it.q}{star}</span>
                </label>
                {err}
            </div>
        );
    }
    if (it.kind === "single" || it.kind === "multi") {
        const multi = it.kind === "multi";
        const arr = Array.isArray(value) ? (value as string[]) : [];
        const full = multi && it.max_pick != null && arr.length >= it.max_pick;
        return (
            <div id={`q-${it.id}`}>
                {head}
                {multi && <p className="mt-0.5 text-[13.5px] text-ink-soft">{it.max_pick ? `${it.max_pick}개까지 골라 주세요` : "여러 개 고를 수 있어요"}</p>}
                <div className={`mt-2.5 flex flex-col gap-2 ${box}`} role={multi ? "group" : "radiogroup"} aria-label={it.q}>
                    {(it.options || []).map(o => {
                        const on = multi ? arr.includes(o) : value === o;
                        const disabled = multi && !on && full;
                        return (
                            <label key={o} className={`flex min-h-[52px] cursor-pointer items-center gap-3 rounded-[14px] px-4 py-2.5 text-[15.5px] leading-snug ${on ? "bg-accent-soft font-bold text-accent shadow-[inset_0_0_0_1.5px_var(--pk-accent)]" : "bg-card text-ink shadow-[inset_0_0_0_1.5px_#cfc5b4]"} ${disabled ? "opacity-45" : ""}`}>
                                <input
                                    type={multi ? "checkbox" : "radio"} name={it.id} className="h-5 w-5 flex-none accent-[var(--pk-accent)]"
                                    checked={on} disabled={disabled}
                                    onChange={() => onChange(multi ? (on ? arr.filter(x => x !== o) : [...arr, o]) : o)}
                                />
                                <span className="min-w-0">{o}</span>
                            </label>
                        );
                    })}
                </div>
                {!multi && !it.required && typeof value === "string" && value !== "" && (
                    <button type="button" onClick={() => onChange("")} className="mt-1 min-h-10 text-[13.5px] text-ink-soft underline underline-offset-4">고른 것 지우기</button>
                )}
                {err}
            </div>
        );
    }
    // text · number · url
    const str = value == null ? "" : String(value);
    const long = it.kind === "text" && (it.max_len || 0) > 100;
    const placeholder = contactSaved ? "저장돼 있어요. 바꿀 때만 적어 주세요" : it.example ? `예: ${it.example}` : it.kind === "url" ? "https://" : it.kind === "number" ? "숫자만" : "";
    return (
        <div id={`q-${it.id}`}>
            <label htmlFor={`f-${it.id}`} className="block">{head}</label>
            {long ? (
                <textarea id={`f-${it.id}`} value={str} maxLength={it.max_len} rows={4} placeholder={placeholder} onChange={e => onChange(e.currentTarget.value)} className={`${field} mt-2.5 ${error ? bad : ""}`} />
            ) : (
                <input
                    id={`f-${it.id}`} value={str} placeholder={placeholder} onChange={e => onChange(e.currentTarget.value)}
                    maxLength={it.kind === "text" ? it.max_len : it.kind === "url" ? 500 : 9}
                    type={it.kind === "url" ? "url" : "text"} inputMode={it.kind === "number" ? "numeric" : it.kind === "url" ? "url" : undefined}
                    className={`${field} mt-2.5 ${it.kind === "number" ? "max-w-[12rem]" : ""} ${error ? bad : ""}`}
                />
            )}
            {it.kind === "text" && it.max_len && <p className="mt-1 text-right text-[12.5px] text-ink-soft">{str.length}/{it.max_len}</p>}
            {err}
        </div>
    );
}
