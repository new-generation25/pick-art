"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { kstDay, spaceEditOpen } from "@/lib/privacyVersion";

// 공간 페이지 맨 아래의 입구 (specs/036 FR-01). 처리방침 시행일부터 보인다. 날짜는 화면을 여는 때 본다(서버 그림은 1시간 캐시라 날짜가 어긋난다)
const noSubscribe = () => () => {};

export function SpaceEditEntry({ venueId }: { venueId: string }) {
    const open = useSyncExternalStore(noSubscribe, () => spaceEditOpen(kstDay(Date.now())), () => false);
    if (!open) return null;
    return (
        <section aria-labelledby="v-own" className="mx-4 mb-6 rounded-[14px] bg-soft px-[18px] py-4 min-[900px]:mx-0">
            <h2 id="v-own" className="text-[16px] font-bold text-ink">이 공간을 운영하시나요?</h2>
            <p className="mt-1 text-[14px] leading-[1.6] text-ink-soft">운영 시간, 관람료, 사진을 직접 고칠 수 있어요.</p>
            <Link href={`/venues/${venueId}/edit`} prefetch={false} className="mt-2 inline-flex min-h-11 items-center gap-0.5 text-[15px] font-bold text-accent no-underline hover:underline">
                내 공간 고치기 <ChevronRight className="h-4 w-4" aria-hidden />
            </Link>
        </section>
    );
}
