"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { SITE_URL } from "@/lib/site";
import { MY_AGREEMENT_COLUMNS, myAgreementFor, partnerStateOf, pickForSurvey, surveyFillFrom, surveyHandoff, type MyAgreement, type PartnerState } from "@/lib/spaceHandoff";
import { rejectOf } from "@/lib/surveyRejects";
import { SURVEY_V2 } from "@/lib/venueSurveyDefV2";
import { TYPE_IDS, fixesFromConfirm, serverErrorV2, typeOption, type Answers, type Confirm, type Prefill, type TypeId } from "@/lib/venueSurveyV2";
import { LandingBody, LandingHero, type LandingStats } from "./Landing";
import { SurveyV2, type Initial, type SaveBody, type SurveyView } from "./SurveyV2";

// 공간 안내 설문 v2 공개 화면 (2026-12-19 공개 전환 — 운영자 «보내기 시작해», DM 문안 «찾을 수 있었던 정보는 미리 채워 두었으니 맞는지 보시고 빈칸만»).
//  - /venue-survey/<토큰>: get_venue_survey_v2 로 이름·유형·사전조사 값·저장한 답을 읽어 이어서 답한다. ?part=1|2 로 그 부를 바로 연다
//  - /venue-survey(토큰 없음): 소개 화면(Landing) → 1부를 보내면 그 공간 링크(6자)가 새로 생기고 주소가 그 링크로 바뀐다
//  - 저장 submit_venue_survey_v2, 사진은 비공개 저장소 venue-survey-photos/<토큰>/ 에 줄여서 올린다(1부를 낸 뒤에만)

const BUCKET = "venue-survey-photos";
type Loaded = {
    name: string; type: string | null; source: string; prefill: Prefill | null; answers: Answers; confirm: Confirm;
    photos: number; respondent: string | null; has_contact: boolean; consent: boolean; photo_consent: boolean;
    part1_at: string | null; part2_at: string | null;
    /** 2026-12-24 추가(20261224210000) — 배포 순서와 상관없이 열리게 없어도 된다 */
    handle?: string | null; address?: string | null; partner?: PartnerState;
};
type State = { kind: "loading" } | { kind: "bad" } | { kind: "ready"; name: string | null; prefill: Prefill | null; type: TypeId | null; initial?: Initial; space?: { insta: string | null; address: string | null }; partner?: PartnerState };

