"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { SURVEY_V2 } from "@/lib/venueSurveyDefV2";
import { TYPE_IDS, type Prefill, type TypeId } from "@/lib/venueSurveyV2";
import { SurveyV2, type SurveyView } from "./SurveyV2";

// 공간 안내 설문 v2 운영자 미리보기 — 관리자 로그인일 때만 연다(관리자 화면 AdminShell 과 같은 확인: profiles.role='admin').
// 표본 공간의 사전조사 값은 venue_survey_invites.prefill 에서 읽는다(표 정책이 관리자만 읽게 막는다 — 값이 공개 번들에 들어가지 않는다).
// 표본: 2026-12-19 콘텐츠 질 세션이 고른 유형별 한 곳(docs/partner/venue_prefill/merged_2026-12-18.json 에서 칸이 가장 많은 곳)

const SAMPLES: Record<TypeId, string> = {
    theater: "KNN시어터(극단지우)",
    rental_hall: "이안아트홀",
    live_club: "오방가르드",
    music_bar: "카페 벨베데레",
    salon_classical: "공간결",
    gallery: "고은사진미술관",
    special: "무사이(독립영화관·독립책방)",
};
const SHORT: Record<TypeId, string> = {
    theater: "연극·소극장", rental_hall: "대관 소공연장", live_club: "라이브클럽", music_bar: "재즈바·음악 바",
    salon_classical: "살롱·실내악", gallery: "갤러리", special: "복합 문화공간",
};
const VIEWS: { v: SurveyView; label: string }[] = [{ v: "landing", label: "첫 화면" }, { v: "form1", label: "1부" }, { v: "form2", label: "2부" }, { v: "done", label: "끝" }];

type Gate = "checking" | "login" | "denied" | "admin";

export function PreviewV2({ part, type: startType, link: startLink }: { part: 1 | 2; type: string; link: "venue" | "public" }) {
    const [gate, setGate] = useState<Gate>("checking");
    const [samples, setSamples] = useState<Record<string, Prefill | null> | null>(null);
    const [loadErr, setLoadErr] = useState("");
    const [type, setType] = useState<TypeId>(TYPE_IDS.includes(startType as TypeId) ? (startType as TypeId) : "theater");
    const [link, setLink] = useState<"venue" | "public">(startLink);
    const [view, setView] = useState<SurveyView>(part === 2 ? "form2" : "form1");
    const [reset, setReset] = useState(0);

    useEffect(() => {
        let alive = true;
        (async () => {
            const { data: { session } } = await supabase.auth.getSession();
            if (!alive) return;
            if (!session?.user) { setGate("login"); return; }
            const { data: profile } = await supabase.from("profiles").select("role").eq("id", session.user.id).maybeSingle();
            if (!alive) return;
            if (profile?.role !== "admin") { setGate("denied"); return; }
            setGate("admin");
            const { data, error } = await supabase.from("venue_survey_invites").select("target_name,prefill").in("target_name", Object.values(SAMPLES));
            if (!alive) return;
            if (error) { setLoadErr(error.message); setSamples({}); return; }
            const by: Record<string, Prefill | null> = {};
            for (const r of (data || []) as { target_name: string; prefill: Prefill | null }[]) by[r.target_name] = r.prefill;
            setSamples(by);
        })();
        return () => { alive = false; };
    }, []);

    // 지금 고른 것을 주소에 남긴다(그대로 복사해 보낼 수 있게)
    useEffect(() => {
        const p = view === "form2" ? 2 : 1;
        window.history.replaceState(null, "", `/venue-survey/preview?type=${type}&part=${p}${link === "public" ? "&link=public" : ""}`);
    }, [type, link, view]);

    if (gate !== "admin") {
        const next = typeof window === "undefined" ? "/venue-survey/preview" : window.location.pathname + window.location.search;
        return (
            <main className="min-h-screen pb-24">
                <div className="mx-auto max-w-[480px] px-6 pt-[96px]">
                    {gate === "checking" ? (
                        <p className="text-[15px] font-semibold text-ink-soft" role="status">관리자 확인 중…</p>
                    ) : (
                        <>
                            <h1 className="pica-display text-[26px] leading-tight text-ink">관리자만 볼 수 있어요</h1>
                            <p className="mt-3 text-[15.5px] leading-relaxed text-ink">
                                공간 안내 설문 새 화면을 운영자가 확인하는 미리보기예요. {gate === "login" ? "관리자 계정으로 로그인해 주세요." : "이 계정은 관리자가 아니에요."}
                            </p>
                            {gate === "login" && (
                                <Link href={`/login?next=${encodeURIComponent(next)}`} className="mt-5 inline-flex min-h-[52px] w-full items-center justify-center rounded-full bg-accent px-6 text-[16px] font-bold text-on-accent no-underline">로그인</Link>
                            )}
                        </>
                    )}
                </div>
            </main>
        );
    }

    const name = SAMPLES[type];
    const prefill = link === "venue" ? samples?.[name] ?? null : null;
    const pick = (t: TypeId) => { setType(t); setReset(n => n + 1); if (view === "done" || view === "landing") setView("form1"); };
    const chip = (on: boolean) => `rounded-full px-3 py-1 text-[13px] font-bold ${on ? "bg-ink text-paper" : "bg-card text-ink shadow-[inset_0_0_0_1px_#cfc5b4]"}`;

    const banner = (
        <div className="mt-4 rounded-[16px] bg-[#fff4d6] px-4 py-3 text-[14px] leading-relaxed text-ink shadow-[inset_0_0_0_1.5px_#e8c66a]" role="note">
            <b>미리보기 — 보내도 저장되지 않아요.</b> 관리자만 보는 새 설문 화면(판 {SURVEY_V2.version})이에요.
            <span className="mt-2 flex flex-wrap gap-1.5">
                {TYPE_IDS.map(t => <button key={t} type="button" onClick={() => pick(t)} className={chip(t === type)}>{SHORT[t]}</button>)}
            </span>
            <span className="mt-1.5 flex flex-wrap gap-1.5">
                <button type="button" onClick={() => { setLink("venue"); setReset(n => n + 1); }} className={chip(link === "venue")}>공간별 링크: {name}</button>
                <button type="button" onClick={() => { setLink("public"); setReset(n => n + 1); }} className={chip(link === "public")}>공용 링크(미리 찾은 답 없음)</button>
            </span>
            <span className="mt-1.5 flex flex-wrap gap-1.5">
                {VIEWS.map(x => <button key={x.v} type="button" onClick={() => { setView(x.v); window.scrollTo({ top: 0 }); }} className={chip(x.v === view)}>{x.label}</button>)}
            </span>
            {link === "venue" && samples && !prefill && <span className="mt-1.5 block text-[13px] text-[#8a5a00]">이 공간의 사전조사 값을 찾지 못했어요{loadErr ? `(${loadErr})` : ""}. 개요 없이 보여요.</span>}
        </div>
    );

    if (link === "venue" && samples === null) {
        return <main className="min-h-screen"><div className="mx-auto max-w-[480px] px-6 pt-[96px] text-[15px] text-ink-soft">표본 공간 값을 읽는 중…</div></main>;
    }

    return (
        <SurveyV2
            key={`${type}-${link}-${reset}`}
            def={SURVEY_V2} name={link === "venue" ? name : null} prefill={prefill} type={link === "venue" ? type : null}
            view={view} onView={setView} banner={banner}
        />
    );
}
