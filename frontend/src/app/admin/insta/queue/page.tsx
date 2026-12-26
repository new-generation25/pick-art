"use client";

// SNS 관리 › 인스타그램 = 업로드 대기열 (specs/032, 운영자 2026-12-05 «인스타 업로드 대기열 기능을 피카에 넣어 거기서 검토하고 배정할수 있도록»,
// 문화정보 수집 세션이 전달). 표 insta_queue(관리자만 읽고 고침, 마이그레이션 20261205120000).
// PC(insta_state.py queue-push)가 카드를 올리고 날짜·순서를 자동 배정(assigned_by='auto')한다. 여기서 바꾸면 assigned_by=운영자가 되어
// PC 자동 배정이 다시 건드리지 않는다. 1회차 「게시」는 그날 approved(승인한 줄)만 slot 순으로 올린다(2026-12-06 운영자 «승인한 줄만 게시»).
// 카드 그림은 보기만 한다(디자인은 make_insta_cards.py 몫). 경고 계산은 lib/instaQueue.ts.
// 2026-12-07 운영자 «모든 카드형태 표시 동일하게 규격화», «인스타 업로드 대기열도 가로형 카드로», «상세보기가 안됨(팝업), 당연히 원본링크 보기 삽입»:
// 카드는 공개 판단과 같은 관리자 카드 틀(components/admin/AdminEventCard) — 아래 줄 왼쪽 «원문 열기»·«자세히», 오른쪽 단추(거절 쪽 → 승인 맨 오른쪽).
// 카드를 누르면 자세히 보기 창(카드 그림 크게·캡션·원문 링크·같은 단추).
// 2026-12-24 관리자 화면 통일: 제목·탭·거르기·배지·창은 components/admin/ui.tsx. 긴 풀이는 «쓰는 법»에, 처리 결과는 화면 아래 알림으로.

import { Fragment, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button } from "@mantine/core";
import { CheckCircle, ChevronLeft, ChevronRight, ExternalLink, PauseCircle, RotateCcw, XCircle } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { clearAdminReadCache } from "@/lib/adminReadCache";
import { useAdmin } from "@/components/admin/AdminShell";
import { ActionBar, AdminEventCard } from "@/components/admin/AdminEventCard";
import { AdminModal, Chip, Empty, ErrorNote, FilterBar, Inset, Loading, MoreButton, PageHead, Pill, SectionHead, SelectPill, StageTabs, useNotice, type Tone } from "@/components/admin/ui";
import { CardNote } from "@/app/admin/inbox/CardNote";
import { MemoNowButton } from "@/components/admin/MemoNowButton";
import { publishNow, publishSummary } from "@/app/admin/inbox/publishNow";
import { reasonText } from "@/app/admin/inbox/ReviewQueue";
import { eventPeriod } from "@/components/admin/AdminEventDetail";
import { InstagramIcon } from "@/components/ui/InstagramLink";
import { IgHandle } from "@/app/admin/inbox/igLinks";
import { dayTime as fmtAt, md, mdw } from "@/lib/adminTime";
import { todayKST } from "@/lib/utils";
import {
    CONSENT_LABEL, DEFAULT_TIME, FEED_CAP, STORY_CAP, PENDING, dayRows, eventDayGroups, lastFeedPost, nextRescheduleSlot, nextSlot, postedDay, postedGroups, remain, rescheduleLock, rescheduleWhy, skipText, spreadTimes, urgencyKey, warningsOf, ymd,
    type Consent, type ConsentType, type QEvent, type QRow, type QStatus,
} from "@/lib/instaQueue";

const COLS = "id,event_id,kind,title,region,source_account,mentions,caption,card_urls,why,consent_basis,status,planned_date,slot,assigned_by,note,skipped_reason,posted_url,posted_at,created_by,created_at,updated_at,updated_by,consent_type,origin,venue,event_start,event_end,scale,urgency,planned_time,scheduled_at";
const STATUS_LABEL: Record<QStatus, string> = { queued: "승인 기다림", approved: "승인함", hold: "보류", rejected: "반려", posted: "게시함", skipped: "건너뜀" };
const dayLabel = (d: string, today: string) => `${mdw(d)}${d === today ? " 오늘" : ""}`;
const who = (s: string | null) => (!s ? "" : s === "auto" ? "자동 배정" : s.split("@")[0]);
/** 24시간제 시:분(한국 시각) */
const fmtHm = (iso: string | null | undefined) => iso ? new Date(iso).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Seoul" }) : "";
type EvRow = QEvent & { status?: string; poster_image_url?: string | null; original_url?: string | null; insta_post_url?: string | null };
type AskedRaw = { id: string; status: string; source_url: string | null; consent: Consent | null; title: string | null; reason: string | null; dend: string | null; image_urls?: string[] | null; notes: unknown; pick: { at?: string; by?: string } | null; make: { at?: string; by?: string } | null; skip: { at?: string; by?: string } | null };
type NoCard = { raw: AskedRaw; ev?: EvRow };
type Act = (ids: { id: string; patch: Partial<QRow> }[], done?: string) => Promise<boolean>;

/** 게시함 목록을 한 번에 읽는 줄 수 */
const POSTED_PAGE = 80;
const BACKFILL = "기록 옮김(posted.json)";
/** 한국 시각 지금 HH:MM(+분) */
const nowHM = (plusMin = 0) => new Date(Date.now() + 9 * 3600e3 + plusMin * 60e3).toISOString().slice(11, 16);
/** Business Suite 예약은 지금부터 이만큼 뒤부터 건다(PC insta_queue.py SCHEDULE_LEAD_MIN 과 같은 값) */
const SCHEDULE_LEAD_MIN = 20;
/** −/+ 단추로 고를 수 있는 시각(한 시간 단위) */
const HOUR_MIN = 7, HOUR_MAX = 23;
/** «예약 수정»으로 바꿀 수 있는 시각 — 10시 이후(운영자 2026-12-15), 피드 10~21시(PC insta_queue.reschedule_check 와 같은 값) */
const RS_HOUR_MIN = 10, RS_HOUR_MAX = 21;
/** 시각 글자 — 오전·오후 없이 24시간제(운영자 2026-12-09 «오전 오후 구분없이 24시간제로 해»): 14:30 → 14:30 */
const hmText = (t: string) => t.slice(0, 5);
/** 그 시각이 이미 지났거나 예약하기엔 너무 가까운가(그러면 새 시각을 정해야 예약할 수 있다 — 바로 올리지 않는다, 운영자 2026-12-21). 시각이 없으면 기본 11시로 본다 */
const timeLate = (d: string, t: string | null | undefined, today: string) => { const e = t || DEFAULT_TIME; return d < today || (d === today && e < nowHM(SCHEDULE_LEAD_MIN)); };
/** 언제 올라가는지 — «예약 등록하기»를 누른 카드만 PC 가 그 시각으로 Meta Business Suite 예약을 건다. 승인만 한 카드는 예약하지 않는다(운영자 2026-12-21 «시간 수정, 예약 등록 후에 올리는 거잖아»)(운영자 2026-12-09 «업로드 시간도 설정할수 있도록», «Business Suite 예약»).
 *  시각이 없으면 기본 오전 11시(운영자 2026-12-09). 그 시각이 지난 카드는 바로 올리지 않는다(운영자 2026-12-21 «원래 프로세스는 예약을 등록하는 거잖아») */
const whenText = (d: string, today: string, t?: string | null) =>
    !timeLate(d, t, today) ? `${dayLabel(d, today)} ${hmText(t || DEFAULT_TIME)}`
        : d === today ? `${dayLabel(d, today)} 이후 새 시각` : dayLabel(d, today);
/** 지금 어느 단계이고 언제 올라가는지(운영자 2026-12-06 «어떻게 된 시스템인지 이해가 잘 되지 않아») */
function stageLine(r: QRow, today: string): string {
    const d = r.planned_date, when = d ? whenText(d, today, r.planned_time) : "";
    const isLate = !!d && d >= today && timeLate(d, r.planned_time, today);
    const late = isLate ? ` (${hmText(r.planned_time || DEFAULT_TIME)}이 지남 — 시각을 다시 정하세요)` : "";
    switch (r.status) {
        // 날짜·시각은 «올라갈 것»에서만 정한다(운영자 2026-12-21 «고를것 에서는 날짜 시간을 예약하는 칸이 아니고, 인스타로 올릴지 아닐지 검토하고 카드뉴스만 제작하는건데»)
        case "queued": return "승인 기다림 · 인스타에 올릴지 정해 주세요";
        case "approved": return d ? (d < today ? `승인함 · ${md(d)}에 올라가지 못했습니다` : isLate ? `승인함 · 예약 전${late}` : `승인함 · 예약 전 · «예약 등록하기»를 누르면 ${when}에 올라가게 예약합니다`) : "승인함 · 날짜를 정해 주세요";
        case "posted":
            // 예약을 걸어 둔 줄: posted_at = 예약 시각, 주소는 올라간 뒤에 채운다
            if (isScheduled(r)) return `예약 완료 · ${fmtAt(r.posted_at)}에 Business Suite가 올립니다 (예약 건 때 ${fmtAt(r.scheduled_at)}) — 시각을 바꾸려면 «예약 수정»`;
            if (r.scheduled_at && !r.posted_url) return `게시함(예약) · ${fmtAt(r.posted_at)} — 게시물 주소는 다음 회차가 채웁니다`;
            return `게시함 · ${fmtAt(r.posted_at) || (d ? md(d) : "")}`;
        case "hold": return "보류 · 승인하면 «올라갈 것»으로 갑니다";
        case "skipped": return "건너뜀 · 승인하면 «올라갈 것»에서 날짜·시각을 다시 정할 수 있습니다";
        default: return STATUS_LABEL[r.status];
    }
}
/** 카드의 상태 줄: 머리 배지와 단추에 없는 것(시각 지남·날짜 없음·주소 아직)만. 전체 단계 글은 자세히 창의 «지금 단계»(stageLine) */
function cardLine(r: QRow, today: string): string {
    const d = r.planned_date;
    if (r.status === "approved") return !d ? "날짜를 정해 주세요" : d < today ? `${md(d)}에 올라가지 못했습니다 — 날짜·시각을 다시 정하세요`
        : timeLate(d, r.planned_time, today) ? `${hmText(r.planned_time || DEFAULT_TIME)}이 지남 — 시각을 다시 정하세요` : "";
    if (r.status === "posted" && r.scheduled_at && !r.posted_url && !isScheduled(r)) return "예약 게시 시각이 지났습니다 — 게시물 주소는 다음 회차가 채웁니다. 올라가지 않았으면 «예약 수정»으로 새 시각을 정하세요";
    return "";
}
const STAGE_TONE: Record<QStatus, Tone> = { queued: "warn", approved: "ok", posted: "plain", hold: "plain", rejected: "plain", skipped: "bad" };
const STAGE_SHORT: Record<QStatus, string> = { queued: "승인 기다림", approved: "승인함 · 예약 전", posted: "게시함", hold: "보류", rejected: "반려", skipped: "건너뜀" };
/** Business Suite 예약을 걸었고 그 시각이 아직 안 온 줄(운영자 2026-12-09 «예약중이라고 모두 없어지면 안되고»).
 *  2026-12-15 운영자 «승인함 올라갈것과 예약등록 완료를 탭으로 구분할 필요가 없고, 버튼으로 예약등록이 됐는지 안됐는지만 표시» → «올라갈 것» 한 목록에 두고 카드 단추로 가른다 */
