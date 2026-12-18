"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { SITE_URL } from "@/lib/site";
import {
    buildConfirm, checkPart, coveredIds, itemById, kindWord, picaCount, prefillRows, questionSections, rowGroups, shown, typeFromAnswer, typeOption,
    type Answers, type FieldError, type Fixes, type FixStatus, type Item, type Prefill, type Row, type SurveyDef, type TypeId,
} from "@/lib/venueSurveyV2";

// 공간 안내 설문 v2 화면 (판 2026-12-19). 참고 화면: docs/partner/venue_survey_v2_mock.html (콘텐츠 질 세션)
// 2026-12-19 운영자 «실제 페이지로 만들고 내가 볼수 있게만 권한을 주면되잖아 임시적으로» — 지금은 관리자 미리보기
// (/venue-survey/preview)에서만 연다. 보내기는 검사만 하고 저장하지 않는다(onSubmit 이 없으면 저장 없음).
// 모양(색·버튼·카드)은 v1 SurveyApp.tsx 와 같다.

export type SurveyView = "landing" | "form1" | "form2" | "done";

const btn = "inline-flex min-h-[52px] w-full items-center justify-center rounded-full px-6 text-[16px] font-bold no-underline";
const primary = `${btn} bg-accent text-on-accent disabled:opacity-50`;
const secondary = `${btn} bg-card text-ink shadow-[inset_0_0_0_1.5px_#cfc5b4]`;
const field = "w-full rounded-[14px] border-0 bg-paper px-4 py-3.5 text-[16px] text-ink shadow-[inset_0_0_0_1.5px_var(--pk-line)] outline-none placeholder:text-[#a39a8c] focus:bg-card focus:shadow-[inset_0_0_0_2px_var(--pk-accent)]";
const bad = "!shadow-[inset_0_0_0_2px_#b3261e]";
const errText = "mt-1.5 text-[13.5px] font-semibold text-[#b3261e]";
const card = "rounded-[24px] bg-card shadow-[0_1px_4px_rgba(30,26,21,.06)]";
const chip = "min-h-10 rounded-full px-3.5 text-[14px] font-bold";
const chipOff = `${chip} bg-card text-ink shadow-[inset_0_0_0_1.5px_#cfc5b4]`;
const chipOn = `${chip} bg-accent text-on-accent`;
const legendCls = "float-left w-full text-[19px] font-bold leading-snug text-ink";
const legendSub = "mt-2 block text-[14.5px] font-normal leading-relaxed text-ink-soft";

const FIX_TAG: Record<FixStatus, string> = { corrected: "고칠게요", unknown: "모르겠어요", varies: "공연마다 달라요" };

type Props = {
    def: SurveyDef;
    /** 공간별 링크면 공간 이름과 사전조사 값. 공용 링크면 null(«어느 공간인가요» + 전체 질문) */
    name: string | null;
    prefill: Prefill | null;
    /** 처음 고른 유형(공간별 링크의 유형) */
    type: TypeId | null;
    view: SurveyView;
    onView: (v: SurveyView) => void;
    /** 위에 붙일 표시줄(미리보기 안내 등) */
    banner?: React.ReactNode;
};

