"use client";

// 같은 행사 묶음(specs/029)을 page → ReviewQueue 로 넘기는 통로. ConsentGroups 를 거치지 않고 닿게 context 로 둔다.

import { createContext, useContext } from "react";
import type { ReviewPost } from "./ReviewQueue";

export type SameEventCtx = {
    /** 대표 글 id → 묶음(key, 나머지 글). 묶이지 않은 글이면 null */
    groupOf: (repId: string) => { key: string; others: ReviewPost[] } | null;
    /** 묶음 key 의 대표를 id 로 바꾼다 */
    setRep: (key: string, id: string) => void;
    /** 묶음을 푼다(이번 화면에서만) */
    unlink: (key: string) => void;
};

export const SameEventContext = createContext<SameEventCtx>({ groupOf: () => null, setRep: () => {}, unlink: () => {} });
export const useSameEvent = () => useContext(SameEventContext);
