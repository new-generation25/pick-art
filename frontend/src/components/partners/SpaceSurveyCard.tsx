"use client";

import Link from "next/link";
import { surveyHandoff } from "@/lib/spaceHandoff";

// 파트너십 신청 → 공간 안내 설문 안내 (운영자 2026-12-24 «파트너십 맺을때 공간이면 공간응답 받기 설문 추가 연결»).
// 상태는 DB 함수 my_space_survey_states: answered(이미 답함) · sent(DM 으로 그 공간 링크를 보냄) · none. 링크 자체는 돌려주지 않는다.
export type SurveyState = "answered" | "sent" | "none" | undefined;

const box = "mt-4 rounded-[20px] bg-paper p-5 text-[15px] leading-relaxed text-ink";
const btn = "mt-4 inline-flex min-h-[52px] w-full items-center justify-center rounded-full px-6 text-center text-[16px] font-bold no-underline";

/** 신청을 보낸 바로 뒤 */
export function SpaceSurveyCard({ id, state, runsSpace, person }: { id: string; state: SurveyState; runsSpace: boolean; person: boolean }) {
    const go = () => surveyHandoff.put(id);
    if (state === "answered") {
        return (
            <div className={box}>
                <p className="text-[17px] font-bold">공간 안내 설문은 이미 받았어요</p>
                <p className="mt-1.5 text-ink-soft">또 답하지 않으셔도 돼요. 고칠 것이 있으면 설문에 답할 때 쓴 링크로 들어가 고쳐 주세요.</p>
            </div>
        );
    }
    if (state === "sent") {
        return (
            <div className={box}>
                <p className="text-[17px] font-bold">공간 안내 설문도 답해 주세요</p>
                <p className="mt-1.5 text-ink-soft">인스타그램 @picka.news DM으로 설문 링크를 보내 드렸어요. 그 링크에는 피카가 미리 찾은 내용이 들어 있어 틀린 곳만 고치면 돼요.</p>
                <Link href="/venue-survey" onClick={go} className={`${btn} bg-card text-ink shadow-[inset_0_0_0_1.5px_#cfc5b4]`}>링크를 못 찾겠어요, 여기서 답하기</Link>
            </div>
        );
    }
    if (!runsSpace) {
        return person ? null : (
            <p className="mt-4 text-[15px] leading-relaxed text-ink">
                직접 운영하는 공간이 있으면 <Link href="/venue-survey" onClick={go} className="font-bold underline underline-offset-4">공간 안내 설문</Link>도 답해 주세요.
            </p>
        );
    }
    return (
        <div className={box}>
            <p className="text-[17px] font-bold">이어서 공간 안내도 알려 주세요</p>
            <p className="mt-1.5 text-ink-soft">입구 찾는 법, 주차, 예약 방법을 공간 페이지에 실어 처음 오는 분을 도와요. 1부는 5~8분이면 되고, 방금 적은 내용은 채워 둬요. 답하지 않아도 파트너십은 그대로예요.</p>
            <Link href="/venue-survey" onClick={go} className={`${btn} bg-accent text-on-accent`}>공간 안내 설문 답하기</Link>
        </div>
    );
}

/** «내가 보낸 신청» 줄 안의 작은 링크. DM 으로 받은 링크가 있는 공간은 그쪽을 쓰라고 적는다 */
export function SpaceSurveyLink({ id, state, runsSpace }: { id: string; state: SurveyState; runsSpace: boolean }) {
    if (state === "answered") return <span className="w-full text-[14px] text-ink-soft">공간 안내 설문: 받았어요</span>;
    if (state === "sent") return <span className="w-full text-[14px] text-ink-soft">공간 안내 설문: @picka.news DM으로 보내 드린 링크로 답해 주세요</span>;
    if (!runsSpace) return null;
    return <Link href="/venue-survey" onClick={() => surveyHandoff.put(id)} className="flex min-h-11 w-full items-center text-[14px] font-bold text-accent underline underline-offset-4">공간 안내 설문 답하기</Link>;
}