export function SurveyV2({ def, name, prefill, type: startType, view, onView, banner }: Props) {
    const [answers, setAnswers] = useState<Answers>(() => (startType ? { c_type: typeOption(def, startType) } : {}));
    const [fixes, setFixes] = useState<Fixes>({});
    const [allOk, setAllOk] = useState(false);
    const [errors, setErrors] = useState<FieldError[]>([]);
    const [notice, setNotice] = useState("");
    const [venue, setVenue] = useState({ name: "", address: "", insta: "" });
    const [photos, setPhotos] = useState<string[]>([]);
    const self = !prefill;
    const type = typeFromAnswer(def, answers.c_type);

    const go = (v: SurveyView, keepNotice = false) => {
        setErrors([]);
        if (!keepNotice) setNotice("");
        onView(v);
        window.scrollTo({ top: 0 });
    };
    const setA = (id: string, v: unknown) => {
        setAnswers(a => ({ ...a, [id]: v }));
        setErrors(es => es.filter(e => e.id !== id));
    };
    const setFix = (key: string, status: FixStatus | null) => {
        setFixes(f => {
            const n = { ...f };
            if (status) n[key] = { ...(f[key] || {}), status }; else delete n[key];
            return n;
        });
        setErrors(es => es.filter(e => e.id !== `card-${key}`));
    };
    const errOf = (id: string) => errors.find(e => e.id === id)?.msg;

    if (view === "landing") {
        return (
            <Shell banner={banner}>
                <div className="pt-5">
                    <p className="text-[13px] font-bold tracking-[0.02em] text-accent">피카 · 공간 안내 설문</p>
                    {name && <p className="mt-2.5 text-[17px] font-bold text-ink">{name}</p>}
                    <h1 className="pica-display mt-2 text-[32px] leading-[1.3] text-ink">처음 오는 사람에게<br />우리 공간을 소개해 주세요</h1>
                    <p className="mt-3 text-[15.5px] leading-relaxed text-ink">
                        피카는 부산·경남의 작은 공연과 전시를 지역과 날짜별로 모아 보여 주는 곳이에요. 처음 가는 사람이 «거기 어떻게 들어가지?» 하고 망설이지 않도록 공간마다 이용 안내를 싣고 있어요.
                    </p>
                    <ul className="mt-4 list-disc pl-5 text-[15.5px] leading-[1.7] text-ink">
                        <li>1부 이용 안내 — 5~8분{prefill ? ". 피카가 미리 찾은 답은 틀린 줄만 고쳐 주세요" : ""}</li>
                        <li>2부 공간 이야기·숫자·사진 — 모두 선택, 1부 뒤 바로 이어져요</li>
                        <li>공간 이름이 나오는 글은 싣기 전에 보여 드려요</li>
                    </ul>
                    <div className="mt-7 grid gap-3">
                        <button type="button" className={primary} onClick={() => go("form1")}>시작하기</button>
                    </div>
                </div>
            </Shell>
        );
    }

    if (view === "done") return <Done banner={banner} />;

    const part: 1 | 2 = view === "form1" ? 1 : 2;
    const rows = prefillRows(def, prefill, type, part);
    const covered = coveredIds(rows);
    const sections = questionSections(def, part, type, answers, covered);

    const submit = () => {
        const errs = checkPart(def, part, type, answers, { rows, fixes, allOk, venue: part === 1 && self ? venue : undefined });
        setErrors(errs);
        if (errs.length) {
            document.getElementById(`q-${errs[0].id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
            return;
        }
        // 저장은 아직 없다(관리자 미리보기). 공개할 때 buildPayload·buildConfirm 을 submit_venue_survey_v2 로 보낸다
        void buildConfirm(rows, fixes, part === 1 && allOk);
        if (part === 1) {
            setNotice("1부를 받았어요. 고맙습니다. 이어서 2부(모두 선택)도 답해 주시면 처음 가는 사람을 위한 콘텐츠에 쓸 수 있어요.");
            go("form2", true);
        } else go("done");
    };

    const rowProps = { def, answers, fixes, prefill, errOf, setA, setFix, onFixValue: (key: string, value: string) => setFixes(f => ({ ...f, [key]: { ...f[key], value } })) };

    return (
        <Shell banner={banner}>
            <div className="pt-5">
                <button type="button" onClick={() => go("landing")} className="min-h-11 text-[14px] font-bold text-ink-soft underline underline-offset-4">← 설문 안내</button>
                <p className="mt-2 text-[13px] font-bold tracking-[0.02em] text-accent">{name ? `${name} · ` : ""}공간 안내 설문</p>
                <h1 className="pica-display mt-2 text-[30px] leading-[1.3] text-ink">{part === 1 ? "1부 이용 안내" : "2부 공간 이야기·숫자·사진"}</h1>
                <p className="mt-2 text-[15px] leading-relaxed text-ink-soft">
                    {part === 1 ? "* 표시만 꼭 답해 주세요. 나머지는 아는 것만 답하시면 돼요." : "모두 선택이에요. 아는 것만 답해 주세요."}
                </p>
                {notice && <p className="mt-5 rounded-[14px] bg-accent-soft px-4 py-3 text-[15px] leading-relaxed text-ink" role="status">{notice}</p>}

                <form onSubmit={e => { e.preventDefault(); submit(); }} noValidate className="mt-7 flex flex-col gap-4">
                    {part === 1 && rows.length > 0 && (
                        <fieldset className={`${card} m-0 flex flex-col gap-[18px] border-0 px-5 py-6`}>
                            <legend className={legendCls}>
                                {def.confirm_ui.title}
                                <span className={legendSub}>{def.confirm_ui.intro}</span>
                            </legend>
                            {rowGroups(def, rows).map(g => <RowGroup key={g.label} label={g.label} rows={g.rows} {...rowProps} />)}
                            {rows.some(r => r.perShow) && <p className="text-[12.5px] leading-relaxed text-ink-soft">{def.confirm_ui.per_show_note}</p>}
                            <div id="q-card-summary">
                                <button
                                    type="button" aria-pressed={allOk}
                                    onClick={() => { setAllOk(v => !v); setErrors(es => es.filter(e => e.id !== "card-summary")); }}
                                    className={`${allOk ? primary : secondary} ${errOf("card-summary") ? bad : ""}`}
                                >
                                    {allOk ? "✓ " : ""}{def.confirm_ui.confirm_all}
                                </button>
                                {errOf("card-summary") && <p className={errText}>{errOf("card-summary")}</p>}
                            </div>
                        </fieldset>
                    )}

                    {part === 1 && self && (
                        <fieldset className={`${card} m-0 flex flex-col gap-4 border-0 px-5 py-6`}>
                            <legend className={`${legendCls} mb-1`}>어느 공간인가요</legend>
                            <TextField id="v_name" label="공간 이름 *" value={venue.name} max={60} error={errOf("v_name")} onChange={v => { setVenue(s => ({ ...s, name: v })); setErrors(es => es.filter(e => e.id !== "v_name")); }} />
                            <TextField id="v_address" label="주소 *" value={venue.address} max={120} placeholder="예: 부산 수영구 광남로 102" error={errOf("v_address")} onChange={v => { setVenue(s => ({ ...s, address: v })); setErrors(es => es.filter(e => e.id !== "v_address")); }} />
                            <TextField id="v_insta" label="인스타그램" value={venue.insta} max={40} placeholder="@계정" onChange={v => setVenue(s => ({ ...s, insta: v }))} />
                        </fieldset>
                    )}

                    {sections.map(sec => {
                        // 2부 칸(운영 주체·문 연 해)의 줄은 그 섹션 안에
                        // (sec.items 는 줄이 맡은 문항을 이미 뺐으므로 원래 섹션 문항으로 찾는다)
                        const own = new Set((def.sections.find(s => s.id === sec.id)?.items || []).map(i => i.id));
                        const inline = part === 2 ? rows.filter(r => r.items.some(id => own.has(id))) : [];
                        if (!sec.items.length && !inline.length) return null;
                        let title = sec.label, intro = sec.intro || "";
                        if (part === 1 && sec.id === "common" && prefill) { title = "피카가 못 찾은 것"; intro = "* 표시만 꼭 답해 주세요. 나머지는 아는 것만 답하시면 돼요."; }
                        return (
                            <fieldset key={sec.id} className={`${card} m-0 flex flex-col gap-7 border-0 px-5 py-6`}>
                                <legend className={legendCls}>
                                    {title}
                                    {intro && <span className={legendSub}>{intro}</span>}
                                </legend>
                                {inline.length > 0 && <RowGroup label="" rows={inline} {...rowProps} />}
                                {sec.items.map(it => (
                                    <Question key={it.id} it={it} value={answers[it.id]} error={errOf(it.id)} onChange={v => setA(it.id, v)}
                                        pica={picaCount(prefill, it)} photoSlots={def.types.find(t => t.id === type)?.photo_slots || []} photos={photos} setPhotos={setPhotos} />
                                ))}
                            </fieldset>
                        );
                    })}
                    {part === 1 && !type && <p className="text-[15px] text-ink-soft">공간 유형을 고르면 그 유형 문항이 이어서 나와요.</p>}

                    {errors.length > 0 && (
                        <div className="rounded-[14px] bg-soft px-4 py-3 text-[15px] text-ink" role="alert">
                            답하지 않은 필수 문항 {errors.length}개가 있어요. 표시된 칸을 확인해 주세요.
                        </div>
                    )}
                    <button type="submit" className={`${primary} mt-2`}>{part === 1 ? "1부 보내고 2부로" : "2부 보내기"}</button>
                    {part === 2 && <button type="button" className={secondary} onClick={() => go("done")}>2부는 건너뛰고 끝내기</button>}
                </form>
            </div>
        </Shell>
    );
}

type RowProps = {
    def: SurveyDef; answers: Answers; fixes: Fixes; prefill: Prefill | null;
    errOf: (id: string) => string | undefined; setA: (id: string, v: unknown) => void;
    setFix: (key: string, s: FixStatus | null) => void; onFixValue: (key: string, v: string) => void;
};

/** 개요 묶음 하나: 줄들 + 출처 한 줄 */
function RowGroup({ label, rows, ...p }: { label: string; rows: Row[] } & RowProps) {
    const srcs = [...new Set(rows.map(r => kindWord(r.field.kind)))].join(", ");
    return (
        <div className="border-t-[1.5px] border-[#e0ddd2] pt-2.5">
            {label && <p className="mb-0.5 text-[13px] font-bold text-accent">{label}</p>}
            {rows.map(r => <SummaryRow key={r.key} row={r} {...p} />)}
            <p className="mt-1.5 text-[12px] text-ink-soft">출처: {srcs}</p>
        </div>
    );
}

function SummaryRow({ row, def, answers, fixes, prefill, errOf, setA, setFix, onFixValue }: { row: Row } & RowProps) {
    const fx = fixes[row.key];
    const err = errOf(`card-${row.key}`);
    const fixBtn = (s: FixStatus, text: string) => (
        <button type="button" onClick={() => setFix(row.key, s)} aria-pressed={fx?.status === s} className={fx?.status === s ? chipOn : chipOff}>{text}</button>
    );
    const items = row.items.map(id => itemById(def, id)).filter((it): it is Item => !!it && shown(it, answers));
    return (
        <div id={`q-card-${row.key}`} className="grid grid-cols-[76px_minmax(0,1fr)_auto] items-start gap-x-2.5 gap-y-1 border-b border-dashed border-[#e0ddd2] py-[9px]">
            <p className="pt-0.5 text-[13.5px] text-ink-soft">{row.label}</p>
            <p className="break-words text-[15.5px] font-semibold leading-snug text-ink">
                {row.field.value}{row.perShow ? " *" : ""}
                {fx && <span className="ml-1 inline-block rounded-[6px] bg-accent px-1.5 py-px text-[12px] font-bold text-on-accent">{FIX_TAG[fx.status]}</span>}
            </p>
            <button type="button" onClick={() => setFix(row.key, fx ? null : "corrected")} className="whitespace-nowrap py-0.5 text-[13.5px] font-bold text-accent underline underline-offset-[3px]">
                {fx ? "접기" : "고치기"}
            </button>
            {fx && (
                <div className="col-span-3 mt-1.5 rounded-[14px] bg-paper p-3">
                    <div className="flex flex-wrap gap-1.5">
                        {fixBtn("corrected", "바르게 적기")}
                        {fixBtn("unknown", "이 줄은 모르겠어요")}
                        {row.perShow && fixBtn("varies", "공연마다 달라요")}
                        <button type="button" onClick={() => setFix(row.key, null)} className={chipOff}>취소</button>
                    </div>
                    {fx.status === "corrected" && (
                        <div className="mt-3.5 flex flex-col gap-5">
                            {items.length > 0 ? items.map(it => (
                                <Question key={it.id} it={it} value={answers[it.id]} error={errOf(it.id)} onChange={v => setA(it.id, v)} pica={picaCount(prefill, it)} photoSlots={[]} photos={[]} setPhotos={() => {}} />
                            )) : (
                                <div>
                                    <input
                                        value={fx.value || ""} maxLength={300} placeholder="바른 값을 적어 주세요" aria-label={`${row.label} 바른 값`}
                                        onChange={e => onFixValue(row.key, e.currentTarget.value)} className={`${field} ${err ? bad : ""}`}
                                    />
                                </div>
                            )}
                        </div>
                    )}
                </div>
            )}
            {err && <p className={`${errText} col-span-3`}>{err}</p>}
        </div>
    );
}

function Done({ banner }: { banner?: React.ReactNode }) {
    const [shared, setShared] = useState("");
    const link = `${SITE_URL}/venue-survey`;
    const share = async () => {
        try {
            if (navigator.share) { await navigator.share({ title: "피카 공간 안내 설문", url: link }); return; }
        } catch { /* 공유 창을 닫았으면 복사로 넘어가지 않는다 */ return; }
        try { await navigator.clipboard.writeText(link); setShared("복사했어요"); } catch { setShared("주소를 길게 눌러 복사해 주세요"); }
    };
    return (
        <Shell banner={banner}>
            <div className="pt-7">
                <h1 className="pica-display text-[28px] leading-tight text-ink">답해 주셔서 고맙습니다</h1>
                <p className="mt-3 text-[15.5px] leading-relaxed text-ink">피카가 확인한 뒤 공간 페이지에 실어요. 공간 이름이 나오는 글은 싣기 전에 보여 드릴게요. 바뀐 것이 생기면 같은 링크로 언제든 고쳐 주세요.</p>
                <div className={`${card} mt-6 p-5 text-[14.5px] leading-relaxed text-ink`}>
                    <p className="font-bold">설문 링크 공유하기</p>
                    <p className="mt-2 break-all rounded-[12px] bg-paper px-3 py-2.5 font-mono text-[13px] select-all">{link}</p>
                    <button type="button" onClick={share} className={`${secondary} mt-3 !min-h-11`}>{shared || "설문 링크 공유하기"}</button>
                    <p className="mt-1.5 text-ink-soft">함께 일하는 분이나 이웃 공간에도 보내 주세요.</p>
                </div>
                <div className={`${card} mt-4 p-5 text-[14.5px] leading-relaxed text-ink`}>
                    <p className="font-bold">피카 파트너십도 맺어 주세요</p>
                    <p className="mt-1.5 text-ink-soft">공연·전시 소식을 피카가 바로 받아 소개하고, 인스타그램 카드로도 알려 드려요.</p>
                    <Link href="/partners#join" className={`${primary} mt-3`}>피카 파트너십 맺기</Link>
                </div>
                <div className="mt-4 grid"><Link href="/" className={secondary}>피카 둘러보기</Link></div>
            </div>
        </Shell>
    );
}

function Shell({ banner, children }: { banner?: React.ReactNode; children: React.ReactNode }) {
    return (
        <main className="min-h-screen pb-24">
            <div className="mx-auto max-w-[480px] px-6 pt-[76px]">
                {banner}
                {children}
            </div>
        </main>
    );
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

type QProps = {
    it: Item; value: unknown; error?: string; onChange: (v: unknown) => void; pica: number | null;
    photoSlots: string[]; photos: string[]; setPhotos: (f: (p: string[]) => string[]) => void;
};

function Question({ it, value, error, onChange, pica, photoSlots, photos, setPhotos }: QProps) {
    const star = it.required ? " *" : "";
    const head = <p className="text-[16.5px] font-bold leading-snug text-ink">{it.q}{star}</p>;
    const err = error && <p className={errText}>{error}</p>;
    const box = `rounded-[16px] ${error ? "p-1.5 shadow-[inset_0_0_0_2px_#b3261e]" : ""}`;

    if (it.kind === "photo") return <PhotoGrid it={it} slots={photoSlots} photos={photos} setPhotos={setPhotos} />;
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
    const placeholder = it.example ? `예: ${it.example}` : it.kind === "url" ? "https://" : it.kind === "number" ? (it.approx ? "대략 숫자만" : "숫자만") : "";
    return (
        <div id={`q-${it.id}`}>
            <label htmlFor={`f-${it.id}`} className="block">{head}</label>
            {pica != null && <p className="mt-0.5 text-[13.5px] text-ink-soft">피카에 실린 지난 1년 기록: {pica.toLocaleString("ko-KR")}{it.unit || ""} — 다르면 아는 만큼 고쳐 주세요</p>}
            {long ? (
                <textarea id={`f-${it.id}`} value={str} maxLength={it.max_len} rows={4} placeholder={placeholder} onChange={e => onChange(e.currentTarget.value)} className={`${field} mt-2.5 ${error ? bad : ""}`} />
            ) : (
                <div className="mt-2.5 flex items-center gap-2">
                    <input
                        id={`f-${it.id}`} value={str} placeholder={placeholder}
                        onChange={e => onChange(it.kind === "number" ? e.currentTarget.value.replace(/[^0-9]/g, "") : e.currentTarget.value)}
                        maxLength={it.kind === "text" ? it.max_len : it.kind === "url" ? 500 : 9}
                        type={it.kind === "url" ? "url" : "text"} inputMode={it.kind === "number" ? "numeric" : it.kind === "url" ? "url" : undefined}
                        className={`${field} ${it.kind === "number" ? "max-w-[12rem]" : ""} ${error ? bad : ""}`}
                    />
                    {it.unit && <span className="text-[15px] text-ink-soft">{it.unit}</span>}
                </div>
            )}
            {it.kind === "text" && it.max_len && <p className="mt-1 text-right text-[12.5px] text-ink-soft">{str.length}/{it.max_len}</p>}
            {err}
        </div>
    );
}

/** 사진 칸: 3열 격자, max_count 장(10). 앞 세 칸은 유형별 이름(photo_slots). 미리보기라 올리지 않고 이 화면에만 보인다 */
function PhotoGrid({ it, slots, photos, setPhotos }: { it: Item; slots: string[]; photos: string[]; setPhotos: (f: (p: string[]) => string[]) => void }) {
    const n = it.max_count || 10;
    const urls = useRef<string[]>([]);
    useEffect(() => () => { urls.current.forEach(u => URL.revokeObjectURL(u)); }, []);
    const add = (files: FileList | null) => {
        if (!files) return;
        const fresh = [...files].filter(f => f.type.startsWith("image/")).map(f => URL.createObjectURL(f));
        urls.current.push(...fresh);
        setPhotos(p => [...p, ...fresh].slice(0, n));
    };
    const cells: React.ReactNode[] = [];
    for (let i = 0; i < n; i++) {
        const ph = photos[i], label = slots[i] || "";
        const base = "relative flex aspect-square flex-col items-center justify-center gap-1 overflow-hidden rounded-[14px] bg-paper p-1 text-center text-[12.5px] text-ink-soft shadow-[inset_0_0_0_1.5px_#cfc5b4]";
        if (ph) {
            cells.push(
                <div key={i} className={base}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={ph} alt={label || `사진 ${i + 1}`} className="absolute inset-0 h-full w-full object-cover" />
                    <button type="button" aria-label={`사진 ${i + 1} 빼기`} onClick={() => setPhotos(p => p.filter((_, j) => j !== i))} className="absolute right-1 top-1 z-[2] h-6 w-6 rounded-full bg-[rgba(26,26,26,.75)] text-[14px] text-white">×</button>
                    {label && <span className="absolute inset-x-0 bottom-0 z-[1] bg-[rgba(26,26,26,.6)] p-0.5 text-[11.5px] text-white">{label}</span>}
                </div>,
            );
        } else if (i === photos.length) {
            cells.push(
                <label key={i} className={`${base} cursor-pointer`}>
                    <b className="text-[22px] font-normal leading-none text-accent">＋</b>{label || "사진 더"}
                    <input type="file" accept="image/*" multiple hidden onChange={e => { add(e.currentTarget.files); e.currentTarget.value = ""; }} />
                </label>,
            );
        } else if (i < 3) {
            cells.push(<div key={i} className={`${base} opacity-55`}><b className="text-[22px] font-normal leading-none text-accent">＋</b>{label}</div>);
        }
    }
    return (
        <div id={`q-${it.id}`}>
            <p className="text-[16.5px] font-bold leading-snug text-ink">{it.q}</p>
            <p className="mt-0.5 text-[13.5px] text-ink-soft">{photos.length}/{n}장{slots.length ? ` · 앞 세 칸은 ${slots.join("·")} 사진이면 좋아요` : ""}</p>
            <div className="mt-2.5 grid grid-cols-3 gap-2">{cells}</div>
        </div>
    );
}