export function SurveyLiveV2({ token: initialToken, part, stats }: { token?: string; part?: 1 | 2; stats: LandingStats }) {
    const [token, setToken] = useState<string | null>(initialToken && initialToken !== "invalid" ? initialToken : null);
    const [state, setState] = useState<State>(() => initialToken === "invalid" ? { kind: "bad" } : initialToken ? { kind: "loading" } : { kind: "ready", name: null, prefill: null, type: null });
    const [view, setView] = useState<SurveyView>(!initialToken && part === 1 ? "form1" : "landing");

    // 로그인한 사람이면 자기가 보낸 파트너십 신청을 읽어 빈칸을 채운다. 로그인하지 않았으면 아무 일도 하지 않는다
    const [mine, setMine] = useState<{ rows: MyAgreement[]; cameFrom: string | null }>({ rows: [], cameFrom: null });
    useEffect(() => {
        let alive = true;
        supabase.auth.getSession().then(async ({ data: { session } }) => {
            if (!session?.user) return;
            // 관리자는 모든 신청이 읽히므로 본인 것만 고른다
            const { data } = await supabase.from("partner_agreements").select(MY_AGREEMENT_COLUMNS)
                .eq("user_id", session.user.id).order("created_at", { ascending: false }).limit(20);
            if (alive && data?.length) setMine({ rows: data as MyAgreement[], cameFrom: surveyHandoff.read() });
        }).catch(() => { /* 못 읽으면 채우지 않는다 */ });
        return () => { alive = false; };
    }, []);
    const [newPartner, setNewPartner] = useState<PartnerState>(null);   // 공용 링크로 답한 공간의 파트너십 상태(1부를 보낸 뒤 읽는다)
    const readyName = state.kind === "ready" ? state.name : null, handle = state.kind === "ready" ? state.space?.insta || null : null;
    const fill = useMemo(() => {
        const m = pickForSurvey(mine.rows, readyName ? { name: readyName, insta: handle } : null, mine.cameFrom);
        return m ? surveyFillFrom(m) : null;
    }, [mine, readyName, handle]);

    useEffect(() => {
        if (!initialToken || initialToken === "invalid") return;
        let alive = true;
        supabase.rpc("get_venue_survey_v2", { p_token: initialToken }).then(({ data, error }) => {
            if (!alive) return;
            if (error || !data) { setState({ kind: "bad" }); return; }
            const d = data as Loaded;
            const type = TYPE_IDS.includes(d.type as TypeId) ? (d.type as TypeId) : null;
            const a: Answers = { ...(d.answers || {}) };
            if (!a.c_type && type) a.c_type = typeOption(SURVEY_V2, type);
            if (d.respondent) a.c_respondent = d.respondent;
            if (d.part1_at) a.c_consent = d.consent;
            if (d.part2_at) a.c_photo_consent = d.photo_consent;
            const { fixes, allOk } = fixesFromConfirm(d.confirm);
            setState({
                kind: "ready", name: d.name, prefill: d.prefill && typeof d.prefill === "object" ? d.prefill : null, type,
                space: { insta: d.handle || null, address: d.address || null }, partner: d.partner ?? null,
                initial: { answers: a, fixes, allOk: allOk && !!d.part1_at, hasContact: d.has_contact, photosSaved: d.photos || 0, part1At: d.part1_at, part2At: d.part2_at },
            });
            if (part === 2 && d.part1_at) setView("form2");
            else if (part) setView("form1");
        });
        return () => { alive = false; };
    }, [initialToken, part]);

    if (state.kind === "loading") return <main className="min-h-screen"><p className="mx-auto max-w-[480px] px-6 pt-24 text-[15px] text-ink-soft">설문을 여는 중…</p></main>;
    if (state.kind === "bad") {
        return (
            <main className="min-h-screen pb-24">
                <div className="mx-auto max-w-[480px] px-6 pt-[96px]">
                    <h1 className="pica-display text-[26px] leading-tight text-ink">링크를 열 수 없어요</h1>
                    <p className="mt-3 text-[15.5px] leading-relaxed text-ink">링크가 맞지 않거나 끊겼어요. 인스타그램 @picka.news로 DM 주시면 새 링크를 보내 드려요.</p>
                    <Link href="/venue-survey" className="mt-5 inline-flex min-h-[52px] w-full items-center justify-center rounded-full bg-card px-6 text-[16px] font-bold text-ink no-underline shadow-[inset_0_0_0_1.5px_#cfc5b4]">설문 안내 보기</Link>
                </div>
            </main>
        );
    }

    const save = async (p: 1 | 2, body: SaveBody) => {
        const { data, error } = await supabase.rpc("submit_venue_survey_v2", {
            p_token: token, p_part: p, p_answers: body.answers, p_confirm: body.confirm, p_venue: body.venue, p_photos: body.photos,
        });
        if (error) {
            // 거절을 운영 현황 경고로 남긴다(까닭·문항 id 만). 이 기록이 실패해도 응답자 화면은 그대로다
            const r = rejectOf(error);
            if (r) supabase.rpc("log_venue_survey_reject", { p_part: p, p_code: r.code, p_item: r.item }).then(() => {}, () => {});
            return serverErrorV2(error.message);
        }
        if (p === 1) surveyHandoff.clear();
        const newTok = (data as { token?: string } | null)?.token;
        if (!token && newTok) {
            setToken(newTok);
            window.history.replaceState(null, "", `/venue-survey/${newTok}`);
            // 이미 협약한 공간에 끝 화면에서 다시 부탁하지 않으려고 읽는다. 못 읽어도 설문은 그대로 이어진다
            supabase.rpc("get_venue_survey_v2", { p_token: newTok }).then(({ data: d }) => setNewPartner((d as Loaded | null)?.partner ?? null), () => {});
        }
        return null;
    };
    const uploadPhoto = async (file: File) => {
        if (!token) throw new Error("no_token");
        const blob = await shrink(file);
        const path = `${token}/${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}.jpg`;
        const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: "image/jpeg", upsert: false });
        if (error) throw error;
        return path;
    };

    return (
        <SurveyV2
            def={SURVEY_V2} name={state.name} prefill={state.prefill} type={state.type}
            view={view} onView={setView} initial={state.initial} save={save} uploadPhoto={uploadPhoto}
            space={state.space} fill={fill}
            partnerOf={s => {
                const own = myAgreementFor(mine.rows, s);
                return state.partner || newPartner || (own ? partnerStateOf(own) : null);
            }}
            link={token ? `${SITE_URL}/venue-survey/${token}` : undefined}
            renderLanding={state.name ? undefined : start => (
                <>
                    <LandingHero stats={stats}>
                        <div className="mt-7 grid gap-3">
                            <button type="button" onClick={start} className="inline-flex min-h-[52px] items-center justify-center rounded-full bg-accent px-6 text-[16px] font-bold text-on-accent">1부 시작하기</button>
                        </div>
                    </LandingHero>
                    <LandingBody />
                </>
            )}
        />
    );
}

/** 긴 변 1600px JPEG 로 줄인다(휴대폰 사진 5~10MB → 수백 KB). 브라우저가 못 읽는 형식은 JPEG 일 때만 그대로 올린다 */
async function shrink(file: File): Promise<Blob> {
    try {
        const bmp = await createImageBitmap(file);
        const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
        const c = document.createElement("canvas");
        c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
        c.getContext("2d")?.drawImage(bmp, 0, 0, c.width, c.height);
        bmp.close();
        const out = await new Promise<Blob | null>(res => c.toBlob(res, "image/jpeg", 0.85));
        return out || file;
    } catch {
        if (file.type === "image/jpeg") return file;
        throw new Error("unreadable_image");
    }
}