function isScheduled(r: QRow): boolean {
    return r.status === "posted" && !!r.scheduled_at && !r.posted_url && !!r.posted_at && Date.parse(r.posted_at) > Date.now();
}
/** 예약을 걸었는데 그 시각이 지났고 게시물 주소가 아직 없는 줄 — 올라갔는지 아직 모른다 */
const isPastBooking = (r: QRow) => r.status === "posted" && !!r.scheduled_at && !r.posted_url && !!r.posted_at && !isScheduled(r);
const stageShort = (r: QRow) => isScheduled(r) ? `예약 완료 · ${fmtAt(r.posted_at)}` : r.status === "posted" && r.posted_at ? `게시함 · ${fmtAt(r.posted_at)}` : STAGE_SHORT[r.status];
const stageTone = (r: QRow): Tone => isScheduled(r) ? "ok" : STAGE_TONE[r.status];
/** PC 가 넣는 값은 «소규모»·«공공»(insta_state.py). 영어로 들어온 값도 우리말로 보인다 */
const scaleText = (v: string) => ({ small: "소규모", public: "공공" } as Record<string, string>)[v] || v;
/** 처리 결과 글이 실패·확인할 일이면 닫을 때까지 남는 알림으로 */
const BAD_MSG = /못했습니다|멈췄습니다|공개 안 함|중복 \d|건너뜀 \d/;
const CH_LABEL: Record<string, string> = { DM: "DM", dm: "DM", comment: "댓글" };
/** 허락 받은 때 한 줄(운영자 2026-12-05 «대기열에는 언제 dm허락 받았는지») */
const consentLine = (c?: Consent | null) => c?.status === "yes" && c.at
    ? `${CH_LABEL[c.channel || ""] || c.channel || "허락"} ${fmtAt(c.at)}${c.first_at && c.first_at.slice(0, 10) !== c.at.slice(0, 10) ? ` (물은 때 ${fmtAt(c.first_at)})` : ""}`
    : "";
const periodText = (s: string | null, e: string | null) => s ? eventPeriod({ event_date_start: s, event_date_end: e }) : e ? `~ ${eventPeriod({ event_date_start: e, event_date_end: null })}` : "날짜 없음";

/** 한 줄의 단추·날짜 칸·반려 사유 칸 — 카드와 자세히 보기 창이 같은 것을 쓴다(운영자 «카드안에서의 버튼도 통일») */
function useRowActions(r: QRow, rows: QRow[], act: Act, today: string) {
    const [busy, setBusy] = useState(false);
    const [rejecting, setRejecting] = useState(false);
    const [reason, setReason] = useState("");
    const run = async (ids: { id: string; patch: Partial<QRow> }[], done?: string) => { setBusy(true); const ok = await act(ids, done); setBusy(false); return ok; };
    const pending = PENDING.includes(r.status);
    const minDay = today;
    const dateOk = !!r.planned_date && r.planned_date >= minDay;
    const open = pending || r.status === "hold" || r.status === "skipped";   // 아직 올리지 않은 줄 — 단추를 보인다
    // PC 를 기다리는 «예약 등록하기» 요청: PC 는 시작할 때 이 줄의 날짜·시각을 읽으므로 그 전까지는 고친 값으로 예약된다(운영자 2026-12-26
    // «예약을 등록 한 이후(아직 반영전) 다시 수정이 안되는데 수정되도록 고쳐»). PC 가 시작한 뒤에 고치면 화면과 실제 예약이 달라지므로 잠근다
    const { reqs: nowReqs, waiting, retarget } = useContext(NowCtx);
    const schedReq = nowReqs.find(q => q.kind === "schedule" && q.queue_id === r.id && (q.status === "pending" || q.status === "running"));
    const schedRunning = schedReq?.status === "running";
    const schedWaitId = schedReq?.status === "pending" ? schedReq.id : null;
    const canEdit = useCallback(async () => !schedWaitId || waiting(schedWaitId), [schedWaitId, waiting]);
    const toDate = async (d: string) => d && await canEdit() && run([{ id: r.id, patch: { planned_date: d, slot: nextSlot(rows, d, r.kind, r.id), skipped_reason: null } }], `${md(d)}로 옮겼습니다`);
    // 시각은 한 시간 단위 −/+ 단추로(운영자 2026-12-09 «예약 시간은 그냥 시간 단위로 +- 버튼으로»).
    // 시각은 늘 들어 있다 — 비어 있으면 11:00(운영자 2026-12-09 «11:00 로 기본 입력이 되어있어야지», DB 기본값도 11:00)
    // 누를 때마다 목록을 다시 불러오면 깜박이고 카드가 자리를 옮긴다(운영자 2026-12-09 «하나씩 누를때 마다 적용되면(깜박이면) 10번정도를 어떻게 눌러»)
    // → 숫자만 바로 바꾸고, 누르기를 멈추면 목록을 다시 그리지 않고 DB 에만 조용히 저장한다. 화면을 떠나면 남은 것을 바로 저장
    const { email } = useAdmin();
    const [hour, setHour] = useState<number>(Number((r.planned_time || DEFAULT_TIME).slice(0, 2)));
    const [timeState, setTimeState] = useState<"" | "saving" | "saved" | "error">("");
    const saveTimer = useRef<number | undefined>(undefined);
    const pendingTime = useRef<string | null>(null);
    const savedHour = useRef(hour);
    const saveTimeQuiet = useCallback(async (t: string) => {
        pendingTime.current = null;
        setTimeState("saving");
        if (!await canEdit()) { setHour(savedHour.current); setTimeState("error"); return; }
        const who = email || "운영자";
        const { data, error } = await supabase.from("insta_queue")
            .update({ planned_time: t, assigned_by: who, updated_by: who, updated_at: new Date().toISOString() }).eq("id", r.id).select("id");
        if (!error && data?.length) savedHour.current = Number(t.slice(0, 2));
        setTimeState(error || !data?.length ? "error" : "saved");
    }, [email, r.id, canEdit]);
    useEffect(() => () => {
        window.clearTimeout(saveTimer.current);
        if (pendingTime.current) void saveTimeQuiet(pendingTime.current);   // 저장 전에 카드가 사라져도 잃지 않게
    }, [saveTimeQuiet]);
    const defH = Number(DEFAULT_TIME.slice(0, 2));
    const setTimeQuiet = (nh: number) => {
        setHour(nh);
        setTimeState("");
        pendingTime.current = `${String(nh).padStart(2, "0")}:00`;
        window.clearTimeout(saveTimer.current);
        saveTimer.current = window.setTimeout(() => { if (pendingTime.current) void saveTimeQuiet(pendingTime.current); }, 1000);
    };
    const bump = (delta: number) => {
        const nh = Math.min(HOUR_MAX, Math.max(HOUR_MIN, hour + delta));
        if (nh !== hour) setTimeQuiet(nh);
    };
    const resetTime = () => setTimeQuiet(defH);
    /** 화면에 보이는 지금 시각(저장 전이어도) — 단계 줄·승인 단추가 이것을 쓴다 */
    const timeNow = `${String(hour).padStart(2, "0")}:00`;
    // «예약 수정»(운영자 2026-12-23 «인스타/ 올라갈것 에서 예약 수정버튼도 만들어»): 예약 완료 카드의 Business Suite 예약 시각을 바꾼다.
    // 화면은 바꿀 시각을 insta_now_requests(kind=reschedule, target_at)에 적고, PC(now_requests.py)가 Business Suite 에서 그 예약의 시각을 고친다.
    // 승인 취소로 되돌려 다시 예약하면 Business Suite 의 옛 예약이 남아 두 번 올라가므로, 예약을 새로 걸지 않고 시각만 바꾼다.
    const scheduled = isScheduled(r);
    // 시각이 지난 예약도 고칠 수 있다(운영자 2026-12-26). 이미 올라갔을 수 있으므로 PC 가 먼저 확인하고, 올라갔으면 시각은 그대로 두고 주소만 채운다
    const past = isPastBooking(r), booked = scheduled || past;
    const curAt = r.posted_at ? new Date(Date.parse(r.posted_at) + 9 * 3600e3).toISOString() : "";   // 한국 시각 글자
    const [rsOpen, setRsOpen] = useState(false);
    const [rsDate, setRsDate] = useState(curAt.slice(0, 10) || today);
    const [rsHour, setRsHour] = useState(Math.min(RS_HOUR_MAX, Math.max(RS_HOUR_MIN, Number(curAt.slice(11, 13)) || defH)));
    const rsTarget = `${rsDate}T${String(rsHour).padStart(2, "0")}:00:00+09:00`;
    const rsLead = Date.now() + SCHEDULE_LEAD_MIN * 60e3;
    const rsLock = rescheduleLock(r.posted_at, rsLead - SCHEDULE_LEAD_MIN * 60e3, SCHEDULE_LEAD_MIN);   // 올라가기 20분 전 ~ 10분 뒤는 바꿀 수 없다
    const rsLast = nowReqs.find(q => q.kind === "reschedule" && q.queue_id === r.id);
    const rsRunning = rsLast?.status === "running";
    const rsWait = rsLast?.status === "pending" ? rsLast : null;   // PC 가 아직 시작하지 않은 요청 — 바꿀 시각을 다시 고치거나 취소할 수 있다
    const rsWhy = rescheduleWhy(rsTarget, r.posted_at, rsWait?.target_at || null, rsLead - SCHEDULE_LEAD_MIN * 60e3, SCHEDULE_LEAD_MIN, r.event_end || r.event_start || null);
    const [rsSaving, setRsSaving] = useState(false);
    const openReschedule = () => {
        if (!rsOpen) {   // 요청해 둔 시각이 있으면 그 시각에서 시작한다
            const at = rsWait?.target_at ? new Date(Date.parse(rsWait.target_at) + 9 * 3600e3).toISOString() : curAt;
            const next = past && !rsWait ? nextRescheduleSlot(Date.now(), SCHEDULE_LEAD_MIN, RS_HOUR_MIN, RS_HOUR_MAX) : null;
            if (next) { setRsDate(next.date); setRsHour(next.hour); }
            else if (at) { setRsDate(at.slice(0, 10)); setRsHour(Math.min(RS_HOUR_MAX, Math.max(RS_HOUR_MIN, Number(at.slice(11, 13))))); }
        }
        setRsOpen(v => !v);
    };
    const rescheduleBox = booked && rsOpen && !rsRunning ? (
        <div className="flex flex-wrap items-center gap-2.5">
            <label className="flex items-center gap-1 text-[13px] text-ink-soft">
                바꿀 날
                <input type="date" min={today} value={rsDate} onChange={e => e.currentTarget.value && setRsDate(e.currentTarget.value)} className="pica-date" aria-label="바꿀 날" />
            </label>
            <span className="flex items-center gap-1 text-[13px] text-ink-soft" role="group" aria-label="바꿀 시각">
                시각
                <Button variant="default" size="xs" radius="xl" px={10} disabled={rsHour <= RS_HOUR_MIN} onClick={() => setRsHour(h => Math.max(RS_HOUR_MIN, h - 1))} aria-label="한 시간 앞으로">−</Button>
                <span className="pica-num min-w-[64px] text-center text-[14px] font-bold text-ink" aria-live="polite">{`${String(rsHour).padStart(2, "0")}:00`}</span>
                <Button variant="default" size="xs" radius="xl" px={10} disabled={rsHour >= RS_HOUR_MAX} onClick={() => setRsHour(h => Math.min(RS_HOUR_MAX, h + 1))} aria-label="한 시간 뒤로">+</Button>
            </span>
            {rsWait ? <Button size="xs" radius="xl" disabled={rsSaving || !!rsWhy} title={rsWhy || "PC가 시작하기 전이라 요청한 시각만 바꿉니다"}
                onClick={async () => { setRsSaving(true); if (await retarget(rsWait.id, rsTarget)) setRsOpen(false); setRsSaving(false); }}>이 시각으로 다시 요청</Button>
            : <NowButton ask={{ kind: "reschedule", queue_id: r.id, event_id: r.event_id, title: r.title, target_at: rsTarget }} label="이 시각으로 예약 수정" disabled={!!rsWhy}
                why={rsWhy || `10분 안에 PC가 Business Suite 예약을 ${fmtAt(r.posted_at)} → ${md(rsDate)} ${String(rsHour).padStart(2, "0")}:00으로 바꿉니다`} />}
            <Button variant="subtle" color="gray" size="xs" radius="xl" onClick={() => setRsOpen(false)}>닫기</Button>
            {rsWhy && <span className="text-[12px] text-ink-soft">{rsWhy}</span>}
            {past && <span className="basis-full text-[12px] text-ink-soft">PC가 실제로 올라갔는지 먼저 확인합니다. 이미 올라갔으면 시각은 바꾸지 않고 게시물 주소만 채웁니다.</span>}
        </div>
    ) : null;
    // 끝나지 못한 «예약 수정»은 이유를 카드에 그대로 보인다(이미 올라간 게시물이면 «게시물 보기»와 함께)
    const rsFail = rsLast?.status === "failed" && rsLast.result && r.status === "posted" ? <p className="text-[13px] font-semibold text-warn">예약 수정 결과: {rsLast.result}</p> : null;
    // 날짜·시각 칸은 승인한 카드에만(«올라갈 것»)
    const dateBox = r.status === "approved" ? (
        <div className="flex flex-wrap items-center gap-2.5">
            <label className="flex items-center gap-1 text-[13px] text-ink-soft">
                올릴 날
                <input type="date" min={minDay} value={r.planned_date || ""} disabled={busy || schedRunning} onChange={e => void toDate(e.currentTarget.value)} className="pica-date" aria-label="올릴 날" />
            </label>
            <span className="flex items-center gap-1 text-[13px] text-ink-soft" role="group" aria-label="올릴 시각"
                title={r.planned_date ? "정하면 그 시각으로 Business Suite 예약 게시 — «예약 등록하기»를 눌러야 예약됩니다" : "올릴 날을 먼저 정해 주세요"}>
                시각
                <Button variant="default" size="xs" radius="xl" px={10} disabled={busy || schedRunning || hour <= HOUR_MIN} onClick={() => bump(-1)} aria-label="한 시간 앞으로">−</Button>
                <span className="pica-num min-w-[64px] text-center text-[14px] font-bold text-ink" aria-live="polite">{hmText(`${String(hour).padStart(2, "0")}:00`)}</span>
                <Button variant="default" size="xs" radius="xl" px={10} disabled={busy || schedRunning || hour >= HOUR_MAX} onClick={() => bump(1)} aria-label="한 시간 뒤로">+</Button>
                {hour !== defH && !schedRunning && <Button variant="subtle" color="gray" size="xs" radius="xl" px={6} disabled={busy} onClick={resetTime}>11:00으로</Button>}
                <span className={`min-w-[44px] text-[12px] ${timeState === "error" ? "font-semibold text-bad" : "text-ink-soft"}`} aria-live="polite">
                    {timeState === "saving" ? "저장 중" : timeState === "saved" ? "저장됨" : timeState === "error" ? "저장 못 함" : ""}
                </span>
            </span>
            {schedReq && <span className="text-[12px] text-ink-soft">{schedRunning ? "PC가 예약을 거는 중이라 잠시 고칠 수 없습니다 — 끝나면 «예약 수정»으로 바꿉니다"
                : timeLate(r.planned_date || today, timeNow, today) ? "이 시각으로는 예약할 수 없습니다 — PC가 시작하기 전에 뒤로 바꿔 주세요" : "PC가 시작하기 전까지 고치면 고친 날짜·시각으로 예약합니다"}</span>}
            {/* 순서 올리기·내리기 화살표는 뺐다 — 같은 날은 올릴 시각 순으로 올라간다(운영자 2026-12-09 «+-도 있고 화살표도 있고») */}
        </div>
    ) : null;
    // 단추 순서는 공개 판단과 같다: 거절 쪽(반려·보류·승인 취소) → 승인(맨 오른쪽)
    const buttons = open ? (<>
        <Button variant="default" size="xs" radius="xl" disabled={busy} onClick={() => setRejecting(v => !v)} leftSection={<XCircle size={14} />}>반려</Button>
        {pending && <Button variant="default" size="xs" radius="xl" disabled={busy} onClick={() => run([{ id: r.id, patch: { status: "hold", planned_date: null, slot: null } }], "보류했습니다")} leftSection={<PauseCircle size={14} />}>보류</Button>}
        {r.status === "approved" && <Button variant="default" size="xs" radius="xl" disabled={busy} onClick={() => run([{ id: r.id, patch: { status: "queued" } }], `승인을 취소해 «고를 것»으로 옮겼습니다: ${r.title} — 카드는 그대로 있고, 거기서 다시 승인하면 돌아옵니다`)} leftSection={<RotateCcw size={14} />}>승인 취소</Button>}
        {r.status !== "approved" && (
            // 승인은 올릴지만 정한다 — 날짜·시각은 «올라갈 것»에서. 잡아 둔 날이 없거나 지났으면 오늘로 넣어 두고 거기서 고치게 한다(예약 등록을 누르기 전에는 올라가지 않는다)
            <Button size="xs" radius="xl" disabled={busy}
                onClick={() => run([{ id: r.id, patch: { status: "approved", skipped_reason: null, ...(dateOk ? {} : { planned_date: today, slot: nextSlot(rows, today, r.kind, r.id) }) } }], "승인했습니다 — «올라갈 것»에서 날짜·시각을 정하고 «예약 등록하기»를 누르세요")} leftSection={<CheckCircle size={14} />}>
                승인
            </Button>
        )}
        {r.status === "approved" && (
            // 예약 상태 표시(누르는 단추 아님) — PC 가 Business Suite 예약을 걸면 «예약 완료»로 바뀐다
            !schedReq && timeLate(r.planned_date || today, timeNow, today)
                ? <Pill tone="warn" title="올릴 시각이 20분 안이거나 지나 예약할 수 없습니다 — 시각을 다시 정하거나 «긴급순으로 시간 배치하기»를 누른 뒤 «예약 등록하기»를 누르세요. 누르기 전에는 올라가지 않습니다">예약 전 · 시각 지남</Pill>
                : <NowButton ask={{ kind: "schedule", queue_id: r.id, event_id: r.event_id, title: r.title }} label="예약 등록하기" disabled={busy}
                    why={`10분 안에 PC가 Business Suite에 ${md(r.planned_date || today)} ${timeNow} 예약을 겁니다(누르기 전에는 예약하지 않습니다)`} />
        )}
    </>) : booked ? (<>
        {scheduled && <Pill tone="ok" title="Business Suite에 예약을 걸었습니다 — 시각은 «예약 수정»으로 바꾸고, 취소는 Business Suite «콘텐츠 › 예약됨»에서"><CheckCircle size={14} aria-hidden />예약 완료 · {fmtAt(r.posted_at)}</Pill>}
        {(rsWait || rsRunning) && <Pill tone="ok" title={`요청 ${fmtAt(rsLast!.requested_at)}${rsLast!.started_at ? ` · 시작 ${fmtAt(rsLast!.started_at)}` : ""}`}>
            {rsLast!.target_at ? `${fmtAt(rsLast!.target_at)}으로 ` : ""}{rsWait ? "예약 수정 요청함 · 10분 안에 PC가 시작" : "예약 수정 처리 중"}</Pill>}
        {rsWait && <CancelRequest id={rsWait.id} />}
        {!rsRunning && <Button variant="default" size="xs" radius="xl" disabled={!!rsLock} onClick={openReschedule}
                title={rsLock ? rsLock : rsLast?.status === "failed" ? `지난 예약 수정이 끝나지 못했습니다: ${rsLast.result || ""}` : "Business Suite에 걸린 예약 시각을 바꿉니다"}>
                {rsWait ? "시각 다시 고치기" : rsLast?.status === "failed" ? "다시 예약 수정" : "예약 수정"}</Button>}
    </>) : r.posted_url ? (
        <Button component="a" href={r.posted_url} target="_blank" rel="noopener noreferrer" variant="default" size="xs" radius="xl" rightSection={<ExternalLink size={12} />}>게시물 보기</Button>
    ) : null;
    const rejectBox = rejecting ? (
        <div className="flex flex-wrap items-center gap-1.5">
            <input value={reason} onChange={e => setReason(e.currentTarget.value)} placeholder="반려 사유" aria-label="반려 사유"
                className="h-9 min-w-0 flex-1 basis-[200px] rounded-[8px] border border-line bg-card px-2 text-[16px] text-ink sm:text-[13.5px]" />
            <Button color="red" variant="light" size="xs" radius="xl" disabled={busy || !reason.trim()}
                onClick={async () => { if (await run([{ id: r.id, patch: { status: "rejected", planned_date: null, slot: null, note: `반려: ${reason.trim()}${r.note ? `\n${r.note}` : ""}` } }], "반려했습니다")) setRejecting(false); }}>반려하기</Button>
        </div>
    ) : null;
    return { busy, run, dateBox: dateBox || (rescheduleBox || rsFail ? <div className="grid gap-1.5">{rsFail}{rescheduleBox}</div> : null), buttons, rejectBox, timeNow };
}

