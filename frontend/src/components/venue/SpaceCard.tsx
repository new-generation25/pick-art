import Link from "next/link";
import { placeLine, type Space } from "@/lib/spaceList";

/** 공간 한 칸: 이름 · 지역 · 유형 · 공간이 쓴 한 줄 소개 · 다가오는 행사 수. 모든 공간이 같은 크기 (2026-12-24) */
export function SpaceCard({ s }: { s: Space }) {
    return (
        <Link href={`/venues/${s.id}`} prefetch={false} className="flex min-h-[72px] flex-col justify-center rounded-2xl bg-card px-4 py-3 no-underline shadow-[0_1px_5px_rgba(30,26,21,0.13)] transition-colors hover:bg-soft">
            <span className="text-[15px] font-bold leading-snug text-ink [overflow-wrap:anywhere]">{s.name}</span>
            <span className="mt-0.5 text-[12.5px] text-ink-soft">{[placeLine(s), s.kind].filter(Boolean).join(" · ")}{s.upcoming > 0 && <> · 다가오는 행사 <b className="pica-num text-accent">{s.upcoming}</b>건</>}</span>
            {s.oneline && <span className="mt-1 line-clamp-2 text-[13.5px] leading-snug text-ink">{s.oneline}</span>}
        </Link>
    );
}
