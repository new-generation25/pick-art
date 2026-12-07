"use client";

// 인스타 후보(raw_posts.status='REVIEW')를 무더기(content.review_bucket)별로 보여 주고 처리한다 (specs/003 R2, FR-008).
//   공개 후보: 골라서 «공개 승인» → content.publish_approved_at, 그 자리에서 서버(/api/admin/publish-approved)가 검증 뒤 공개한다(specs/031).
//              서버가 못 한 것은 승인이 남아 다음 정기 실행(publish_verified)이 보충한다
//              (검증에 걸리면 REVIEW 로 남고 review_reason 이 «publish_failed: …»로 바뀐다)
//   사람 판단: 카드에서 바로 «공개 승인»(운영자 2026-11-28 «사람판단에서 바로 등록»). 날짜가 없는 글은 카드에 넣은
//              시작일·끝나는 날을 ai_suggestion 에 함께 써서 승인한다(공개 검증은 두 날짜가 있어야 통과한다)
//              작가·단체 글이면 «동의 필요로 옮기기»(review_bucket='consent', 운영자 2026-11-28)
//   동의 필요: 허락을 받았으면 카드에서 바로 «공개 승인»(운영자 2026-11-28 «동의필요 > 공개 로 바로»). 날짜 넣기는 사람 판단과 같다.
//              승인하면 content.consent_confirmed_by_admin 에 확인한 사람·시각을 남긴다
//   모든 탭: «반영 안 함» → status 'REJECTED'(인박스·review_instagram 이 쓰는 거절 상태. 휴지통에서 되돌리면 REVIEW 로 돌아간다)
//   같은 행사 묶음(specs/029): 같은 계정이 같은 행사를 여러 게시물로 올린 글은 대표 카드 한 장. 대표를 승인하면 나머지는 «반영 안 함 · 중복»,
//              «반영 안 함»·«동의 필요로 옮기기»는 묶음 전체에 적용한다(묶음은 page.tsx 가 만들어 sameEventContext 로 넘긴다)
// content 는 jsonb 라 통째로 바꾸므로, 쓰기 직전에 DB 에서 최신 content 를 다시 읽어 키를 더한다(정기 실행이 쓴 키를 지우지 않게).

import { useState } from "react";
import { rejectedContent, useRejectDialog, withEdits, type RejectChoice } from "./rejectReason";
import { useSameEvent } from "./sameEventContext";
import { supabase } from "@/lib/supabase";
import { Box, Button, Group, Stack, Text, Title, Badge, Checkbox } from "@mantine/core";
import { CheckCircle, XCircle, ArrowRight, Clock, AlertTriangle, Layers } from "lucide-react";
import { DateFields, JudgeCard } from "./JudgeCard";
import { dupLine, findPublishedDuplicates, type DupEvent } from "./dupCheck";
import { AFTER_APPROVE_NOW, publishNow, publishSummary } from "./publishNow";
import { askFarPublish, isFar } from "@/lib/publishRules";
import { todayKST } from "@/lib/utils";

export type ReviewBucket = "candidate" | "consent" | "human";

/** raw_posts.content 중 이 화면이 읽고 쓰는 키. 나머지 키도 그대로 둔다 */
export interface ReviewContent {
    title?: string;
    review_bucket?: string;
    review_bucket_at?: string;
    review_reason?: string;
    review_note?: string;
    publish_approved_at?: string;
    publish_approved_by?: string;
    publish_failed_at?: string;
    ai_suggestion?: {
        date_start?: string; date_end?: string; region?: string; venue?: string;
        account?: string; author?: string; role?: string; poster_url?: string;
    };
    [key: string]: unknown;
}

export interface ReviewPost {
    id: string;
    source: string;
    source_url: string;
    content: ReviewContent;
    image_urls: string[];
    collected_at: string;
    status: string;
}

/** 페이지가 목록 상태를 고치는 데 쓰는 변경 내용. status 가 REVIEW 가 아니면 목록에서 빠진다 */
export interface ReviewChange {
    id: string;
    status: string;
    content: ReviewContent;
}

export const BUCKET_LABEL: Record<ReviewBucket, string> = {
    candidate: "공개 후보",
    consent: "동의 필요",
    human: "사람 판단",
};