/** «지금 제작»·«예약 등록하기» 요청(운영자 2026-12-16 «'지금제작'도 넣어서 누르면 클로드로 연결», «예약 등록하기 버튼은 없어?» → «10분으로»).
 *  화면은 DB insta_now_requests 에 줄을 적고, PC 작업 «pick-art 지금 요청»(10분마다 collector/tools/now_requests.py check)이 Claude 로 처리한다. */
type NowReq = { id: string; kind: "make" | "schedule" | "reschedule" | "memo"; raw_post_id: string | null; event_id: string | null; queue_id: string | null; status: string; requested_at: string; started_at: string | null; done_at: string | null; result: string | null; target_at: string | null };
type NowAsk = { kind: "make" | "schedule" | "reschedule"; raw_post_id?: string | null; event_id?: string | null; queue_id?: string | null; title?: string | null; target_at?: string | null };
/** waiting: 그 요청을 PC 가 아직 시작하지 않았는가(DB 를 새로 읽는다) / retarget: 기다리는 «예약 수정» 요청의 바꿀 시각을 고친다 / cancel: 기다리는 요청을 취소한다 */
type NowCtxValue = { reqs: NowReq[]; ask: (x: NowAsk) => Promise<void>; waiting: (id: string) => Promise<boolean>; retarget: (id: string, at: string) => Promise<boolean>; cancel: (id: string) => Promise<void> };
const NowCtx = createContext<NowCtxValue>({ reqs: [], ask: async () => {}, waiting: async () => true, retarget: async () => false, cancel: async () => {} });
function CancelRequest({ id }: { id: string }) {
    const { cancel } = useContext(NowCtx);
    const [busy, setBusy] = useState(false);
    return <Button variant="default" size="xs" radius="xl" disabled={busy} title="PC가 아직 시작하지 않은 요청을 취소합니다"
        onClick={async () => { setBusy(true); await cancel(id); setBusy(false); }}>요청 취소</Button>;
}
function NowButton({ ask: payload, label, disabled, why }: { ask: NowAsk; label: string; disabled?: boolean; why?: string }) {
    const { reqs, ask } = useContext(NowCtx);
    const [busy, setBusy] = useState(false);
    const last = reqs.find(q => q.kind === payload.kind && (payload.kind === "make" ? q.raw_post_id === payload.raw_post_id : q.queue_id === payload.queue_id));
    if (last && (last.status === "pending" || last.status === "running"))
        return <>
            <Pill tone="ok" title={`요청 ${fmtAt(last.requested_at)}${last.started_at ? ` · 시작 ${fmtAt(last.started_at)}` : ""}`}>{last.status === "pending" ? `${label} 요청함 · 10분 안에 PC가 시작` : `${label} 처리 중`}</Pill>
            {last.status === "pending" && payload.kind === "schedule" && <CancelRequest id={last.id} />}
        </>;
    const failed = last?.status === "failed";
    return (
        <Button variant={payload.kind === "make" ? "light" : "filled"} size="xs" radius="xl" disabled={busy || disabled} title={failed ? `지난 요청이 끝나지 못했습니다: ${last?.result || ""}` : why}
            onClick={async () => { setBusy(true); await ask(payload); setBusy(false); }}>
            {failed ? `다시 ${label}` : label}
        </Button>
    );
}

/** 운영자 메모(처리한 세션이 «→ [처리됨 …]»을 덧붙인다) */
function MemoBox({ r, run, busy }: { r: QRow; run: (ids: { id: string; patch: Partial<QRow> }[], done?: string) => Promise<boolean>; busy: boolean }) {
    const [note, setNote] = useState(r.note || "");
    return (
        <div className="flex items-center gap-1.5">
            <input value={note} onChange={e => setNote(e.currentTarget.value)} placeholder="메모" aria-label="운영자 메모"
                className="h-8 min-w-0 flex-1 rounded-[8px] border border-line bg-card px-2 text-[16px] text-ink sm:text-[13px]" />
            {note !== (r.note || "") && <Button variant="default" size="xs" radius="xl" disabled={busy} onClick={() => run([{ id: r.id, patch: { note: note.trim() || null } }], "메모를 저장했습니다")}>저장</Button>}
            {note === (r.note || "") && !!r.note?.trim() && <MemoNowButton queueId={r.id} eventId={r.event_id} title={r.title} disabled={busy} />}
        </div>
    );
}

