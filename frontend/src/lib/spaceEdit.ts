/**
 * 공간 고치기 화면의 칸과 규칙 (specs/036). 순수 함수만 둔다(시험: src/lib/__tests__/spaceEdit.test.mjs).
 * 마지막 판정은 DB 함수 _space_clean 이 한다. 여기 checkField 는 저장하기 전에 같은 까닭을 먼저 알려 주는 것이라 규칙이 같아야 한다
 * (같은 보기 supabase/tests/space_edit_cases.mjs 로 두 쪽을 견준다).
 */
import type { PublicSay, VenueProfile } from "./venuePublic";

export type TextKey = "oneline" | "intro" | "address" | "hours" | "closed" | "fee" | "booking" | "phone" | "homepage" | "insta";
export type StepKey = "come" | "enter" | "inside" | "after";
export type FieldKey = TextKey | StepKey | "words" | "photos";
type Field = { key: TextKey; label: string; max: number; rows?: number; hint?: string; mode?: "tel" | "url" };

/** 소개 두 칸과 기본 정보 여덟 칸. rows 가 있으면 여러 줄 */
export const INTRO_FIELDS: Field[] = [
    { key: "oneline", label: "한 줄 소개", max: 60, hint: "공간 이름 바로 아래에 보여요." },
    { key: "intro", label: "공간 소개", max: 1000, rows: 6 },
];
export const FACT_FIELDS: Field[] = [
    { key: "address", label: "주소", max: 120, hint: "지도 위치는 피카가 확인한 뒤 옮겨요. 그때까지 길찾기 단추가 보이지 않을 수 있어요." },
    { key: "hours", label: "운영 시간", max: 300, rows: 2, hint: "둘째 줄부터는 작은 글씨로 보여요." },
    { key: "closed", label: "쉬는 날", max: 200, rows: 1 },
    { key: "fee", label: "관람료", max: 300, rows: 2 },
    { key: "booking", label: "예약·예매", max: 300, rows: 2 },
    { key: "phone", label: "공개 전화", max: 30, mode: "tel", hint: "누구나 볼 수 있어요. 휴대전화 번호는 공개해도 될 때만 적어 주세요." },
    { key: "homepage", label: "누리집", max: 300, mode: "url" },
    { key: "insta", label: "인스타그램", max: 60, hint: "예: @picka.news" },
];
export const STEP_FIELDS: { key: StepKey; label: string; hint: string }[] = [
    { key: "come", label: "찾아올 때", hint: "가는 길, 입구 찾는 법, 주차" },
    { key: "enter", label: "들어갈 때", hint: "문 여는 때, 표 받는 곳, 자리" },
    { key: "inside", label: "안에서", hint: "화장실, 음료, 사진 찍기" },
    { key: "after", label: "끝나고", hint: "끝난 뒤 머물러도 되는지, 돌아가는 길" },
];
export const FIELD_NAME: Record<string, string> = {
    ...Object.fromEntries([...INTRO_FIELDS, ...FACT_FIELDS, ...STEP_FIELDS].map(f => [f.key, f.label])), words: "공간이 전하는 말", photos: "사진",
};
/** «한마디 더하기»에서 고르는 제목(설문과 같은 말) */
export const WORD_TITLES = ["처음이라 망설여진다면", "처음 온 분이 가장 많이 묻는 말", "처음 오기 좋은 날", "꼭 알려 주고 싶은 것", "이 공간을 연 이유"];
export const MAX_WORDS = 10, MAX_PHOTOS = 10;

const MULTI: readonly string[] = ["intro", "hours", "closed", "fee", "booking"];
const CAP: Record<string, number> = Object.fromEntries([...INTRO_FIELDS, ...FACT_FIELDS].map(f => [f.key, f.max]));
const STEPS: readonly string[] = STEP_FIELDS.map(f => f.key);