const BUCKET_NOTE: Record<ReviewBucket, string> = {
    candidate: "기관 계정이고 날짜·장소가 있는 후보입니다. 골라서 승인하면 그 자리에서 날짜·중복·포스터·링크를 확인한 뒤 공개합니다.",
    consent: "작가·단체 계정 글입니다. 소개 허락(댓글·DM)을 받았으면 바로 «공개 승인»을 누르세요.",
    human: "제보 계정·날짜 없음·장소 없음 글입니다. 원본을 보고 공개할 만하면 바로 «공개 승인»을 누르세요. 날짜가 없는 글은 시작일·끝나는 날을 넣어야 승인됩니다. 작가·단체 글이라 허락이 필요하면 «동의 필요로 옮기기»를 누르세요.",
};

// 피카가 다루지 않는 글(collector/tools/triage_review.py 규칙 2-1, 운영자 코멘트 11/29) — 상태 REJECTED 로 간다
export const NOT_COVERED: Record<string, string> = {
    roundup: "행사 모음", recruit: "모집·공모", promo: "홍보·기념 이벤트", library_book: "도서관 책·독서 이벤트",
    recap: "지난 행사 기록·후기", notice: "운영 안내·조사", campaign: "캠페인·기부",   // 12/1 운영자 반려·코멘트
    teaser: "같은 행사 예고·작가 소개", not_art: "공연·전시 아님(교육·강연·체험·모집 등)", no_art: "문화예술 낱말 없음",   // 12/4 운영자 반려
};

const REASON_LABEL: Record<string, string> = {
    ...Object.fromEntries(Object.entries(NOT_COVERED).map(([k, v]) => [k, `다루지 않음: ${v}`])),
    official_complete: "기관 계정 · 날짜·장소 있음",
    small_needs_consent: "작가·단체 계정 — 게시 동의 필요",
    standing_consent: "작가·단체 계정 — 상시 동의(앞으로의 정보 게시)",
    informant: "제보 계정",
    no_date: "날짜 없음",
    image_only: "포스터만 있음",
    no_venue: "장소 없음",
    no_role: "계정 역할 모름",
    venue_unclear: "장소 확인 필요",
};

const ISO = /^20\d\d-\d\d-\d\d$/;

function errMsg(e: unknown): string {
    if (e && typeof e === "object" && "message" in e) return String((e as { message: unknown }).message);
    return String(e);
}

export function reasonText(reason?: string): string {
    if (!reason) return "";
    if (reason.startsWith("publish_failed: ")) return `공개 검증 실패 — ${reason.slice("publish_failed: ".length)}`;
    if (reason.startsWith("admin_moved")) return "관리자가 공개 후보로 옮김";
    return REASON_LABEL[reason] ? `${REASON_LABEL[reason]} (${reason})` : reason;
}

/** 승인 상태: none(승인 전) · waiting(승인됨, 다음 실행 대기) · failed(승인 뒤 검증 실패, 다음 실행에서 다시 봄) */
export function approvalState(c: ReviewContent): "none" | "waiting" | "failed" {
    if (!c?.publish_approved_at) return "none";
    const approved = Date.parse(c.publish_approved_at);
    const failed = c.publish_failed_at ? Date.parse(c.publish_failed_at) : NaN;
    return !isNaN(failed) && failed >= approved ? "failed" : "waiting";
}