/** 카드의 사실 한 줄(허락·근거) */
const fact = "text-[13px] leading-relaxed text-ink [overflow-wrap:anywhere]";

type CardProps = { r: QRow; ev?: EvRow; rows: QRow[]; warnRows: QRow[]; today: string; act: Act; canMove?: boolean; consent?: Consent; origin: string | null; onOpen: () => void };

function cardBits(r: QRow, ev: EvRow | undefined, warnRows: QRow[], today: string) {
    const start = ymd(ev?.event_date_start) || ymd(r.event_start), end = ymd(ev?.event_date_end) || ymd(r.event_end);
    const left = remain(start, end, today);
    // 승인 전에는 날짜를 정하지 않으므로 날짜에 관한 경고(지난 날·그날 건수·행사 끝난 뒤)는 보이지 않는다
    const warns = warningsOf(r, warnRows, ev, today).filter(w => r.status !== "queued" || w.code === "same_source" || w.code === "no_consent");
    const skip = r.status === "skipped" || r.status === "hold" ? skipText(r, warnRows, today) : "";
    const lastPost = r.kind === "feed" ? lastFeedPost(warnRows, r.source_account, r.id) : null;
    return { start, end, left, warns, skip, lastPost };
}

function QueueCard({ r, ev, rows, warnRows, today, act, consent, origin, onOpen }: CardProps) {
    const { busy, run, dateBox, buttons, rejectBox, timeNow } = useRowActions(r, rows, act, today);
    const { start, end, left, warns, skip } = cardBits(r, ev, warnRows, today);
    const line = cardLine({ ...r, planned_time: timeNow }, today);
    return (
        <AdminEventCard thumb={r.card_urls?.[0] || ev?.poster_image_url} title={r.title || ev?.title || "(제목 없음)"} onOpen={onOpen} openLabel="자세히 · 캡션"
            dates={periodText(start, end)} place={[r.region || ev?.region, r.venue || ev?.venue].filter(Boolean).join(" · ")}
            head={<>
                <Pill tone={stageTone(r)}>{stageShort(r)}</Pill>
                <span className="text-[13px] font-bold text-ink">{r.kind === "feed" ? "피드" : "스토리"}{r.slot && r.status === "approved" && r.planned_date ? ` · ${md(r.planned_date)} ${r.slot}번째` : ""}</span>
                {r.source_account && <span className="min-w-0 break-all text-[13px]"><IgHandle handle={r.source_account} /></span>}
                {r.consent_type && <Pill tone={r.consent_type === "standing" ? "ok" : "plain"}>{CONSENT_LABEL[r.consent_type]}</Pill>}
                {r.scale && <Pill>{scaleText(r.scale)}</Pill>}
                {left && <Pill tone={left.urgent ? "warn" : "plain"}>{left.text}</Pill>}
            </>}
            reason={skip ? { label: r.status === "skipped" ? "건너뛴 이유" : "보류 이유", text: skip, tone: "red" } : undefined}
            status={<>
                {line && <p className="text-[13px] font-semibold text-warn">{line}</p>}
                {consentLine(consent) && <p className={fact}>허락 {consentLine(consent)}{r.consent_basis ? ` · 근거 ${r.consent_basis}` : ""}</p>}
                {!consentLine(consent) && r.consent_basis && <p className={fact}>근거 {r.consent_basis}</p>}
                {warns.map(w => <p key={w.code} className="text-[13px] font-semibold text-warn">⚠ {w.text}</p>)}
            </>}
            extra={dateBox || undefined}
            body={r.why || undefined}
            originalUrl={origin}
            actions={buttons}
            note={<>
                {rejectBox}
                <MemoBox r={r} run={run} busy={busy} />
            </>}
        />
    );
}

/** ② 허락 받음·카드 아직 카드의 단추(운영자 2026-12-08 «버튼은 카드뉴스 제작, 승인 등으로 버튼도 있어야지. 아무 버튼이 없으면 어떻게 결정하라고»).
 *  카드는 PC(make_insta_cards.py)가 만든다 — 화면은 요청을 적고(raw_posts.content.insta_make·insta_skip) PC 다음 회차(10:00·16:00)가 읽는다.
 *  빼기 → 단추 → 앱에 공개 승인(앱에 아직 없을 때) → 카드뉴스 제작(맨 오른쪽) */
function NoCardActions({ raw, ev, onDone }: { raw: AskedRaw; ev?: EvRow; onDone: (msg: string) => void }) {
    const { email } = useAdmin();
    const [busy, setBusy] = useState(false);
    const patch = async (change: (c: Record<string, unknown>) => void, done: string) => {
        setBusy(true);
        const { data: cur, error: readErr } = await supabase.from("raw_posts").select("status,content").eq("id", raw.id).maybeSingle();
        if (readErr || !cur) { setBusy(false); onDone(`바꾸지 못했습니다: ${readErr?.message || "글이 없습니다"}`); return false; }
        const c = { ...((cur.content || {}) as Record<string, unknown>) };
        change(c);
        const { data, error } = await supabase.from("raw_posts").update({ content: c }).eq("id", raw.id).eq("status", cur.status).select("id");
        setBusy(false);
        if (error || !data?.length) { onDone(`바꾸지 못했습니다: ${error?.message || "그사이 상태가 바뀌었습니다"}`); return false; }
        onDone(done);
        return true;
    };
    const stamp = () => ({ at: new Date().toISOString(), by: email || undefined });
    const published = ev?.status === "PUBLISHED";
    const approve = async () => {
        if (!window.confirm(`«${ev?.title || raw.title || "제목 없음"}»을(를) 피카 앱에 공개 승인할까요?\n\n허락받은 글입니다. 바로 날짜·중복·포스터를 확인해 공개합니다.`)) return;
        const ok = await patch(c => { c.publish_approved_at = new Date().toISOString(); c.publish_approved_by = email || undefined; c.consent_confirmed_by_admin = stamp(); }, "공개 승인했습니다");
        if (!ok) return;
        setBusy(true);
        let result = "";
        try { result = publishSummary(await publishNow([raw.id])); }
        catch (e) { result = `승인은 저장했지만 바로 공개하지 못했습니다(${e instanceof Error ? e.message : e}). 다음 정기 실행이 확인합니다.`; }
        setBusy(false);
        onDone(`공개 승인했습니다 — ${result}`);
    };
    return (<>
        <Button variant="default" size="xs" radius="xl" disabled={busy} leftSection={<XCircle size={14} />}
            onClick={() => { if (window.confirm("이 행사는 인스타 카드를 만들지 않을까요?\n\n«고를 것»에서 빠지고 PC 회차도 카드를 만들지 않습니다. 공개 판단 카드의 «인스타 대기열로»로 다시 넘길 수 있습니다.")) patch(c => { c.insta_skip = stamp(); delete c.insta_make; delete c.insta_pick; }, "«고를 것»에서 뺐습니다 — 카드를 만들지 않습니다"); }}>빼기</Button>
        {!published && raw.status === "REVIEW" && (
            <Button variant="light" size="xs" radius="xl" disabled={busy} onClick={approve} leftSection={<CheckCircle size={14} />}>앱에 공개 승인</Button>
        )}
        {raw.make?.at
            ? <Button variant="default" size="xs" radius="xl" disabled={busy} title="다시 누르면 요청을 취소합니다" onClick={() => patch(c => { delete c.insta_make; }, "카드뉴스 제작 요청을 취소했습니다")} leftSection={<InstagramIcon size={14} />}>
                제작 요청함 {fmtAt(raw.make.at || null)} · 취소
            </Button>
            : <Button size="xs" radius="xl" disabled={busy || !published} title={published ? "다음 PC 인스타 회차(10:00·16:00)가 이 행사 카드를 먼저 만들어 «올라갈 것»에 넣습니다(제작 요청이 곧 승인)" : "앱에 공개된 뒤에 카드를 만들 수 있습니다 — 먼저 «앱에 공개 승인»"}
                onClick={() => patch(c => { c.insta_make = stamp(); }, "카드뉴스 제작을 요청했습니다 — 다음 PC 인스타 회차(10:00·16:00)가 먼저 만들어 «올라갈 것»에 넣습니다")} leftSection={<InstagramIcon size={14} />}>
                카드뉴스 제작
            </Button>}
        <NowButton ask={{ kind: "make", raw_post_id: raw.id, event_id: ev?.id, title: ev?.title || raw.title }} label="지금 제작" disabled={busy || !published}
            why={published ? "10분 안에 PC가 Claude로 이 행사 카드를 만들어 «올라갈 것»에 넣습니다" : "앱에 공개된 뒤에 카드를 만들 수 있습니다"} />
    </>);
}

/** «카드 아직» 행사 카드 — 승인 기다림·올라갈 것 카드(QueueCard)와 같은 틀·같은 머리 배지로, 누르면 자세히 보기
 *  (운영자 2026-12-16 «카드들 보여지는 것을 같게 만들라니까», «고를것은 카드로 클릭이 왜 안돼») */
