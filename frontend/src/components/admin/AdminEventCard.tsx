"use client";

// 관리자 화면의 행사 카드 틀 하나 (specs/024). 공개 판단·행사·세부 갈래가 모두 이 틀을 쓴다
// (운영자 2026-11-29 «공개판단의 행사카드, 행사의 행사카드를 모두 같은 규격으로 통일해. '버튼의 종류만 다르게'»).
// 모양·크기·순서는 여기서만 정한다: 포스터(96×120) | 출처 줄 → 제목 → 날짜·장소 → 갈래 → 이유 → 상태 → 입력 → 본문 두 줄 → 코멘트 수 → 아래 줄.
// 아래 줄 왼쪽은 늘 «원문 열기»·«자세히», 오른쪽은 화면마다 다른 단추(actions).
// 카드(빈 곳)·제목·«자세히»를 누르면 onOpen — 같은 화면 위에 자세히 보기 창을 연다. 피카 안 화면을 새 탭으로 열지 않는다.

import type { ReactNode } from "react";
import { Box, Button, Group, Paper, Stack, Text, Title } from "@mantine/core";
import { Calendar, ExternalLink, MapPin, MessageSquare } from "lucide-react";
import { ImageWithFallback } from "@/components/ui/ImageWithFallback";
import { opensDetail } from "@/app/admin/inbox/notes";

export type AdminEventCardProps = {
    thumb?: string | null;
    /** 출처 줄(출처 이름·계정·역할 표 …) */
    head?: ReactNode;
    title: string;
    dates: string;
    place: string;
    /** 갈래 한 줄(대분류 › 세부) */
    genre?: string;
    /** 이유 한 줄(공개 판단: 분류 이유, 세부 갈래: 판정 근거) */
    reason?: { label?: string; text: string; tone?: "red" | "dimmed" };
    status?: ReactNode;
    /** 입력 자리(날짜 넣기 등) */
    extra?: ReactNode;
    body?: ReactNode;
    noteCount?: number;
    /** 피카 밖 원본 주소 — 이것만 새 탭으로 연다 */
    originalUrl?: string | null;
    onOpen?: () => void;
    openLabel?: string;
    /** 포스터 앞(공개 후보의 고르기 칸) */
    leading?: ReactNode;
    /** 아래 줄 오른쪽 단추들 — 화면마다 다르다 */
    actions?: ReactNode;
    /** 아래 줄 밑의 안내·결과·펼친 입력 */
    note?: ReactNode;
};

/** 카드 아래 줄 = 자세히 보기 창의 단추 줄(운영자 2026-12-07 «밖이나 안이나 똑같은 버튼이 보이도록»).
 *  왼쪽 «원문 열기»(+ 카드에서는 «자세히»), 오른쪽 처리 단추. 카드와 창이 같은 단추(actions)를 넣는다 */
export function ActionBar({ originalUrl, extra, actions }: { originalUrl?: string | null; extra?: ReactNode; actions?: ReactNode }) {
    return (
        <Group pt="xs" gap="xs" style={{ borderTop: "1px solid var(--mantine-color-gray-1)" }} aria-label="처리 단추">
            {originalUrl && (
                <Button component="a" href={originalUrl} target="_blank" rel="noopener noreferrer" variant="subtle" size="xs" color="indigo" rightSection={<ExternalLink size={12} />}>
                    원문 열기
                </Button>
            )}
            {extra}
            <Box style={{ flex: 1 }} />
            {actions}
        </Group>
    );
}

export function AdminEventCard({ thumb, head, title, dates, place, genre, reason, status, extra, body, noteCount = 0, originalUrl, onOpen, openLabel = "자세히", leading, actions, note }: AdminEventCardProps) {
    return (
        <Paper p="md" radius="lg" withBorder shadow="sm" style={onOpen ? { cursor: "pointer" } : undefined}
            onClick={onOpen ? (e) => { if (opensDetail(e)) onOpen(); } : undefined}>
            <Group align="flex-start" wrap="nowrap">
                {leading}
                <Box w={96} h={120} bg="gray.1" style={{ position: "relative", borderRadius: "var(--mantine-radius-md)", overflow: "hidden", flexShrink: 0 }}>
                    <ImageWithFallback src={thumb || ""} alt="" fill className="object-cover" sizes="96px" referrerPolicy="no-referrer" fallbackText="포스터 없음" />
                </Box>
                <Stack flex={1} gap={6} style={{ minWidth: 0 }}>
                    {head && <Group gap="xs" wrap="wrap">{head}</Group>}
                    <Title order={4} size="h5" lineClamp={2}>
                        {onOpen
                            ? <button type="button" onClick={onOpen} style={{ all: "unset", cursor: "pointer" }} aria-label={`${title} 자세히 보기`}>{title}</button>
                            : title}
                    </Title>
                    <Group gap="md" wrap="wrap">
                        <Group gap={4}>
                            <Calendar size={14} />
                            <Text size="sm">{dates}</Text>
                        </Group>
                        <Group gap={4}>
                            <MapPin size={14} />
                            <Text size="sm">{place || "장소 없음"}</Text>
                        </Group>
                    </Group>
                    {genre && <Text size="xs" fw={600}>{genre}</Text>}
                    {reason?.text && <Text size="xs" c={reason.tone === "red" ? "red" : "dimmed"}>{reason.label || "분류 이유"}: {reason.text}</Text>}
                    {status}
                    {extra}
                    {body && <Text size="xs" c="dimmed" lineClamp={2} style={{ wordBreak: "break-word" }}>{body}</Text>}
                    {noteCount > 0 && (
                        <Group gap={4}>
                            <MessageSquare size={13} color="var(--mantine-color-dimmed)" />
                            <Text size="xs" c="dimmed">운영자 코멘트 {noteCount}개</Text>
                        </Group>
                    )}
                    <ActionBar originalUrl={originalUrl} extra={onOpen && <Button variant="subtle" size="xs" color="gray" onClick={onOpen}>{openLabel}</Button>} actions={actions} />
                    {note}
                </Stack>
            </Group>
        </Paper>
    );
}