function fmtTime(iso?: string): string {
    if (!iso) return "";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

/** DB 에서 최신 content 를 읽는다(REVIEW 인 줄만). 없거나 상태가 바뀌었으면 결과에서 빠진다 */
async function freshContents(ids: string[]): Promise<Record<string, ReviewContent>> {
    const out: Record<string, ReviewContent> = {};
    for (let i = 0; i < ids.length; i += 100) {
        const { data, error } = await supabase
            .from("raw_posts")
            .select("id,status,content")
            .in("id", ids.slice(i, i + 100))
            .eq("status", "REVIEW");
        if (error) throw error;
        for (const r of data || []) out[r.id] = r.content || {};
    }
    return out;
}

/** REVIEW 인 줄의 content 만 바꾼다. 바뀐 줄이 없으면(권한·상태 변경) 오류 */
async function writeContent(id: string, content: ReviewContent) {
    const { data, error } = await supabase
        .from("raw_posts")
        .update({ content })
        .eq("id", id)
        .eq("status", "REVIEW")
        .select("id");
    if (error) throw error;
    if (!data || data.length === 0) throw new Error("바뀐 줄 없음(관리자 권한 또는 상태 변경 확인)");
}

/** 고른 이유로 REVIEW 인 글들을 REJECTED 로. 승인 표시는 지운다(휴지통에서 되돌렸을 때 승인 없이 공개되지 않게) */
export async function rejectMany(ids: string[], choiceFor: (id: string) => RejectChoice, actor: string | undefined): Promise<{ changes: ReviewChange[]; failed: string[] }> {
    const changes: ReviewChange[] = [], failed: string[] = [];
    const fresh = await freshContents(ids);
    for (const id of ids) {
        const c = fresh[id];
        if (!c) { failed.push(`${id}: 이미 처리됨`); continue; }
        const next = rejectedContent({ ...c }, choiceFor(id), actor, "REVIEW") as ReviewContent;
        delete next.publish_approved_at;
        delete next.publish_approved_by;
        delete next.publish_failed_at;
        const { data, error } = await supabase.from("raw_posts").update({ status: "REJECTED", content: next }).eq("id", id).eq("status", "REVIEW").select("id");
        if (error || !data?.length) { failed.push(`${c.title || id}: ${error ? errMsg(error) : "바뀐 줄 없음"}`); continue; }
        changes.push({ id, status: "REJECTED", content: next });
    }
    return { changes, failed };
}

/** 같은 행사 묶음의 나머지 글을 «중복»으로 반려하는 이유 */
export const dupChoice = (rep: ReviewPost): RejectChoice => ({ code: "duplicate", comment: `같은 행사 다른 게시물 — 대표 글 ${rep.source_url}` });

const fmtRange = (p: ReviewPost) => {
    const a = p.content?.ai_suggestion || {};
    return a.date_start ? `${a.date_start}${a.date_end && a.date_end !== a.date_start ? ` ~ ${a.date_end}` : ""}` : "날짜 없음";
};

interface Props {
    bucket: ReviewBucket;
    posts: ReviewPost[];
    loading: boolean;
    onChanged: (changes: ReviewChange[]) => void;
    /** 묶음 안에 넣을 때: 제목 줄·설명을 그리지 않는다(동의 필요의 계정별 묶음) */
    compact?: boolean;
    /** 승인·옮기기를 누른 관리자(메일). raw_posts 는 관리자만 읽는 표다 */
    actor?: string;
    /** 줄을 누르면 자세히 보기 창을 연다(대기 이유·수집한 글·운영자 코멘트) */
    onOpen?: (post: ReviewPost) => void;
}

const PAGE = 20;   // 한 번에 그리는 카드 수(동의 필요는 수백 건이다)

export function ReviewQueue({ bucket, posts, loading, onChanged, compact = false, actor = "", onOpen }: Props) {
    const [shown, setShown] = useState(PAGE);
    const [selected, setSelected] = useState<string[]>([]);
    const [busy, setBusy] = useState(false);
    const { ask: askReject, dialog: rejectDialog } = useRejectDialog();
    const same = useSameEvent();
    const othersOf = (id: string) => same.groupOf(id)?.others || [];
    // 공개 후보 안 갈래 버튼(운영자 2026-11-29 «그렇게 버튼 달아. 공공기관, 상시동의 이렇게», «지금 기준은 피카앱이잖아»):
    // 둘 다 피카 앱(picka.news 행사 목록)에 허락 없이 공개할 수 있는 글. 인스타·페이스북 게시 기준과는 다르다.
    // review_reason 이 둘 다 아닌 후보(운영자가 손으로 옮긴 것 등)는 «전체»에서만 보인다
    const [kind, setKind] = useState<"all" | "official_complete" | "standing_consent">("all");
    const kindCount = (k: string) => posts.filter((p) => p.content?.review_reason === k).length;
    const view = bucket === "candidate" && kind !== "all" ? posts.filter((p) => p.content?.review_reason === kind) : posts;

    const selectable = view.filter((p) => approvalState(p.content) !== "waiting").map((p) => p.id);
    const picked = selected.filter((id) => selectable.includes(id));

    const AFTER_APPROVE = AFTER_APPROVE_NOW;

    // 공개 승인: 고른 여러 건(위 단추) 또는 카드 하나(카드의 «공개 승인» — 운영자 2026-11-28 «카드 밖에서도 반영 버튼 만들어»)
    const approveIds = async (ids: string[], ask: string, dates?: { start: string; end: string }) => {
        if (ids.length === 0) return;
        setBusy(true);
        const now = new Date().toISOString();
        const changes: ReviewChange[] = [];
        const failed: string[] = [];
        try {
            const fresh = await freshContents(ids);
            // 1) 중복 확인: 이미 공개된 행사와 같아 보이는 글을 먼저 보여 준다(운영자 2026-11-28 «등록 하기 전에 중복확인 절차»)
            const dups = new Map<string, DupEvent[]>();
            for (const id of ids) {
                const c = fresh[id];
                if (!c) continue;
                const s = dates?.start || c.ai_suggestion?.date_start, e = dates?.end || c.ai_suggestion?.date_end;
                const found = await findPublishedDuplicates(String(c.title || ""), s, e);
                if (found.length) dups.set(id, found);
            }
            let approveList = ids;
            let go: boolean;   // 공개 승인으로 넘어갈지
            if (!dups.size) {
                go = confirm(`${ask}\n\n${AFTER_APPROVE}`);
            } else {
                const lines = [...dups].slice(0, 5).map(([id, evs]) => `«${fresh[id]?.title || "제목 없음"}»\n${evs.slice(0, 3).map(dupLine).join("\n")}`).join("\n\n");
                // 운영자 2026-11-28 «중복 판정 됐는데, 그러면 보류할까요? 라고 물어보게 바꿔»: 보류 = 승인하지 않고 목록에 그대로 둔다(아무것도 쓰지 않음)
                const hold = confirm(`이미 공개된 행사와 같아 보이는 글이 ${dups.size}건 있습니다.\n\n${lines}\n\n보류할까요?\n«확인»: 보류 — 승인하지 않고 이 목록에 그대로 둡니다.\n«취소»: 다른 행사라면 다음 물음에서 공개 승인할 수 있습니다.`);
                if (hold) {
                    approveList = ids.filter(id => !dups.has(id));
                    go = approveList.length > 0 && confirm(`보류한 ${dups.size}건을 빼고 남은 ${approveList.length}건을 공개 승인할까요?\n\n${AFTER_APPROVE}`);
                } else {
                    go = confirm(`${ask}\n\n— 이미 공개된 것과 다른 행사로 보고 승인합니다${dups.size === ids.length ? "" : "(나머지와 함께)"}. 공개 단계도 제목·시작일·지역으로 한 번 더 확인합니다.\n\n${AFTER_APPROVE}`);
                }
            }
            // 공개 범위(60일) 밖 글: 지금 공개할지 묻는다(운영자 2026-12-08 «날짜가 많이 남았지만 승인»)
            const today = todayKST();
            const far = go ? approveList.filter(id => fresh[id] && isFar(dates?.start || fresh[id].ai_suggestion?.date_start, today)) : [];
            const farOk = askFarPublish(far.map(id => String(fresh[id]?.title || "제목 없음")));
            // 2) 공개 승인
            if (go) for (const id of approveList) {
                const c = fresh[id];
                if (!c) { failed.push(`${id}: 이미 처리됨`); continue; }
                const next: ReviewContent = { ...c, publish_approved_at: now, publish_approved_by: actor || undefined };
                if (dups.has(id)) next.dup_checked_by_admin = { at: now, by: actor || undefined, not_same_as: dups.get(id)!.map(e => e.id) };
                if (farOk && far.includes(id)) next.window_ok_by_admin = { at: now, by: actor || undefined };
                // 사람 판단에서 운영자가 넣은 날짜(원문을 보고 넣은 값)를 공개 단계가 읽는 자리에 쓴다
                if (dates) {
                    Object.assign(next, withEdits(next as Record<string, unknown>, actor || undefined, [
                        { field: "date_start", before: c.ai_suggestion?.date_start, after: dates.start },
                        { field: "date_end", before: c.ai_suggestion?.date_end, after: dates.end }]));
                    next.ai_suggestion = { ...(c.ai_suggestion || {}), date_start: dates.start, date_end: dates.end };
                    next.dates_set_by_admin = { at: now, by: actor || undefined, start: dates.start, end: dates.end };
                }
                // 동의 필요에서 바로 승인: 운영자가 이 글의 허락을 확인했다는 기록(운영자 2026-11-28 «동의필요 > 공개 로 바로»)
                if (bucket === "consent") next.consent_confirmed_by_admin = { at: now, by: actor || undefined };
                try {
                    await writeContent(id, next);
                    changes.push({ id, status: "REVIEW", content: next });
                } catch (e) {
                    failed.push(`${c.title || id}: ${errMsg(e)}`);
                }
            }
            // 3) 같은 행사 묶음: 승인한 대표의 나머지 게시물은 «반영 안 함 · 중복»(specs/029)
            for (const ch of [...changes]) {
                const rep = posts.find(p => p.id === ch.id);
                const others = othersOf(ch.id);
                if (!rep || !others.length) continue;
                const r = await rejectMany(others.map(o => o.id), () => dupChoice(rep), actor || undefined);
                changes.push(...r.changes); failed.push(...r.failed);
            }
        } catch (e) {
            failed.push(errMsg(e));
        }
        // 4) 바로 공개(specs/031): 승인한 글을 서버가 검증해 공개한다. 결과(공개·중복·공개 안 함)를 목록에 반영한다
        const approvedIds = changes.filter(ch => ch.status === "REVIEW" && ch.content.publish_approved_at === now).map(ch => ch.id);
        let note = "";
        if (approvedIds.length) {
            try {
                note = publishSummary(await publishNow(approvedIds));
                const { data: rows } = await supabase.from("raw_posts").select("id,status,content").in("id", approvedIds);
                for (const r of (rows || []) as ReviewChange[]) {
                    const i = changes.findIndex(ch => ch.id === r.id);
                    if (i >= 0) changes[i] = { id: r.id, status: r.status, content: r.content };
                }
            } catch (e) {
                note = `승인은 저장했지만 바로 공개하지 못했습니다(${errMsg(e)}). 다음 정기 실행이 확인한 뒤 공개합니다.`;
            }
        }
        onChanged(changes);
        setSelected((s) => s.filter((x) => !ids.includes(x)));
        setBusy(false);
        if (note) alert(note);
        if (failed.length) alert(`처리 ${changes.length}건, 실패 ${failed.length}건\n\n${failed.slice(0, 10).join("\n")}`);
    };
    const dupNote = (ids: string[]) => {
        const n = ids.reduce((k, id) => k + othersOf(id).length, 0);
        return n ? `\n\n같은 행사의 다른 게시물 ${n}건은 «반영 안 함 · 중복»으로 정리합니다.` : "";
    };
    const approveSelected = () => approveIds(picked, `선택한 ${picked.length}건을 공개 승인할까요?` + dupNote(picked));
    const approveOne = (post: ReviewPost, dates?: { start: string; end: string }) => approveIds(
        [post.id],
        (bucket === "consent" ? "작가·단체 계정 글입니다. 이 글을 소개해도 된다는 허락(댓글·DM)을 받았나요?\n\n" : "")
            + `«${post.content?.title || "제목 없음"}»을(를) 공개 승인할까요?` + (dates ? `\n\n넣은 날짜: ${dates.start} ~ ${dates.end}` : "") + dupNote([post.id]),
        dates,
    );
    // 사람 판단 카드에서 날짜가 없는 글에 운영자가 넣는 날짜(카드별)
    const [typed, setTyped] = useState<Record<string, { start: string; end: string }>>({});
    const setTypedDate = (id: string, key: "start" | "end", v: string) =>
        setTyped((t) => ({ ...t, [id]: { start: t[id]?.start || "", end: t[id]?.end || "", [key]: v } }));
    const typedFor = (id: string) => typed[id] || { start: "", end: "" };

    // 반려는 이유를 골라야 된다(운영자 2026-11-29, rejectReason.tsx). 이유·반려한 사람·그때의 무더기를 content 에 남긴다
    // 같은 행사 묶음이면 고른 이유를 묶음 전체에 쓴다(specs/029)
    const reject = async (post: ReviewPost) => {
        const others = othersOf(post.id);
        const choice = await askReject((post.content?.title || "제목 없음") + (others.length ? ` 외 같은 행사 게시물 ${others.length}건` : ""));
        if (!choice) return;
        setBusy(true);
        try {
            const ids = [post.id, ...others.map(o => o.id)];
            const r = await rejectMany(ids, () => choice, actor || undefined);
            setSelected((s) => s.filter((x) => !ids.includes(x)));
            onChanged(r.changes);
            if (r.failed.length) alert(`처리하지 못한 것 ${r.failed.length}건\n\n${r.failed.slice(0, 10).join("\n")}`);
        } catch (e) {
            alert(`처리하지 못했습니다: ${errMsg(e)}`);
        }
        setBusy(false);
    };

    // 대표가 이미 승인돼 있으면 나머지만 «중복»으로 정리한다
    const cleanDuplicates = async (post: ReviewPost) => {
        const others = othersOf(post.id);
        if (!others.length || !confirm(`«${post.content?.title || "제목 없음"}»과(와) 같은 행사의 다른 게시물 ${others.length}건을 «반영 안 함 · 중복»으로 정리할까요?\n\n«반영 안 한 것»에서 되돌릴 수 있습니다.`)) return;
        setBusy(true);
        try {
            const r = await rejectMany(others.map(o => o.id), () => dupChoice(post), actor || undefined);
            onChanged(r.changes);
            if (r.failed.length) alert(`처리하지 못한 것 ${r.failed.length}건\n\n${r.failed.slice(0, 10).join("\n")}`);
        } catch (e) {
            alert(`처리하지 못했습니다: ${errMsg(e)}`);
        }
        setBusy(false);
    };

    // 사람 판단 → 동의 필요 (운영자 2026-11-28 «사람 판단 항목에서 > 동의필요 항목으로 넘길수 있도록»):
    // 작가·단체 계정 글이라 허락을 받아야 하는 글을 옮긴다. 정기 실행의 분류는 사람이 둔 무더기를 덮어쓰지 않는다
    const moveToConsent = async (post: ReviewPost) => {
        const others = othersOf(post.id);
        if (!confirm(`«${post.content?.title || "제목 없음"}»을(를) «동의 필요»로 옮길까요?${others.length ? ` (같은 행사 게시물 ${others.length}건도 함께)` : ""}\n\n작가·단체 계정 글이라 소개 허락을 받은 뒤 공개할 글이면 옮깁니다(아직 공개하지 않습니다).`)) return;
        setBusy(true);
        try {
            const ids = [post.id, ...others.map(o => o.id)];
            const fresh = await freshContents(ids);
            const changes: ReviewChange[] = [];
            for (const id of ids) {
                const c = fresh[id];
                if (!c) continue;
                const next = {
                    ...c,
                    review_bucket: "consent",
                    review_bucket_at: new Date().toISOString(),
                    review_reason: `admin_moved_from_${String(c.review_bucket || bucket)}`,
                    review_moved_by: actor || undefined,
                };
                await writeContent(id, next);
                changes.push({ id, status: "REVIEW", content: next });
            }
            onChanged(changes);
        } catch (e) {
            alert(`옮기지 못했습니다: ${errMsg(e)}`);
        }
        setBusy(false);
    };

    const toggle = (id: string) =>
        setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

    return (
        <Box mb={compact ? 8 : 40}>
            {rejectDialog}
            {!compact && <Group justify="space-between" mb="xs" wrap="wrap">
                <Title order={2} size="h3">{bucket === "human" ? "인스타 글" : BUCKET_LABEL[bucket]} <span className="pica-num text-accent">{posts.length}</span></Title>
                {bucket === "candidate" && selectable.length > 0 && (
                    <Group gap="xs">
                        <Checkbox
                            label="모두 고르기"
                            checked={picked.length > 0 && picked.length === selectable.length}
                            indeterminate={picked.length > 0 && picked.length < selectable.length}
                            onChange={() => setSelected(picked.length === selectable.length ? [] : selectable)}
                        />
                        <Button
                            color="teal"
                            radius="xl"
                            leftSection={<CheckCircle size={16} />}
                            disabled={picked.length === 0}
                            loading={busy}
                            onClick={approveSelected}
                        >
                            선택한 {picked.length}건 공개 승인
                        </Button>
                    </Group>
                )}
            </Group>}
            {!compact && <Text size="sm" c="dimmed" mb={bucket === "candidate" ? "sm" : "lg"}>{BUCKET_NOTE[bucket]}</Text>}
            {!compact && bucket === "candidate" && (
                <div className="mb-5">
                    <div className="flex flex-wrap gap-1.5" role="group" aria-label="공개 후보 갈래">
                        {([["all", "전체", posts.length], ["official_complete", "공공기관", kindCount("official_complete")], ["standing_consent", "상시동의", kindCount("standing_consent")]] as const).map(([k, label, n]) => (
                            <button key={k} type="button" aria-pressed={kind === k} onClick={() => { setKind(k); setShown(PAGE); }}
                                className={`flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[13.5px] font-semibold ${kind === k ? "bg-accent text-on-accent" : "bg-card text-ink shadow-[0_1px_4px_rgba(30,26,21,.1)]"}`}>
                                {label}<span className={`pica-num text-[12.5px] ${kind === k ? "text-on-accent" : "text-accent"}`}>{n}</span>
                            </button>
                        ))}
                    </div>
                    <p className="mt-1.5 px-1 text-[12.5px] leading-relaxed text-ink-soft">
                        {kind === "official_complete" ? "공공기관: 기관 계정 글이고 날짜·장소가 있어 피카 앱에 허락 없이 공개할 수 있는 글입니다."
                            : kind === "standing_consent" ? "상시동의: 피카 앱 협약으로 앞으로의 소식까지 공개를 허락한 작가·단체 계정 글(날짜 있음)이라 피카 앱에 허락을 다시 받지 않고 공개할 수 있는 글입니다."
                                : "공공기관·상시동의 글은 모두 피카 앱(picka.news 행사 목록)에 허락 없이 공개할 수 있는 글입니다. 인스타그램 게시 기준과는 다릅니다."}
                    </p>
                </div>
            )}

            {loading ? (
                <p className="pica-empty">불러오는 중…</p>
            ) : view.length === 0 ? (
                <p className="pica-empty">{bucket === "human" ? "남은 인스타 글이 없습니다." : "이 무더기에 남은 후보가 없습니다."}</p>
            ) : (
                <Stack gap="md">
                    {view.slice(0, shown).map((post) => {
                        const c = post.content || {};
                        const a = c.ai_suggestion || {};
                        const state = approvalState(c);
                        const datesOk = ISO.test(a.date_start || "") && ISO.test(a.date_end || "");
                        const t = typedFor(post.id);
                        const typedOk = ISO.test(t.start) && ISO.test(t.end) && t.start <= t.end;
                        const askDates = (bucket === "human" || bucket === "consent") && !datesOk && state !== "waiting";
                        const group = same.groupOf(post.id);
                        return (
                            <JudgeCard key={post.id} post={post} onOpen={onOpen ? () => onOpen(post) : undefined}
                                leading={bucket === "candidate" ? (
                                    <Checkbox mt={4} aria-label="공개 승인할 후보로 고르기" checked={selected.includes(post.id)}
                                        disabled={state === "waiting"} onChange={() => toggle(post.id)} />
                                ) : undefined}
                                reason={c.review_reason ? { text: reasonText(c.review_reason), tone: String(c.review_reason).startsWith("publish_failed") ? "red" : "dimmed" } : undefined}
                                status={<>
                                    {bucket === "candidate" && !datesOk && (
                                        <Group gap={4}>
                                            <AlertTriangle size={14} color="var(--mantine-color-orange-6)" />
                                            <Text size="xs" c="orange.7">시작일·끝나는 날이 모두 있어야 공개 검증을 통과합니다.</Text>
                                        </Group>
                                    )}
                                    {state === "waiting" && (
                                        <Badge color="teal" variant="light" size="lg" radius="md" leftSection={<Clock size={12} />} style={{ alignSelf: "flex-start", textTransform: "none" }}>
                                            승인됨({fmtTime(c.publish_approved_at)}), 바로 공개하지 못함 — 다음 정기 실행이 다시 확인
                                        </Badge>
                                    )}
                                    {state === "failed" && (
                                        <Badge color="red" variant="light" size="lg" radius="md" leftSection={<AlertTriangle size={12} />} style={{ alignSelf: "flex-start", textTransform: "none" }}>
                                            승인됨, 검증 실패({fmtTime(c.publish_failed_at)}) — 다음 정기 실행에서 다시 확인
                                        </Badge>
                                    )}
                                </>}
                                extra={askDates || group ? (<>
                                    {group && <SameEventBox group={group} waiting={state === "waiting"} onRep={(id) => same.setRep(group.key, id)} onUnlink={() => same.unlink(group.key)} />}
                                    {askDates && <DateFields label="원문에서 날짜를 확인해 넣으면 승인할 수 있습니다:" start={t.start} end={t.end}
                                        onStart={(v) => setTypedDate(post.id, "start", v)} onEnd={(v) => setTypedDate(post.id, "end", v)} />}
                                </>) : undefined}
                                actions={<>
                                    <Button variant="default" size="xs" radius="xl" disabled={busy} onClick={() => reject(post)} leftSection={<XCircle size={14} />}>
                                        반영 안 함
                                    </Button>
                                    {bucket === "human" && state !== "waiting" && (
                                        <Button color="teal" variant="light" size="xs" radius="xl" disabled={busy} onClick={() => moveToConsent(post)} rightSection={<ArrowRight size={14} />}>
                                            동의 필요로 옮기기
                                        </Button>
                                    )}
                                    {state === "waiting" && group && (
                                        <Button color="teal" variant="light" size="xs" radius="xl" disabled={busy} onClick={() => cleanDuplicates(post)} leftSection={<Layers size={14} />}>
                                            나머지 {group.others.length}건 중복으로 정리
                                        </Button>
                                    )}
                                    {state !== "waiting" && (
                                        <Button color="teal" size="xs" radius="xl" disabled={busy || (bucket !== "candidate" && !datesOk && !typedOk)}
                                            title={bucket !== "candidate" && !datesOk && !typedOk ? "시작일·끝나는 날을 넣어야 승인할 수 있습니다" : undefined}
                                            onClick={() => approveOne(post, bucket === "candidate" || datesOk ? undefined : t)} leftSection={<CheckCircle size={14} />}>
                                            공개 승인
                                        </Button>
                                    )}
                                </>}
                            />
                        );
                    })}
                    {view.length > shown && (
                        <Button variant="default" radius="xl" onClick={() => setShown(n => n + PAGE)}>
                            더 보기 ({shown}/{view.length})
                        </Button>
                    )}
                </Stack>
            )}
        </Box>
    );
}

/** 같은 행사로 보이는 다른 게시물(specs/029): 대표 바꾸기·묶음 풀기 */
function SameEventBox({ group, waiting, onRep, onUnlink }: { group: { key: string; others: ReviewPost[] }; waiting: boolean; onRep: (id: string) => void; onUnlink: () => void }) {
    return (
        <div className="rounded-[10px] border border-line bg-paper px-3 py-2" aria-label="같은 행사로 보이는 글">
            <p className="text-[13px] font-bold text-ink">
                <Layers size={13} className="mr-1 inline align-[-2px]" aria-hidden />같은 행사로 보이는 글 {group.others.length}건 더
            </p>
            <p className="mt-0.5 text-[12px] leading-relaxed text-ink-soft">
                같은 계정·같은 제목입니다. {waiting
                    ? "이 대표 글은 승인돼 있습니다. «나머지 중복으로 정리»를 누르면 아래 글은 «반영 안 함 · 중복»으로 갑니다."
                    : "«공개 승인»을 누르면 이 대표 글만 승인하고 아래 글은 «반영 안 함 · 중복»으로 정리합니다. «반영 안 함»은 묶음 전체에 적용됩니다."}
            </p>
            <ul className="mt-1.5 list-none space-y-1 p-0">
                {group.others.map(o => (
                    <li key={o.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[12.5px] text-ink">
                        <span className="min-w-0 flex-1 basis-[180px]" style={{ wordBreak: "break-word" }}>
                            {o.content?.title || "제목 없음"}
                            <span className="text-ink-soft"> · {BUCKET_LABEL[o.content?.review_bucket as ReviewBucket] || o.content?.review_bucket || "—"} · {fmtRange(o)}{approvalState(o.content || {}) === "waiting" ? " · 승인됨" : ""}</span>
                        </span>
                        <a href={o.source_url} target="_blank" rel="noopener noreferrer" className="shrink-0 font-semibold text-accent underline underline-offset-2">원문</a>
                        <button type="button" onClick={() => onRep(o.id)} className="shrink-0 font-semibold text-accent underline underline-offset-2">이 글을 대표로</button>
                    </li>
                ))}
            </ul>
            <button type="button" onClick={onUnlink} className="mt-1.5 text-[12px] font-semibold text-ink-soft underline underline-offset-2">다른 행사면 묶음 풀기(따로 보기)</button>
        </div>
    );
}