function noCardBits({ raw, ev }: NoCard, today: string) {
    const s = ymd(ev?.event_date_start), e = ymd(ev?.event_date_end) || ymd(raw.dend);
    const stage = raw.make?.at ? `카드뉴스 제작 요청함 · ${fmtAt(raw.make.at || null)}` : raw.pick ? "운영자가 넘김 · 카드 아직" : "허락 받음 · 카드 아직";
    const line = ev ? (ev.status === "PUBLISHED" ? (raw.make?.at ? "공개됨 · 다음 PC 인스타 회차(10:00·16:00)가 먼저 카드를 만들어 «올라갈 것»에 넣습니다" : "공개됨 · 다음 PC 정기 회차가 카드를 만듭니다(«카드뉴스 제작»을 누르면 먼저)") : `앱에서 ${ev.status === "HIDDEN" ? "숨긴" : "아직 공개하지 않은"} 행사 — 카드를 만들 수 없습니다`) : `앱에 아직 공개 전${raw.reason ? ` — ${reasonText(raw.reason).replace(/ \([a-z_]+\)$/, "")}` : ""} · «앱에 공개 승인»을 눌러야 카드를 만들 수 있습니다`;
    return { s, e, left: remain(s, e, today), stage, line, temp: raw.consent?.status === "yes" || !!raw.consent?.at };
}
function NoCardHead({ nc, left, stage, temp }: { nc: NoCard; left: ReturnType<typeof remain>; stage: string; temp: boolean }) {
    const { raw } = nc;
    return (<>
        <Pill tone={raw.make?.at ? "ok" : "warn"}>{stage}</Pill>
        <span className="text-[13px] font-bold text-ink">피드</span>
        {raw.consent?.account && <span className="min-w-0 break-all text-[13px]"><IgHandle handle={raw.consent.account} /></span>}
        {temp && <Pill>{CONSENT_LABEL.temporary}</Pill>}
        {left && <Pill tone={left.urgent ? "warn" : "plain"}>{left.text}</Pill>}
    </>);
}
// 포스터: 앱에 공개된 행사의 포스터, 아직 공개 전이면 대기함 글에 저장해 둔 그림(raw_posts.image_urls)
// (운영자 2026-12-22 «공개판단에서 인스타 대기열로 넘어왔는데 포스터가 왜 안보여?» — 공개 전 글은 행사 줄이 없어 빈 칸이었다)
const posterOf = ({ raw, ev }: NoCard): string | null => ev?.poster_image_url || raw.image_urls?.[0] || null;
function NoCardCard({ nc, today, onOpen, onDone }: { nc: NoCard; today: string; onOpen: () => void; onDone: (m: string) => void }) {
    const { raw, ev } = nc;
    const { s, e, left, stage, line, temp } = noCardBits(nc, today);
    return (
        <AdminEventCard thumb={posterOf(nc)} title={ev?.title || raw.title || "(제목 없음)"} onOpen={onOpen} openLabel="자세히"
            dates={periodText(s, e)} place={[ev?.region, ev?.venue].filter(Boolean).join(" · ")}
            head={<NoCardHead nc={nc} left={left} stage={stage} temp={temp} />}
            status={<>
                <p className={`text-[13px] font-semibold leading-relaxed ${ev?.status === "PUBLISHED" ? "text-ink-soft" : "text-warn"}`}>{line}</p>
                {raw.pick
                    ? <p className={fact}>운영자가 공개 판단에서 넘김 {fmtAt(raw.pick.at || null)}{raw.pick.by ? ` · ${who(raw.pick.by)}` : ""}</p>
                    : <p className={fact}>허락 {consentLine(raw.consent) || "—"}</p>}
            </>}
            originalUrl={raw.source_url || ev?.insta_post_url || ev?.original_url}
            actions={<NoCardActions raw={raw} ev={ev} onDone={onDone} />}
            note={<CardNote postId={raw.id} content={{ admin_notes: raw.notes }} title={raw.title} />} />
    );
}
function NoCardDetail({ nc, today, onClose, onDone }: { nc: NoCard; today: string; onClose: () => void; onDone: (m: string) => void }) {
    const { raw, ev } = nc;
    const { s, e, left, stage, line, temp } = noCardBits(nc, today);
    const origin = raw.source_url || ev?.insta_post_url || ev?.original_url || null;
    const label = "text-[12px] font-semibold text-ink-soft";
    return (
        <div className="grid gap-4 md:grid-cols-[minmax(0,300px)_minmax(0,1fr)]">
            <div>
                <Slides urls={posterOf(nc) ? [posterOf(nc)!] : []} />
                <OriginLink origin={origin} />
            </div>
            <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5"><NoCardHead nc={nc} left={null} stage={stage} temp={temp} /></div>
                <h2 className="mt-1 text-[19px] font-bold leading-snug text-ink" style={{ wordBreak: "break-word" }}>{ev?.title || raw.title || "(제목 없음)"}</h2>
                <p className="mt-1 text-[14px] text-ink">{periodText(s, e)} · {[ev?.region, ev?.venue].filter(Boolean).join(" · ") || "장소 없음"}{left ? ` · ${left.text}` : ""}</p>
                <Inset className="mt-3 py-3">
                    <p className={label}>지금 단계</p>
                    <p className="text-[15px] font-bold text-ink">{line}</p>
                    <p className="mt-1 text-[13px] text-ink-soft">카드가 만들어지면 «올라갈 것»에서 올릴 날·시각을 정합니다.</p>
                </Inset>
                <div className="mt-3 flex flex-wrap gap-2"><NoCardActions raw={raw} ev={ev} onDone={(m) => { onDone(m); onClose(); }} /></div>
                <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13.5px] leading-snug">
                    <dt className="text-ink-soft">출처</dt><dd className="break-words text-ink">{raw.consent?.account ? <IgHandle handle={raw.consent.account} /> : "—"}</dd>
                    <dt className="text-ink-soft">허락</dt><dd className="break-words text-ink">{raw.pick ? `운영자가 넘김 ${fmtAt(raw.pick.at || null)}` : consentLine(raw.consent) || "—"}</dd>
                </dl>
                <section className="mt-4" aria-label="운영자 메모">
                    <p className={label}>운영자 메모</p>
                    <div className="mt-1"><CardNote postId={raw.id} content={{ admin_notes: raw.notes }} title={raw.title} /></div>
                </section>
                <div className="mt-4 flex justify-end"><Button variant="subtle" color="gray" size="xs" onClick={onClose}>닫기</Button></div>
            </div>
        </div>
    );
}

/** 창 왼쪽, 그림 아래의 원문 단추 */
function OriginLink({ origin }: { origin: string | null }) {
    if (!origin) return <Inset className="mt-3">원문 주소 기록이 없습니다.</Inset>;
    const isInsta = /instagram\.com/.test(origin);
    return (
        <Button component="a" href={origin} target="_blank" rel="noopener noreferrer" variant="default" size="md" radius="xl" fullWidth mt="sm" leftSection={isInsta ? <InstagramIcon size={18} /> : <ExternalLink size={16} aria-hidden />}>
            {isInsta ? "인스타그램에서 원문 열기" : "원문 페이지 열기"}
        </Button>
    );
}

/** 카드 그림 크게: 앞뒤 단추로 넘긴다 */
function Slides({ urls }: { urls: string[] }) {
    const [i, setI] = useState(0);
    if (!urls.length) return <div className="flex aspect-[4/5] w-full items-center justify-center rounded-[12px] bg-soft text-[13px] text-ink-soft">카드 그림 없음</div>;
    const k = Math.min(i, urls.length - 1);
    const nav = "absolute top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-full bg-card/90 text-ink shadow-[0_1px_4px_rgba(30,26,21,.2)] disabled:opacity-30";
    return (
        <div className="relative overflow-hidden rounded-[12px] bg-soft">
            {/* eslint-disable-next-line @next/next/no-img-element -- 저장소의 카드 그림을 그대로 보여 준다(관리자만 보는 창) */}
            <img src={urls[k]} alt={`카드 ${k + 1}/${urls.length}장`} className="aspect-[4/5] w-full object-contain" />
            <button type="button" className={`${nav} left-2`} disabled={k === 0} onClick={() => setI(k - 1)} aria-label="앞 장"><ChevronLeft size={18} /></button>
            <button type="button" className={`${nav} right-2`} disabled={k === urls.length - 1} onClick={() => setI(k + 1)} aria-label="다음 장"><ChevronRight size={18} /></button>
            <span className="pica-num absolute bottom-2 right-2 rounded-full bg-card/90 px-2 py-0.5 text-[12px] font-bold text-ink">{k + 1}/{urls.length}</span>
        </div>
    );
}

function QueueDetail({ r, ev, rows, warnRows, today, act, consent, origin, onClose }: Omit<CardProps, "onOpen" | "canMove"> & { onClose: () => void }) {
    const { busy, run, dateBox, buttons, rejectBox, timeNow } = useRowActions(r, rows, act, today);
    const { start, end, left, warns, skip, lastPost } = cardBits(r, ev, warnRows, today);
    const editable = PENDING.includes(r.status) || r.status === "hold" || r.status === "skipped";
    const [caption, setCaption] = useState(r.caption || "");
    const label = "text-[12px] font-semibold text-ink-soft";
    const dl: [string, ReactNode][] = [
        ["출처", <>{r.source_account ? <IgHandle handle={r.source_account} /> : "—"}{r.kind === "feed" && r.source_account ? <span className="text-ink-soft"> · 마지막 피드 {lastPost ? md(lastPost) : "기록 없음"}</span> : null}</>],
        ...(r.origin ? [["행사 출처", r.origin] as [string, ReactNode]] : []),
        ["근거", r.consent_basis || "—"],
        ...(consentLine(consent) ? [["허락", consentLine(consent)] as [string, ReactNode]] : []),
        ...(r.why ? [["한 줄", r.why] as [string, ReactNode]] : []),
        ...(r.posted_url ? [["게시", <a key="p" href={r.posted_url} target="_blank" rel="noopener noreferrer" className="text-accent underline underline-offset-2">{fmtAt(r.posted_at) || "게시물"}</a>] as [string, ReactNode]] : []),
    ];
    return (
        <div className="grid gap-4 md:grid-cols-[minmax(0,300px)_minmax(0,1fr)]">
            <div>
                <Slides urls={r.card_urls || []} />
                <OriginLink origin={origin} />
                {origin && <p className="mt-2 break-all text-[11.5px] leading-[1.5] text-ink-soft">{origin}</p>}
            </div>
            <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-1.5">
                    <Pill tone={stageTone(r)}>{stageShort(r)}</Pill>
                    <span className="text-[12.5px] font-semibold text-ink-soft">{r.kind === "feed" ? "피드" : "스토리"}{r.assigned_by !== "auto" && r.status !== "posted" ? ` · ${who(r.assigned_by)}이(가) 고침` : ""}</span>
                </p>
                <h2 className="mt-1 text-[19px] font-bold leading-snug text-ink" style={{ wordBreak: "break-word" }}>{r.title || ev?.title || "(제목 없음)"}</h2>
                <p className="mt-1 text-[14px] text-ink">{periodText(start, end)} · {[r.region || ev?.region, r.venue || ev?.venue].filter(Boolean).join(" · ") || "장소 없음"}{left ? ` · ${left.text}` : ""}</p>

                <Inset className="mt-3 py-3">
                    <p className={label}>지금 단계</p>
                    <p className="text-[15px] font-bold text-ink">{stageLine({ ...r, planned_time: timeNow }, today)}</p>
                    {skip && <p className="mt-1 text-[13.5px] leading-relaxed text-bad">{skip}</p>}
                    {warns.map(w => <p key={w.code} className="mt-1 text-[13.5px] font-semibold leading-relaxed text-warn">⚠ {w.text}</p>)}
                    {r.created_by === BACKFILL && <p className="mt-1 text-ink-soft">대기열을 만들기 전(12/5 이전)에 올린 게시 기록을 옮긴 줄입니다.</p>}
                </Inset>

                {dateBox && <div className="mt-3">{dateBox}</div>}
                <div className="mt-3"><ActionBar originalUrl={origin} actions={buttons} /></div>
                {rejectBox && <div className="mt-2">{rejectBox}</div>}

                <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13.5px] leading-snug">
                    {dl.map(([k, v]) => <Fragment key={k}><dt className="text-ink-soft">{k}</dt><dd className="break-words text-ink">{v}</dd></Fragment>)}
                </dl>

                <section className="mt-4" aria-label="캡션">
                    <p className={label}>캡션 {editable ? "— 고친 뒤 저장하면 PC 자동 배정이 다시 덮어쓰지 않습니다" : ""}</p>
                    <textarea value={caption} onChange={e => setCaption(e.currentTarget.value)} readOnly={!editable} rows={Math.min(16, Math.max(5, caption.split("\n").length + 1))} aria-label="캡션"
                        className="mt-1 w-full rounded-[10px] border border-line bg-paper px-3 py-2 text-[13.5px] leading-relaxed text-ink" />
                    {(r.mentions?.length ?? 0) > 0 && <p className="text-[12px] text-ink-soft">태그 {r.mentions!.join(" ")}</p>}
                    {editable && (
                        <div className="mt-1 flex items-center gap-2">
                            <span className="text-[12px] text-ink-soft">{caption.length}자</span>
                            <Button size="xs" radius="xl" ml="auto" disabled={busy || caption === (r.caption || "") || !caption.trim()} onClick={() => run([{ id: r.id, patch: { caption } }], "캡션을 저장했습니다")}>캡션 저장</Button>
                        </div>
                    )}
                </section>

                <section className="mt-4" aria-label="운영자 메모">
                    <p className={label}>운영자 메모</p>
                    <div className="mt-1"><MemoBox r={r} run={run} busy={busy} /></div>
                    <p className="mt-1 text-[11.5px] text-ink-soft">마지막으로 고친 때 {fmtAt(r.updated_at)}{r.updated_by ? ` · ${who(r.updated_by)}` : ""}</p>
                </section>
                <div className="mt-4 flex justify-end"><Button variant="subtle" color="gray" size="xs" onClick={onClose}>닫기</Button></div>
            </div>
        </div>
    );
}

