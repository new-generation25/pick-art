// 리플렛 제출 화면의 «이미지 자동인식» (운영자 2026-12-02). 서버(/api/leaflet/read)가 Claude 로 인쇄된 글자를 읽어 돌려준 값을
// 제출 양식의 빈 칸에만 채운다. 규칙은 예약 작업 지시문(collector/prompts/leaflet_read.md)과 같다: 인쇄된 글자만, 추측하지 않음,
// 개인 휴대전화·계좌번호는 옮기지 않음. 순수 함수만 둔다(node 시험: src/lib/__tests__/leafletRead.test.mjs).

import type { LeafletInput } from "./leaflets";

export const READ_DAILY_LIMIT = 20;   // 한 사람이 24시간에 부를 수 있는 횟수

export type LeafletReading = {
    readable: boolean;          // 행사 안내 글자를 읽을 수 있었는지
    title: string;              // 가장 크게 인쇄된 행사 이름
    date_text: string;          // 열리는 날짜·기간(인쇄된 그대로)
    time_text: string;          // 시각·회차
    venue: string;              // 장소 이름(주소 빼고)
    organizer: string;          // 주최·주관 단체
    price_text: string;         // 관람료
    booking_text: string;       // 예매 방법
    multiple_events: boolean;   // 한 장에 행사가 여럿
};

/** Claude 가 결과를 내는 도구(strict). 인쇄돼 있지 않은 칸은 빈 문자열 */
export const READ_TOOL = {
    name: "submit_reading",
    description: "리플렛·포스터 이미지에서 읽은 인쇄된 글자를 칸별로 낸다. 인쇄되지 않은 칸은 빈 문자열.",
    strict: true,
    input_schema: {
        type: "object" as const,
        additionalProperties: false,
        required: ["readable", "title", "date_text", "time_text", "venue", "organizer", "price_text", "booking_text", "multiple_events"],
        properties: {
            readable: { type: "boolean", description: "행사 안내 글자를 읽을 수 있었으면 true(흐림·반사·행사 안내가 아닌 이미지면 false)" },
            title: { type: "string", description: "가장 크게 인쇄된 행사 이름. 회차·시리즈 이름은 넣고 홍보 문구·출연자 목록은 뺀다" },
            date_text: { type: "string", description: "공연·전시·행사가 열리는 날짜·기간(인쇄된 그대로, 요일 포함). 예매·접수·모집 기간은 넣지 않는다" },
            time_text: { type: "string", description: "시각·회차(인쇄된 순서대로)" },
            venue: { type: "string", description: "장소 이름만(도로명 주소는 빼고)" },
            organizer: { type: "string", description: "주최·주관 단체 이름" },
            price_text: { type: "string", description: "관람료(예: 전석 무료, R석 30,000원)" },
            booking_text: { type: "string", description: "관객이 표를 예매·구입하는 방법(예매처, 전화 예매 등). 개인 휴대전화 번호는 넣지 않는다" },
            multiple_events: { type: "boolean", description: "한 장에 서로 다른 행사가 2개 이상이면 true" },
        },
    },
};

export const READ_SYSTEM = [
    "너는 피카(부산·경남 문화행사 안내)의 리플렛 글자 읽기 도우미다. 단체가 올린 리플렛·포스터 이미지에서 인쇄된 글자만 칸에 옮긴다.",
    "규칙: 인쇄된 글자만 옮긴다. 추측하지 않는다(인쇄되지 않은 연도·끝나는 날·요금·주소·시각은 빈 문자열). 소개 글을 지어 쓰지 않는다. QR 코드를 읽지 않는다.",
    "개인 휴대전화 번호(010 등)·계좌번호·개인 이메일은 어느 칸에도 옮기지 않는다.",
    "결과는 반드시 submit_reading 도구로 낸다.",
].join("\n");

// 개인 휴대전화(010·011·016~019, +82 포함)와 계좌번호처럼 보이는 숫자 묶음 — collector/tools/leaflet_queue.py 의 MOBILE 과 같은 모양
const MOBILE = /(?:\+?82[\s.\-]*0?|(?<!\d)0)1[016789][\s.\-)]*\d{3,4}[\s.\-]*\d{4}(?!\d)/g;
const ACCOUNT = /(?<!\d)\d{2,6}-\d{2,6}-\d{2,8}(?:-\d{1,4})?(?!\d)/g;
// 날짜(2026-12-05)·지역 번호 전화(051-123-4567)는 두고, 숫자가 10자리 넘는 묶음(계좌번호 모양)만 뺀다
const keepNumber = (m: string) => /^(19|20)\d\d-\d{1,2}-\d{1,2}$/.test(m) || /^0\d{1,2}-\d{3,4}-\d{4}$/.test(m) || m.replace(/\D/g, "").length < 10;
const clean = (s: unknown, max = 200) => (typeof s === "string" ? s : "")
    .replace(MOBILE, "").replace(ACCOUNT, (m) => (keepNumber(m) ? m : ""))
    .replace(/\s+/g, " ").replace(/\s*([·,])\s*$/, "").trim().slice(0, max);

/** 서버가 받은 도구 입력 → 정리한 읽기 결과(모양이 틀리면 null) */
export function normalizeReading(x: unknown): LeafletReading | null {
    if (!x || typeof x !== "object") return null;
    const o = x as Record<string, unknown>;
    if (typeof o.readable !== "boolean") return null;
    return {
        readable: o.readable,
        title: clean(o.title), date_text: clean(o.date_text), time_text: clean(o.time_text), venue: clean(o.venue),
        organizer: clean(o.organizer, 80), price_text: clean(o.price_text), booking_text: clean(o.booking_text),
        multiple_events: o.multiple_events === true,
    };
}

/** 읽은 값을 양식의 «빈 칸»에만 채운다. 사람이 이미 적은 칸은 그대로 둔다. 채운 칸 이름도 돌려준다 */
export function applyReading(form: LeafletInput, r: LeafletReading): { form: LeafletInput; filled: string[] } {
    if (!r.readable) return { form, filled: [] };
    const next = { ...form };
    const filled: string[] = [];
    const put = (k: "title" | "date_text" | "venue" | "group_name" | "note", v: string, label: string) => {
        if (!v || (next[k] || "").trim()) return;
        next[k] = v; filled.push(label);
    };
    put("title", r.title.slice(0, 200), "행사 이름");
    put("date_text", (r.multiple_events ? r.date_text : [r.date_text, r.time_text].filter(Boolean).join(" ")).slice(0, 200), "날짜·시간");
    put("venue", r.venue.slice(0, 200), "장소");
    put("group_name", r.organizer.slice(0, 80), "단체 이름");
    const extra = [r.price_text && `관람료: ${r.price_text}`, r.booking_text && `예매: ${r.booking_text}`, r.multiple_events && "한 장에 여러 행사가 있음"]
        .filter(Boolean).join(" · ");
    put("note", extra.slice(0, 1000), "더 알려 줄 것");
    return { form: next, filled };
}