/** 줄바꿈·띄어쓰기를 다듬는다(DB _space_text 와 같다) */
export function tidy(raw: unknown, multi: boolean): string {
    const t = String(raw ?? "").replace(/\r\n?/g, "\n").replace(/[\u0001-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, "");
    return multi ? t.replace(/[ \t]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").replace(/^[ \t\n]+|[ \t\n]+$/g, "") : t.replace(/\s+/g, " ").trim();
}
/** 이메일이나 휴대전화 번호가 든 글 */
export function hasPrivate(raw: string): boolean {
    const s = raw.normalize("NFKC");   // 전각 숫자로 적은 번호도 본다
    return /[a-z0-9._%+-]+@[a-z0-9-]+\.[a-z]{2,}/i.test(s) || /(^|[^0-9])(82[^0-9]{0,2}0?|0)1[016789][^0-9]{0,3}[0-9]{3,4}[^0-9]{0,3}[0-9]{4}([^0-9]|$)/.test(s);
}
const len = (s: string) => [...s].length;

export type FieldError = "bad_field" | "bad_value" | "too_long" | "private_contact";
export type Checked = { value: unknown; error?: undefined } | { error: FieldError };
/** 한 칸을 다듬어 돌려준다. 비었으면 null(숨김) */
export function checkField(key: string, v: unknown): Checked {
    const cap = CAP[key];
    if (cap === undefined && key !== "words" && !STEPS.includes(key)) return { error: "bad_field" };
    if (v === null || v === undefined) return { value: null };
    if (cap !== undefined) {
        if (typeof v !== "string") return { error: "bad_value" };
        let t = tidy(v, MULTI.includes(key));
        if (!t) return { value: null };
        if (len(t) > cap) return { error: "too_long" };
        if (key === "phone") {
            const n = t.replace(/[^0-9]/g, "").length;
            return /^[0-9+() -]+$/.test(t) && n >= 7 && n <= 13 ? { value: t } : { error: "bad_value" };
        }
        if (key === "insta") {
            t = t.replace(/^(https?:\/\/)?((www|m)\.)?instagram\.com\//i, "").replace(/^@|[/?].*$/g, "").toLowerCase();
            return /^[a-z0-9._]{1,30}$/.test(t) && !/^((www|m)\.)?instagram\.com$/.test(t) && !/^(p|reels?|stories|explore|tv)$/.test(t) ? { value: t } : { error: "bad_value" };
        }
        if (key === "homepage") {
            if (!/^https?:\/\//i.test(t)) t = `https://${t}`;
            if (!/^https?:\/\/[a-z0-9가-힣-]+(\.[a-z0-9가-힣-]+)+(:[0-9]+)?([/?#][^\s<>"]*)?$/i.test(t)) return { error: "bad_value" };
        }
        return hasPrivate(t) ? { error: "private_contact" } : { value: t };
    }
    if (!Array.isArray(v)) return { error: "bad_value" };
    if (key === "words") {
        const out: PublicSay[] = [];
        for (const w of v) {
            if (!w || typeof w !== "object" || Array.isArray(w)) return { error: "bad_value" };
            const title = tidy((w as PublicSay).title, false), text = tidy((w as PublicSay).text, true);
            if (!text) continue;
            if (!title) return { error: "bad_value" };
            if (len(title) > 60 || len(text) > 500) return { error: "too_long" };
            if (hasPrivate(title) || hasPrivate(text)) return { error: "private_contact" };
            out.push({ title, text });
        }
        return out.length > MAX_WORDS ? { error: "too_long" } : { value: out.length ? out : null };
    }
    const lines: string[] = [];
    for (const x of v) {
        if (typeof x !== "string") return { error: "bad_value" };
        const t = tidy(x, false);
        if (!t) continue;
        if (len(t) > 200) return { error: "too_long" };
        if (hasPrivate(t)) return { error: "private_contact" };
        lines.push(t);
    }
    return lines.length > 12 ? { error: "too_long" } : { value: lines.length ? lines : null };
}

export type Photo = { /** 이미 올라가 있는 사진의 이름. 새로 고른 사진은 없다 */ name?: string; /** 새로 고른 사진 */ file?: Blob; /** 화면에 보일 주소 */ url: string };
export type Form = Record<TextKey | StepKey, string> & { words: PublicSay[]; photos: Photo[]; /** photos 중 입구 사진 자리 */ entrance: number | null };

/** 지금 페이지에 보이는 값으로 화면을 채운다. closedDays: 공간이 적은 쉬는 날이 없을 때 페이지가 대신 보여 주는 값(장소 표) */
export function formOf(p: VenueProfile | null, labels: Record<string, string[]>, steps: Record<string, string>, photoUrl: (name: string) => string, closedDays?: string | null): Form {
    const fact = (k: string) => p?.facts.find(f => labels[k].includes(f.label));
    const f = {} as Form;
    f.oneline = p?.oneline || ""; f.intro = p?.intro || "";
    for (const { key } of FACT_FIELDS) {
        const x = fact(key);
        f[key] = !x ? "" : key === "homepage" ? x.href || x.value : key === "phone" || key === "insta" || key === "address" ? x.value : [x.external && x.href ? x.href : x.value, x.note].filter(Boolean).join("\n");
    }
    if (!f.closed && closedDays && !p?.hidden?.includes("쉬는 날")) f.closed = closedDays;
    for (const { key } of STEP_FIELDS) f[key] = (p?.steps.find(s => s.title === steps[key])?.lines || []).join("\n");
    f.words = (p?.say || []).map(w => ({ ...w }));
    f.photos = (p?.photoPaths || []).map(name => ({ name, url: photoUrl(name) }));
    f.entrance = p?.entrance ?? null;
    return f;
}

const raw = (f: Form, k: FieldKey): unknown => (k === "words" ? f.words : STEPS.includes(k) ? f[k as StepKey].split("\n") : f[k as TextKey]);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const TEXT_KEYS: FieldKey[] = [...INTRO_FIELDS, ...FACT_FIELDS].map(f => f.key);
const ALL: FieldKey[] = [...TEXT_KEYS, ...STEP_FIELDS.map(f => f.key), "words"];
export const photosChanged = (a: Form, b: Form) => !same([a.photos.map(p => p.name || p.url), a.entrance], [b.photos.map(p => p.name || p.url), b.entrance]);

/** 처음 채운 값과 달라진 칸만. 손대지 않은 칸은 규칙에 맞지 않아도(예: 60자 넘는 예전 소개) 보내지도 막지도 않는다 */
export function diffForm(first: Form, now: Form): { changes: Record<string, unknown>; errors: Record<string, FieldError>; photos: boolean } {
    const changes: Record<string, unknown> = {}, errors: Record<string, FieldError> = {};
    for (const k of ALL) {
        if (same(raw(first, k), raw(now, k))) continue;
        const a = checkField(k, raw(first, k)), b = checkField(k, raw(now, k));
        if (b.error) errors[k] = b.error;
        else if (a.error || !same(a.value, b.value)) changes[k] = b.value;
    }
    return { changes, errors, photos: photosChanged(first, now) };
}

/** 그 사이 다른 사람이 저장했을 때: 새로 읽은 값 위에 내가 바꾼 칸만 다시 얹는다. 함께 바뀐 칸의 이름도 돌려준다 */
export function rebase(first: Form, now: Form, fresh: Form): { form: Form; both: string[] } {
    const form = { ...fresh } as Form, both: string[] = [];
    for (const k of ALL) {
        if (same(raw(first, k), raw(now, k))) continue;
        if (!same(raw(first, k), raw(fresh, k)) && !same(raw(now, k), raw(fresh, k))) both.push(k);
        (form as Record<string, unknown>)[k] = now[k as TextKey];
    }
    if (photosChanged(first, now)) {
        if (photosChanged(first, fresh)) both.push("photos");
        // 그 사이 다른 사람이 뺀 사진은 공개 사본도 지워졌다. 다시 넣지 않는다
        const kept = new Set(fresh.photos.map(p => p.name)), gone = new Set(first.photos.flatMap(p => (p.name && !kept.has(p.name) ? [p.name] : [])));
        const door = now.entrance === null ? null : now.photos[now.entrance];
        form.photos = now.photos.filter(p => !p.name || !gone.has(p.name));
        const i = door ? form.photos.indexOf(door) : -1;
        form.entrance = i < 0 ? null : i;
    }
    return { form, both };
}

// ───────────── 저장하지 않은 글을 이 탭에 잠깐 둔다(다른 화면에 갔다 와도 남게). 사진 파일은 둘 수 없다 ─────────────
type Draft = { first: Form; now: Form; photos: boolean };
export function packDraft(first: Form, now: Form): string {
    const bare = (f: Form) => ({ ...f, photos: [], entrance: null });
    return JSON.stringify({ first: bare(first), now: bare(now), photos: photosChanged(first, now) });
}
/** 담아 둔 글을 지금 값 위에 얹는다. 읽을 수 없거나 바뀐 것이 없으면 null */
export function openDraft(s: string | null, fresh: Form): { form: Form; both: string[]; photos: boolean } | null {
    if (!s) return null;
    try {
        const d = JSON.parse(s) as Draft, ph = { photos: fresh.photos, entrance: fresh.entrance };
        const ok = (f: Form) => !!f && Array.isArray(f.words) && [...TEXT_KEYS, ...STEPS].every(k => typeof f[k as TextKey] === "string");
        if (!ok(d.first) || !ok(d.now)) return null;
        const r = rebase({ ...d.first, ...ph }, { ...d.now, ...ph }, fresh);
        return ALL.some(k => !same(raw(r.form, k), raw(fresh, k))) || d.photos ? { ...r, photos: d.photos } : null;
    } catch { return null; }
}

const HOW: Record<string, string> = { phone: "전화번호만 적어 주세요. 예: 051-123-4567", homepage: "누리집 주소를 확인해 주세요. 예: https://example.com", insta: "인스타그램 계정을 확인해 주세요. 예: @picka.news", words: "제목을 적어 주세요.", photos: "사진을 다시 골라 주세요." };
/** 칸 아래에 보이는 까닭 */
export function fieldErrorText(key: string, e: string): string {
    if (e === "private_contact") return "이메일이나 휴대전화 번호는 이 칸에 적을 수 없어요. 공개해도 되는 전화는 «공개 전화»에 적어 주세요.";
    if (e === "too_long") return STEPS.includes(key) ? "한 줄은 200자, 모두 12줄까지 적을 수 있어요." : key === "words" ? "제목은 60자, 글은 500자까지 적을 수 있어요." : `${CAP[key] ?? 500}자까지 적을 수 있어요.`;
    return HOW[key] || "적은 내용을 다시 확인해 주세요.";
}
/** 로그인이 풀린 채 부른 것: 로그인하지 않은 사람은 저장 함수를 부를 권한이 아예 없어 permission denied 가 온다 */
export const isLoggedOut = (m: string | null | undefined) => /login_required|permission denied|JWT/i.test(m || "");
/** 저장·신청·링크가 거절됐을 때의 말. detail 은 DB 가 알려 주는 칸 이름 */
export function spaceErrorText(message: string | null | undefined, detail?: string | null): string {
    const m = message || "";
    if (/private_contact|too_long|bad_value/.test(m) && detail && FIELD_NAME[detail]) return `«${FIELD_NAME[detail]}» — ${fieldErrorText(detail, m)}`;
    if (m.includes("photo_consent")) return "사진을 실어도 되는지 확인해 주세요.";
    if (m.includes("daily_limit")) return "오늘 할 수 있는 횟수를 모두 썼어요. 내일 다시 해 주세요.";
    if (m.includes("not_allowed")) return "이 공간을 고칠 수 있는 계정이 아니에요. 다른 계정으로 로그인했는지 확인해 주세요.";
    if (isLoggedOut(m)) return "로그인이 풀렸어요. 다시 로그인해 주세요.";
    if (m.includes("link_used")) return "이미 쓴 링크예요. 다른 계정으로 열었다면 그 계정으로 로그인해 주세요.";
    if (m.includes("link_expired")) return "기한이 지난 링크예요.";
    if (m.includes("link_revoked")) return "더 쓸 수 없는 링크예요. 새 링크를 받았다면 그 링크를 열어 주세요.";
    if (m.includes("link_invalid")) return "링크 주소가 맞지 않아요. 받은 메시지에서 다시 눌러 주세요.";
    if (m.includes("admin_account")) return "관리자 계정으로는 이 링크를 쓸 수 없어요. 공간의 계정으로 로그인해야 해요.";
    if (m.includes("not_yet")) return "아직 열리지 않았어요.";
    return "저장하지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.";
}
/** 확인 링크를 보내지 못한 까닭(운영자가 고른다) */
export const REJECT_REASONS: Record<string, string> = { no_account: "공간의 공식 계정을 찾지 못했어요.", taken: "이미 다른 분이 관리하고 있어요.", not_asked: "공간에서 요청한 것이 아니라고 답했어요." };