/** «쓰는 법» — 화면에 늘 펼쳐 두던 풀이와 탭마다의 풀이를 여기 모았다(2026-12-24) */
const HELP = (
    <div className="grid gap-2.5">
        <p>카드는 «고를 것» → «올라갈 것» → «게시함» 순서로 넘어갑니다. <b className="text-ink">운영자가 할 일은 «고를 것»에서 인스타에 올릴지 정해 «승인»이나 «카드뉴스 제작»을 누르는 것</b>이고(제작 요청한 카드는 만들어지면 바로 «올라갈 것»), 그다음 «올라갈 것»에서 날짜·시각을 정하고 <b className="text-ink">«예약 등록하기»나 «예약 한꺼번에 등록»을 눌러야 올라갑니다</b>(승인만 한 카드는 PC가 예약하지 않습니다).</p>
        <p>시각은 −/+ 한 시간 단위(24시간제, 기본 11:00)이고, 그 시각으로 Business Suite 예약 게시가 걸립니다. 날짜·순서·캡션을 바꾸거나 보류·반려한 카드는 PC 자동 배정이 다시 건드리지 않습니다. 카드를 누르면 카드 그림·캡션을 크게 봅니다.</p>
        <p><b className="text-ink">고를 것</b> — 인스타에 올릴지 정하는 곳입니다. 날짜·시각은 여기서 정하지 않습니다. 카드가 있으면 «승인», 카드가 아직 없으면 «카드뉴스 제작»을 누릅니다(제작 요청이 곧 승인). 누르지 않은 행사도 PC 정기 회차가 카드를 만들어 여기 «승인 기다림»으로 넣습니다. 카드 없는 행사는 피카 앱에 공개돼 있어야 만들 수 있습니다.</p>
        <p><b className="text-ink">올라갈 것</b> — 승인한 카드를 올라갈 날·시각 순으로 보입니다. «예약 등록하기»를 누르면 10분 안에 PC가 그 시각으로 Meta Business Suite 예약을 걸고, 걸면 «예약 완료 · 시각»으로 바뀝니다. 예약 완료된 카드의 시각은 «예약 수정»으로 바꿉니다(10분 안에 PC가 Business Suite 예약 시각을 바꿉니다). 요청한 뒤에도 PC가 시작하기 전까지는 날짜·시각을 다시 고치거나 «요청 취소»를 누를 수 있습니다. 예약 시각이 지난 카드(«게시함»에 있습니다)도 «예약 수정»으로 새 시각을 정할 수 있습니다 — PC가 실제로 올라갔는지 먼저 확인하고, 이미 올라갔으면 주소만 채웁니다. 이미 걸린 예약 취소는 Business Suite «콘텐츠 › 예약됨»에서 합니다. 예약 전 카드는 «승인 취소»로 되돌릴 수 있습니다. 하루에 피드 {FEED_CAP}건 · 스토리 {STORY_CAP}건, 같은 출처 피드는 7일에 1건입니다.</p>
        <p><b className="text-ink">게시함</b> — «게시물 보기»를 누르면 실제 게시물이 열립니다.</p>
        <p><b className="text-ink">보류 · 건너뜀</b> — 운영자가 보류했거나 게시 단계가 올리지 못한 카드입니다. 승인하면 «올라갈 것»으로 가고, 거기서 날짜·시각을 정합니다.</p>
    </div>
);

