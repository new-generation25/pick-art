"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { POLICY_NOTICE_KEY, effectiveLabel, kstDay, policyNoticeVisible } from "@/lib/privacyVersion";

/**
 * 처리방침 변경 안내 띠 (2026-12-23). 지금 처리방침의 약속 «이 방침을 바꾸면 시행 7일 전부터 서비스 화면에 알립니다»를 지키는 자리.
 * 공개 화면 맨 위 줄 바로 아래에 얇게. 닫을 수 있고(이 기기 localStorage, 판마다 따로), 시행일(lib/privacyVersion POLICY_EFFECTIVE)이 되면 사라진다.
 * 날짜는 브라우저에서 본다(화면을 미리 만들어 두는 캐시에 날짜가 굳지 않게).
 */
export function PolicyNoticeBand() {
    const [show, setShow] = useState(false);

    useEffect(() => {
        let closed = false;
        try { closed = localStorage.getItem(POLICY_NOTICE_KEY) === "1"; } catch { /* 저장소를 못 쓰면 보인다 */ }
        // 브라우저에서만 아는 값(오늘 날짜·닫은 표시)이라 그린 뒤에 맞춘다
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setShow(!closed && policyNoticeVisible(kstDay(Date.now())));
    }, []);

    if (!show) return null;
    const hide = () => {
        try { localStorage.setItem(POLICY_NOTICE_KEY, "1"); } catch { /* 이번 화면에서만 숨긴다 */ }
        setShow(false);
    };

    return (
        <div role="region" aria-label="개인정보 처리방침 변경 안내" className="border-b border-line bg-[var(--pk-soft)]">
            <div className="mx-auto flex max-w-6xl items-center gap-2 px-4 py-1.5 sm:px-6">
                <p className="min-w-0 flex-1 text-[13px] leading-[1.45] text-ink">
                    개인정보 처리방침이 바뀝니다(시행 {effectiveLabel()}).{" "}
                    <Link href="/privacy" className="font-bold underline underline-offset-2">바뀐 내용 보기</Link>
                </p>
                <button type="button" onClick={hide} aria-label="안내 닫기"
                    className="flex h-9 w-9 flex-none items-center justify-center rounded-full text-ink-soft hover:text-ink">
                    <X size={18} aria-hidden />
                </button>
            </div>
        </div>
    );
}
