import Link from "next/link";
import { Box, Container, Group, Text } from "@mantine/core";
import { INSTAGRAM_URL, InstagramIcon } from "./InstagramLink";
import { InstallFooterLink } from "./InstallBand";

const linkClass = "text-[13px] font-bold text-ink underline-offset-4 hover:underline";

/** 공개 화면 꼬리말: 브랜드, 인스타그램, 소개·단체 안내·앱 설치, 이용약관, 개인정보처리방침, 운영 주체 («행사 제보하기»·«캘린더로 받아 보기»는 운영자 11/28 지시로 뺌) */
export function SiteFooter() {
    return (
        <Box component="footer" py={32} bg="var(--pk-paper)" style={{ borderTop: '2px solid var(--pk-line)' }}>
            <Container size="xl">
                <Group justify="space-between" gap="xs">
                    <Group gap="md">
                        <Text fz="sm" fw={700} c="var(--pk-ink)">pica · 가까운 공연·전시·축제</Text>
                        <a href={INSTAGRAM_URL} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-[14px] font-bold text-ink underline-offset-4 hover:underline">
                            <InstagramIcon size={16} /> 인스타그램 @picka.news
                        </a>
                    </Group>
                    <Group gap="md">
                        <Link href="/about" className={linkClass}>피카 소개</Link>
                        <Link href="/partners" className={linkClass}>단체·공간 안내</Link>
                        {/* 앱 설치 안내(12/19 운영자 «앱설치에 대한 안내가 없는거 아니야?»): 하단 띠와 같은 안내를 연다 */}
                        <InstallFooterLink className={linkClass} />
                        <Link href="/terms" className={linkClass}>이용약관</Link>
                        <Link href="/privacy" className={linkClass}>개인정보처리방침</Link>
                        {/* 저작권·운영 주체 한 줄(운영자 11/28 «피카 최하단에 릴로컬 넣으면 되잖아», «왜 2024로 돼있어?» → «그렇게 고쳐»).
                            카카오 비즈니스 채널 심사에서 채널 «피카»와 사업자 «릴로컬»을 잇는 근거 */}
                        <Text fz="xs" c="var(--pk-ink-soft)">&copy; 2026 피카 · 운영 릴로컬</Text>
                    </Group>
                </Group>
            </Container>
        </Box>
    );
}