export default function InstaQueuePage() {
    const { email } = useAdmin();
    const today = todayKST();
    const [rows, setRows] = useState<QRow[] | null>(null);
    const [past, setPast] = useState<QRow[]>([]);
    const [all, setAll] = useState<QRow[]>([]);
    const [postedMax, setPostedMax] = useState(POSTED_PAGE);   // 게시함 목록에서 읽을 줄 수(«이전 게시물 더 보기»로 늘린다)
    const [postedTotal, setPostedTotal] = useState(0);         // DB 의 posted 전체 건수(예약 완료 포함)
    const [fConsent, setFConsent] = useState<"" | ConsentType>("");
    const [fRegion, setFRegion] = useState("");
    const [byEvent, setByEvent] = useState(false);   // «올라갈 것»을 행사 날짜로 묶어 보기(운영자 2026-12-21 «행사일시로 배치 버튼»)
    const [events, setEvents] = useState<Record<string, EvRow>>({});
    const [consents, setConsents] = useState<Record<string, Consent>>({}); // raw_post_id → 허락 기록
    const [rawUrls, setRawUrls] = useState<Record<string, string>>({});    // raw_post_id → 원 게시물 주소
    const [noCard, setNoCard] = useState<NoCard[]>([]);
    const [err, setErr] = useState("");
    const [partErr, setPartErr] = useState("");      // 곁들여 읽는 표(허락·행사·PC 요청)를 읽지 못한 것
    const [reqErr, setReqErr] = useState("");
    // 처리 결과는 화면 아래 알림으로(창이 열려 있어도 보인다). 4초에 읽기 긴 글은 «올라갈 것» 단추 줄 아래에도 남긴다
    const notice = useNotice();
    const [msg, setLongMsg] = useState("");
    const setMsg = useCallback((m: string) => {
        const t = m.replace(/\s*\n+\s*/g, " ");
        const bad = BAD_MSG.test(t);   // 실패는 닫을 때까지 알림에 남는다
        setLongMsg(!bad && t.length > 60 ? t : "");
        if (bad) notice.bad(t); else notice.ok(t);
    }, [notice]);
    const [detailId, setDetailId] = useState<string | null>(null);
    const [noCardId, setNoCardId] = useState<string | null>(null);   // «카드 아직» 행사 자세히 보기(운영자 2026-12-16 «고를것은 카드로 클릭이 왜 안돼»)
    const [nowReqs, setNowReqs] = useState<NowReq[]>([]);

    const load = useCallback(async () => {
        // 지금 요청(최근 3일) — 읽지 못하면 «요청함» 표시가 빠질 수 있다고 알린다
        void supabase.from("insta_now_requests").select("id,kind,raw_post_id,event_id,queue_id,status,requested_at,started_at,done_at,result,target_at")
            .gte("requested_at", new Date(Date.now() - 3 * 864e5).toISOString()).order("requested_at", { ascending: false })
            .then(({ data, error }) => { setReqErr(error ? error.message : ""); if (!error) setNowReqs((data || []) as NowReq[]); });
        const [live, done, inQueue, asked] = await Promise.all([
            supabase.from("insta_queue").select(COLS).in("status", ["queued", "approved", "hold", "skipped", "posted"]).or(`status.neq.posted,planned_date.gte.${today}`),
            // 목록은 최근 것만 읽고(전송량) 건수는 count 로 전체를 받는다 — 읽은 줄만 세어 «게시함»이 75건에서 멈춰 있었다(운영자 2026-12-21).
            // 건너뜀은 posted_at 이 없어 맨 뒤로 밀려 잘리므로 위 줄에서 읽는다
            supabase.from("insta_queue").select(COLS, { count: "exact" }).eq("status", "posted").order("posted_at", { ascending: false, nullsFirst: false }).limit(postedMax),
            supabase.from("insta_queue").select("event_id"),
            // 허락(DM·댓글 yes)을 받은 글 — 아직 카드가 없는 것을 위에 보이려고(운영자 2026-12-05 «동의를 받았는데, 아직 콘텐츠가 만들어지지 않은것»)
            supabase.from("raw_posts").select("id,status,source_url,image_urls,consent:content->consent_ask,title:content->>title,reason:content->>review_reason,dend:content->ai_suggestion->>date_end,notes:content->admin_notes,pick:content->insta_pick,make:content->insta_make,skip:content->insta_skip")
                // 허락받은 글 + 공개 판단에서 «인스타 대기열로» 넘긴 글(content.insta_pick, 운영자 2026-12-07)
                .or("content->consent_ask->>status.eq.yes,content->insta_pick.not.is.null").not("status", "in", "(REJECTED,DUPLICATE,EXPIRED)"),
        ]);
        const e = live.error || done.error;
        if (e) { setErr(/insta_queue/.test(e.message) && /exist|find/.test(e.message) ? "대기열 자료가 아직 만들어지지 않았습니다. 준비가 끝나면 보입니다." : `대기열을 읽지 못했습니다: ${e.message}`); setRows([]); return; }
        const allRows = [...(live.data || []), ...(done.data || [])] as QRow[];
        const askedRows = (asked.data || []) as unknown as AskedRaw[];
        const ids = [...new Set(allRows.map(r => r.event_id).filter(Boolean))] as string[];
        const evs: Record<string, EvRow> = {};
        const EV = "id,title,event_date_start,event_date_end,region,venue,raw_post_id,status,poster_image_url,original_url,insta_post_url";
        const [byId, byRaw] = await Promise.all([
            ids.length ? supabase.from("events").select(EV).in("id", ids) : Promise.resolve({ data: [] }),
            askedRows.length ? supabase.from("events").select(EV).in("raw_post_id", askedRows.map(a => a.id)) : Promise.resolve({ data: [] }),
        ]);
        const part = asked.error || inQueue.error || ("error" in byId && byId.error) || ("error" in byRaw && byRaw.error);
        setPartErr(part ? part.message : "");
        for (const x of [...((byId.data || []) as EvRow[]), ...((byRaw.data || []) as EvRow[])]) evs[x.id] = x;
        setEvents(evs);
        // 허락 시각·원 게시물 주소: 행사의 raw_post_id → raw_posts
        const rawIds = [...new Set(Object.values(evs).map(x => x.raw_post_id).filter(Boolean))] as string[];
        const cons: Record<string, Consent> = {}, urls: Record<string, string> = {};
        for (const a of askedRows) { if (a.consent) cons[a.id] = a.consent; if (a.source_url) urls[a.id] = a.source_url; }
        const missing = rawIds.filter(id => !cons[id] || !urls[id]);
        for (let i = 0; i < missing.length; i += 200) {
            const { data } = await supabase.from("raw_posts").select("id,source_url,consent:content->consent_ask").in("id", missing.slice(i, i + 200));
            for (const x of (data || []) as unknown as { id: string; source_url: string | null; consent: Consent | null }[]) {
                if (x.consent && !cons[x.id]) cons[x.id] = x.consent;
                if (x.source_url) urls[x.id] = x.source_url;
            }
        }
        setConsents(cons); setRawUrls(urls);
        // 허락은 받았는데 대기열(카드)에 아직 없는 것
        const queued = new Set(((inQueue.data || []) as { event_id: string | null }[]).map(x => x.event_id).filter(Boolean));
        const evByRaw = new Map(((byRaw.data || []) as EvRow[]).map(x => [x.raw_post_id, x]));
        const nc: NoCard[] = [];
        for (const a of askedRows) {
            const ev = evByRaw.get(a.id);
            if (ev && queued.has(ev.id)) continue;
            if (a.skip?.at) continue;   // ②에서 «빼기»한 글(content.insta_skip)
            const end = ymd(ev?.event_date_end) || ymd(ev?.event_date_start) || ymd(a.dend);
            if (end && end < today) continue;
            nc.push({ raw: a, ev });
        }
        nc.sort((x, y) => (ymd(x.ev?.event_date_end) || ymd(x.raw.dend) || "9999").localeCompare(ymd(y.ev?.event_date_end) || ymd(y.raw.dend) || "9999"));
        setNoCard(nc);
        setErr("");
        setPostedTotal(done.count ?? 0);
        setRows((live.data || []) as QRow[]);
        setAll(allRows);
        // 게시함은 오늘 것까지 모두 맨 뒤 «게시함»에(운영자 2026-12-05 «인스타 업로드 된 것은 뒤쪽으로 순서대로 배치»). 건너뜀은 «보류·건너뜀»에
        const seen = new Set<string>();
        setPast(allRows.filter(r => (r.status === "posted" || r.status === "skipped") && !seen.has(r.id) && seen.add(r.id)));
    }, [today, postedMax]);
    useEffect(() => { (async () => { await load(); })(); }, [load]);

    const act = useCallback<Act>(async (list, done) => {
        if (!list.length) return true;
        const stamp = { assigned_by: email || "운영자", updated_by: email || "운영자", updated_at: new Date().toISOString() };
        for (const { id, patch } of list) {
            const { data, error } = await supabase.from("insta_queue").update({ ...patch, ...stamp }).eq("id", id).select("id");
            if (error || !data?.length) { setMsg(`바꾸지 못했습니다: ${error?.message || "관리자 권한을 확인해 주세요"}`); await load(); return false; }
        }
        setMsg(done || "바꿨습니다");
        await load();
        return true;
    }, [email, load, setMsg]);

    // 단계별 묶음(운영자 2026-12-06 «인스타 업로드 대기열 페이지를 다시 수정해. 어떻게 된 시스템인지 이해가 잘 되지 않아»):
    // 보이는 순서(운영자 2026-12-09 «승인기다림 > 허락받음 카드아직 > 승인함 이 순서대로»): 운영자가 먼저 할 일부터
    // ① 승인 기다림(queued) → ② 허락 받음·카드 아직(카드가 생기면 ①로) → ③ 승인함(approved, «예약 등록하기»를 눌러야 예약) → ④ 게시함. 보류·건너뜀은 따로.
    const groups = useMemo(() => {
        const r = rows || [];
        const schedN = past.filter(isScheduled).length;
        const byDate = (list: QRow[]) => [...list].sort((a, b) => (a.planned_date || "9999").localeCompare(b.planned_date || "9999") || (a.kind === b.kind ? 0 : a.kind === "feed" ? -1 : 1) || (a.planned_time || DEFAULT_TIME).localeCompare(b.planned_time || DEFAULT_TIME) || (a.slot ?? 1e9) - (b.slot ?? 1e9));
        return {
            wait: byDate(r.filter(x => x.status === "queued")),
            ok: byDate(r.filter(x => x.status === "approved")),
            stuck: [...r.filter(x => x.status === "hold"), ...past.filter(x => x.status === "skipped")],
            // ④ 예약 등록 완료: 예약 시각이 아직 안 온 줄 — 올라갈 시각 순(가까운 것부터). 시각이 지나면 ⑤ 게시함으로
            sched: past.filter(isScheduled).sort((a, b) => (a.posted_at || "").localeCompare(b.posted_at || "")),
            posted: postedGroups(past.filter(x => x.status === "posted" && !isScheduled(x))),
            postedN: Math.max(0, postedTotal - schedN),   // 전체 게시 건수(목록에 읽은 것만이 아니라)
        };
    }, [rows, past, postedTotal]);
    // 경고(같은 출처 7일)는 지난날 게시한 줄까지 넣어 센다(12/7: 전날 게시한 같은 출처를 못 보고 승인 → 게시 단계가 건너뜀)
    // 승인 전(queued) 줄은 PC 가 임시로 적어 둔 날이 있을 뿐 날을 차지하지 않는다 — 건수·간격·경고를 셀 때 뺀다
    const warnRows = useMemo(() => { const ids = new Set((rows || []).map(r => r.id)); return [...(rows || []), ...all.filter(x => !ids.has(x.id))].filter(x => x.status !== "queued"); }, [rows, all]);
    const rawOf = (r: QRow) => r.event_id ? events[r.event_id]?.raw_post_id : null;
    const consentOf = (r: QRow) => { const raw = rawOf(r); return raw ? consents[raw] : undefined; };
    const originOf = (r: QRow) => { const raw = rawOf(r); const ev = r.event_id ? events[r.event_id] : undefined; return (raw && rawUrls[raw]) || ev?.insta_post_url || ev?.original_url || null; };
    const [tab, setTab] = useState<"" | "pick" | "ok" | "posted" | "stuck">("");
    const cur = tab || (groups.wait.length || noCard.length ? "pick" : "ok");

    const regions = useMemo(() => [...new Set([...(rows || []).map(r => r.region), ...noCard.map(x => x.ev?.region)].filter(Boolean))].sort() as string[], [rows, noCard]);
    /** 행사 시작·끝: 행사 표의 날짜(고치면 바로 따라온다), 없으면 대기열에 넣을 때 적은 날짜. PC space_feed 와 같은 순서 */
    const spanOf = (r: QRow) => { const ev = r.event_id ? events[r.event_id] : undefined; return { start: ymd(ev?.event_date_start) || ymd(r.event_start), end: ymd(ev?.event_date_end) || ymd(r.event_end) }; };
    const urgencyOf = (r: QRow) => { const { start, end } = spanOf(r); return urgencyKey(start, end, today); };
    // 순서는 행사가 끝나는 날이 빠른 것부터(lib urgencyKey). 거르기는 거르기 칸이 보이는 «고를 것»·«올라갈 것»에만 건다
    const byUrgency = (list: QRow[]) => [...list].sort((a, b) => urgencyOf(a) - urgencyOf(b) || (a.slot ?? 1e9) - (b.slot ?? 1e9));
    const passes = (r: QRow) => (!fConsent || r.consent_type === fConsent) && (!fRegion || r.region === fRegion);
    const waitShown = byUrgency(groups.wait.filter(passes));
    const noCardShown = noCard.filter(x => !fRegion || x.ev?.region === fRegion);
    const noRegion = fRegion ? noCard.filter(x => !x.ev?.region).length : 0;   // 앱 공개 전이라 지역을 모르는 것
    const grid = "grid grid-cols-1 gap-3";
    const NONE = "거른 조건에 맞는 카드가 없습니다.";
    const card = (r: QRow, canMove = false) => <QueueCard key={`${r.id}-${r.updated_at}`} r={r} ev={r.event_id ? events[r.event_id] : undefined} rows={rows || []} warnRows={warnRows}
        today={today} act={act} canMove={canMove} consent={consentOf(r)} origin={originOf(r)} onOpen={() => setDetailId(r.id)} />;
    /** 날짜별 묶음 — 제목에 그날 전체 배정(승인함+게시함) 피드·스토리 수 */
    // 예약 완료 줄은 실제로 올라갈 날(posted_at = 예약 시각), 나머지는 올릴 날
    const dayOf = (x: QRow) => isScheduled(x) ? postedDay(x) : (x.planned_date || "");
    const timeOf = (x: QRow) => isScheduled(x) ? fmtHm(x.posted_at) : (x.planned_time || DEFAULT_TIME).slice(0, 5);
    // 운영자 2026-12-16 «올라갈것에도 게시할것 처럼 날짜별 묶어서»: «올라갈 것»은 «급한 순»과 상관없이 늘 날짜별(게시함과 같이)
    const byDay = (list: QRow[]) => {
        const shown = list.filter(passes)
            .sort((a, b) => (dayOf(a) || "9999").localeCompare(dayOf(b) || "9999") || timeOf(a).localeCompare(timeOf(b)));
        const ds = [...new Set(shown.map(dayOf))], counted = (rows || []).filter(x => x.status !== "queued");
        if (!ds.length) return <Empty>{list.length ? NONE : "올라갈 카드가 없습니다."}</Empty>;
        return ds.map(d => {
            const cards = shown.filter(x => dayOf(x) === d);   // 날짜 옆 건수 = 이 날 아래 보이는 카드 수(운영자 2026-12-25 «날짜 옆에 건수 보여줘»)
            const feed = d ? dayRows(counted, d, "feed").length : 0, story = d ? dayRows(counted, d, "story").length : 0;
            return (
                <section key={d || "none"} aria-label={d ? dayLabel(d, today) : "날짜 없음"}>
                    <SectionHead title={d ? dayLabel(d, today) : "날짜 없음"} n={`${cards.length}건`}
                        sub={d && <span className={`pica-num ${feed > FEED_CAP || story > STORY_CAP ? "font-semibold text-warn" : ""}`}>그날 잡힌 것 피드 {feed}/{FEED_CAP} · 스토리 {story}/{STORY_CAP}</span>} />
                    <div className={grid}>{cards.map(r => card(r, true))}</div>
                </section>
            );
        });
    };
    /** «행사일시로 배치»: 올릴 날 대신 행사 날짜로 묶어 본다(올릴 날·시각은 그대로) */
    const byEventDay = (list: QRow[]) => {
        const shown = list.filter(passes);
        if (!shown.length) return <Empty>{list.length ? NONE : "올라갈 카드가 없습니다."}</Empty>;
        return eventDayGroups(shown, spanOf, today).map(g => {
            const t = g.key === "ongoing" ? "하고 있는 행사 — 끝나는 날 순" : g.key === "ended" ? "끝난 행사" : g.key === "none" ? "행사 날짜 없음" : `행사 ${dayLabel(g.key, today)}`;
            return (
                <section key={g.key} aria-label={t}>
                    <SectionHead title={t} n={g.items.length} />
                    <div className={grid}>{g.items.map(r => card(r, false))}</div>
                </section>
            );
        });
    };
    // 탭 4개(운영자 2026-12-15 «승인함 올라갈것과/예약등록 완료를 탭으로 구분할 필요가 없고, 버튼으로 예약등록이 됐는지 안됐는지만 표시. 그 앞단계도 마찬가지»):
    // 고를 것 = 승인 기다림(카드 있음 → «승인») + 허락 받음·카드 아직(→ «카드뉴스 제작»), 올라갈 것 = 승인함(예약 전) + 예약 완료
    // 탭 아래는 한 문장, 긴 풀이는 «쓰는 법»(HELP)
    const STEPS = [
        { key: "pick", n: groups.wait.length + noCard.length, label: "고를 것", warn: true, d: "올릴지만 정합니다. 날짜·시각은 «올라갈 것»에서 정합니다." },
        { key: "ok", n: groups.ok.length + groups.sched.length, label: "올라갈 것", d: "예약 전 카드는 «예약 등록하기»를 누르세요. 누르기 전에는 예약하지도 올리지도 않습니다." },
        { key: "posted", n: groups.postedN, label: "게시함", d: "인스타에 올라간 것입니다. 최근 날부터, 같은 날은 올린 순서." },
        { key: "stuck", n: groups.stuck.length, label: "보류 · 건너뜀", d: "카드마다 이유와 언제부터 올릴 수 있는지 적혀 있습니다. 승인하면 «올라갈 것»으로 갑니다." },
    ] as { key: "pick" | "ok" | "posted" | "stuck"; n: number; label: string; warn?: boolean; d: string }[];
    const step = STEPS.find(x => x.key === cur)!;
    const detail = detailId ? all.find(r => r.id === detailId) || (rows || []).find(r => r.id === detailId) || null : null;

    const askNow = useCallback(async (x: NowAsk) => {
        const { error } = await supabase.from("insta_now_requests").insert({ ...x, requested_by: email || "운영자" });
        setMsg(error ? `요청하지 못했습니다: ${error.message}` : `${x.kind === "make" ? "지금 제작" : x.kind === "reschedule" ? "예약 수정" : "예약 등록"}을 요청했습니다 — 10분 안에 PC가 시작합니다(PC가 꺼져 있으면 다음 회차가 합니다)`);
        await load();
    }, [email, load, setMsg]);
    // 요청한 뒤 PC 가 시작하기 전(pending)에만 고치거나 취소한다. PC 도 pending 인 줄만 running 으로 바꾸므로 둘이 겹치지 않는다
    const waiting = useCallback(async (id: string) => {
        clearAdminReadCache();   // 1분 전에 읽어 둔 상태가 아니라 지금 상태를 본다
        const { data, error } = await supabase.from("insta_now_requests").select("status").eq("id", id).maybeSingle();
        if (!error && (data?.status === "pending" || data?.status === "cancelled")) return true;
        setMsg(error ? `고치지 못했습니다: ${error.message}` : "PC가 이미 예약을 걸기 시작해 고치지 못했습니다 — 끝나면 «예약 수정»으로 바꿔 주세요");
        await load();
        return false;
    }, [load, setMsg]);
    const changeWaiting = useCallback(async (id: string, patch: Partial<NowReq>, done: string, verb: string) => {
        const { data, error } = await supabase.from("insta_now_requests").update(patch).eq("id", id).eq("status", "pending").select("id");
        const ok = !error && !!data?.length;
        setMsg(error ? `${verb} 못했습니다: ${error.message}` : ok ? done : `PC가 이미 시작해 ${verb} 못했습니다`);
        await load();
        return ok;
    }, [load, setMsg]);
    const retarget = useCallback((id: string, at: string) => changeWaiting(id, { target_at: at }, `요청한 시각을 ${fmtAt(at)}으로 바꿨습니다`, "고치지"), [changeWaiting]);
    const cancel = useCallback(async (id: string) => {
        await changeWaiting(id, { status: "cancelled", done_at: new Date().toISOString(), result: "운영자가 시작 전에 취소함" }, "요청을 취소했습니다", "취소하지");
    }, [changeWaiting]);
    // 요청이 기다리거나 도는 동안은 1분마다 다시 읽어 끝난 것을 보인다(PC 가 바꾼 것을 보려고 관리자 읽기 기억을 비우고 읽는다)
    const nowBusy = nowReqs.some(q => q.status === "pending" || q.status === "running");
    useEffect(() => { if (!nowBusy) return; const t = window.setInterval(() => { clearAdminReadCache(); void load(); }, 60_000); return () => window.clearInterval(t); }, [nowBusy, load]);
    const nowCtx = useMemo(() => ({ reqs: nowReqs, ask: askNow, waiting, retarget, cancel }), [nowReqs, askNow, waiting, retarget, cancel]);
    // 운영자 2026-12-18 «각각이 아닌 한번에 할수 있는 버튼도 만들어(상단에)»: 예약할 수 있는 승인 카드(시각이 20분 넘게 남음)
    // 가운데 예약 요청이 아직 없거나(기다림·처리 중이 아닌) 줄을 한 번에 요청한다. PC 는 기다리는 요청을 한 번에 모아 처리한다.
    const schedTargets = useMemo(() => (groups.ok || []).filter(r => !timeLate(r.planned_date || today, r.planned_time, today)
        && !nowReqs.some(q => q.kind === "schedule" && q.queue_id === r.id && (q.status === "pending" || q.status === "running"))), [groups.ok, nowReqs, today]);
    const schedWaiting = nowReqs.filter(q => q.kind === "schedule" && (q.status === "pending" || q.status === "running")).length;
    const [bulkBusy, setBulkBusy] = useState(false);
    const askScheduleAll = useCallback(async () => {
        if (!schedTargets.length) return;
        setBulkBusy(true);
        const { error } = await supabase.from("insta_now_requests").insert(schedTargets.map(r => ({
            kind: "schedule", queue_id: r.id, event_id: r.event_id, title: r.title, requested_by: email || "운영자" })));
        setMsg(error ? `요청하지 못했습니다: ${error.message}` : `예약 등록 ${schedTargets.length}건을 한 번에 요청했습니다 — 10분 안에 PC가 시작합니다(PC가 꺼져 있으면 다음 회차가 합니다)`);
        await load();
        setBulkBusy(false);
    }, [schedTargets, email, load, setMsg]);
    // 운영자 2026-12-21 «긴급순으로 시간 배치하기(자동 시간 배분)», «2시간 정도 기준»: 예약 전 승인 카드를 급한 순으로 2시간 간격에 놓는다(규칙은 lib spreadTimes).
    // 예약 완료·예약 요청 중인 카드는 건드리지 않고 그 시각을 비켜 간다. −/+ 로 바꾼 시각은 목록에 다시 읽지 않으므로 누를 때 DB 를 새로 읽는다.
    const [spreadBusy, setSpreadBusy] = useState(false);
    const spreadAll = async () => {
        setSpreadBusy(true);
        const [cur, req] = await Promise.all([
            supabase.from("insta_queue").select(COLS).eq("status", "approved"),
            supabase.from("insta_now_requests").select("queue_id").eq("kind", "schedule").in("status", ["pending", "running"]),
        ]);
        if (cur.error || req.error) { setMsg(`시각을 나누지 못했습니다: ${(cur.error || req.error)!.message}`); setSpreadBusy(false); return; }
        const asked = new Set((req.data || []).map(q => q.queue_id));
        const fresh = (cur.data || []) as QRow[];
        const minOf = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
        const busy = [
            ...past.filter(r => r.status === "posted" && r.posted_at && postedDay(r) >= today).map(r => ({ day: postedDay(r), min: minOf(fmtHm(r.posted_at)), kind: r.kind })),
            ...fresh.filter(r => asked.has(r.id) && r.planned_date).map(r => ({ day: r.planned_date!, min: minOf(r.planned_time || DEFAULT_TIME), kind: r.kind })),
        ];
        const { updates, left } = spreadTimes(fresh.filter(r => !asked.has(r.id)), warnRows, busy, urgencyOf, r => { const x = spanOf(r); return x.end || x.start; }, today, nowHM());
        const who = email || "운영자";
        let saved = 0, fail = "";
        for (const u of updates) {
            const { data, error } = await supabase.from("insta_queue")
                .update({ planned_date: u.planned_date, planned_time: u.planned_time, slot: u.slot, assigned_by: who, updated_by: who, updated_at: new Date().toISOString() })
                .eq("id", u.id).eq("status", "approved").select("id");
            if (error) { fail = error.message; break; }
            saved += data?.length || 0;
        }
        const days = [...new Set(updates.map(u => u.planned_date))].sort()
            .map(d => `${md(d)} ${[...new Set(updates.filter(u => u.planned_date === d).map(u => Number(u.planned_time.slice(0, 2))))].sort((a, b) => a - b).join("·")}시`).join(", ");
        const rest = left.length ? ` ${left.length}건은 행사가 끝나기 전이나 30일 안에 놓을 자리가 없어 그대로 두었습니다.` : "";
        setMsg(fail ? `${saved}건만 바꾸고 멈췄습니다: ${fail}`
            : saved ? `행사가 끝나는 날이 빠른 순으로 ${saved}건을 2시간 간격으로 나눴습니다 — ${days}. 예약은 아직 걸지 않았습니다.${rest}` : `시각을 나눌 카드가 없습니다.${rest}`);
        setByEvent(false);   // 새로 정한 시각 순으로 보이게
        await load();
        setSpreadBusy(false);
    };

    return (
        <NowCtx.Provider value={nowCtx}>
        <div>
            <PageHead title="인스타그램" desc="고를 것 → 올라갈 것 → 게시함. «예약 등록하기»를 눌러야 올라갑니다." help={HELP} />
            {err && <ErrorNote>{err}</ErrorNote>}
            {!err && partErr && <ErrorNote>허락받은 글·행사 자료를 읽지 못해 빠진 카드나 빈 칸이 있을 수 있습니다: {partErr}</ErrorNote>}
            {!err && reqErr && <ErrorNote>PC 요청 기록을 읽지 못했습니다 — 이미 요청한 카드에 «요청함»이 보이지 않을 수 있습니다: {reqErr}</ErrorNote>}

            {!err && <StageTabs items={STEPS} value={rows ? cur : tab || "pick"} onChange={setTab} label="단계" loading={!rows} />}
            {!rows && <Loading />}
            {rows && !err && <p className="mt-3 px-1 text-[13px] text-ink-soft">{step.d}</p>}

            {rows && !err && (cur === "pick" || cur === "ok") && (
                <FilterBar right={cur === "ok" && <>
                    {schedWaiting > 0 && <span className="text-[13px] font-semibold text-ink-soft">예약 요청 {schedWaiting}건 기다림·처리 중</span>}
                    <Button variant="light" radius="xl" size="xs" disabled={spreadBusy || !groups.ok.length} onClick={() => { void spreadAll(); }}
                        title="예약 전 카드의 올릴 날과 시각을 행사가 끝나는 날이 빠른 순으로 새로 정합니다. 지금부터 10~21시에 2시간 간격이고, 직접 정한 날·시각도 바뀝니다. 그날 자리가 모자라면 덜 급한 카드는 다음 날로 넘깁니다. 예약 완료된 카드는 그대로입니다">
                        {spreadBusy ? "시각 나누는 중" : "긴급순으로 시간 배치하기"}
                    </Button>
                    <Button radius="xl" size="xs" disabled={bulkBusy || !schedTargets.length} onClick={() => { void askScheduleAll(); }}
                        title={schedTargets.length ? `승인한 카드 ${schedTargets.length}건을 각자 정한 날·시각으로 Business Suite에 예약합니다` : "예약할 수 있는 승인 카드가 없습니다(시각이 20분 안이거나 지난 카드는 «긴급순으로 시간 배치하기»로 새 시각을 잡으세요)"}>
                        {schedTargets.length ? `예약 한꺼번에 등록 · ${schedTargets.length}건` : "예약 한꺼번에 등록 · 할 카드 없음"}
                    </Button>
                </>}>
                    <SelectPill label="동의 종류" value={fConsent} onChange={setFConsent}
                        options={[{ value: "", label: "동의 종류 전체" }, ...(Object.keys(CONSENT_LABEL) as ConsentType[]).map(k => ({ value: k, label: CONSENT_LABEL[k] }))]} />
                    <SelectPill label="지역" value={fRegion} onChange={setFRegion} options={[{ value: "", label: "지역 전체" }, ...regions.map(x => ({ value: x, label: x }))]} />
                    {cur === "ok" && <Chip on={byEvent} onClick={() => setByEvent(v => !v)}
                        title={byEvent ? "다시 누르면 올릴 날 순으로 봅니다" : "행사 날짜가 빠른 순으로 묶어 봅니다. 올릴 날·시각은 바뀌지 않습니다"}>행사일시로 배치</Chip>}
                </FilterBar>
            )}
            {rows && !err && cur === "ok" && msg && <p className="mt-2 px-1 text-[13px] leading-relaxed text-ink">방금 한 일: {msg}</p>}

            {rows && !err && cur === "pick" && groups.wait.length > 0 && <>
                <SectionHead title="승인 기다림" n={waitShown.length} sub="행사가 끝나는 날이 빠른 순" />
                {waitShown.length ? <div className={grid}>{waitShown.map(r => card(r))}</div> : <Empty>{NONE}</Empty>}
            </>}
            {rows && !err && cur === "pick" && !groups.wait.length && !noCard.length && !partErr && <Empty>고를 카드가 없습니다.</Empty>}
            {/* 허락 받음·카드 아직: 같은 카드 틀(운영자 2026-12-07 «허락받음 카드아직도 동일한 카드형태») */}
            {rows && !err && cur === "pick" && noCard.length > 0 && <>
                <SectionHead title="카드 아직" n={noCardShown.length} sub={`«카드뉴스 제작»을 누르면 다음 PC 회차가 먼저 만듭니다${noRegion ? ` · 지역을 모르는 ${noRegion}건은 빠졌습니다` : ""}`} />
                {noCardShown.length ? <div className={grid}>
                    {noCardShown.map(nc => <NoCardCard key={nc.raw.id} nc={nc} today={today} onOpen={() => setNoCardId(nc.raw.id)} onDone={(m) => { setMsg(m); load(); }} />)}
                </div> : <Empty>{NONE}</Empty>}
            </>}
            {rows && !err && cur === "ok" && (byEvent ? byEventDay([...groups.ok, ...groups.sched]) : byDay([...groups.ok, ...groups.sched]))}
            {rows && !err && cur === "stuck" && (groups.stuck.length ? <div className={`mt-3 ${grid}`}>{byUrgency(groups.stuck).map(r => card(r, false))}</div> : <Empty>보류하거나 건너뛴 카드가 없습니다.</Empty>)}
            {rows && !err && cur === "posted" && (
                groups.posted.length ? groups.posted.map(g => (
                    <section key={g.day} aria-label={dayLabel(g.day, today)}>
                        <SectionHead title={dayLabel(g.day, today)} sub={<span className="pica-num">피드 {g.rows.filter(x => x.kind === "feed").length} · 스토리 {g.rows.filter(x => x.kind === "story").length}</span>} />
                        <div className={grid}>{g.rows.map(r => card(r, false))}</div>
                    </section>
                )) : <Empty>아직 올라간 것이 없습니다.</Empty>
            )}
            {rows && !err && cur === "posted" && <MoreButton left={postedTotal - postedMax} onClick={() => setPostedMax(n => n + POSTED_PAGE)} />}

            <AdminModal opened={!!noCardId} onClose={() => setNoCardId(null)} size="xl" title="허락 받음 · 카드 아직 — 자세히 보기">
                {(() => { const nc = noCard.find(x => x.raw.id === noCardId); return nc ? <NoCardDetail nc={nc} today={today} onClose={() => setNoCardId(null)} onDone={(m) => { setMsg(m); load(); }} /> : null; })()}
            </AdminModal>
            <AdminModal opened={!!detail} onClose={() => setDetailId(null)} size="xl" title="업로드 대기열 카드 자세히 보기">
                {detail && <QueueDetail key={`${detail.id}-${detail.updated_at}`} r={detail} ev={detail.event_id ? events[detail.event_id] : undefined} rows={rows || []} warnRows={warnRows}
                    today={today} act={act} consent={consentOf(detail)} origin={originOf(detail)} onClose={() => setDetailId(null)} />}
            </AdminModal>
        </div>
        </NowCtx.Provider>
    );
}
