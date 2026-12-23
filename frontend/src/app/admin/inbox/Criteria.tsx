"use client";

// 대기함의 갈래별 판단 기준을 한 번에 보여 준다 (specs/019 A7).
// 내용은 정기 실행의 규칙과 같아야 한다: collector/tools/triage_review.py(인스타 글 나누기),
// collector/tools/publish_verified.py(공개 검증). 규칙을 바꾸면 여기도 함께 고친다.

import { AdminModal, Inset } from "@/components/admin/ui";

type Item = { name: string; who: string; rule: string[]; todo: string; next: string };

const INSTA: Item[] = [
    {
        name: "공개 후보", who: "인스타그램 글",
        rule: ["기관 계정의 글이고 날짜와 장소가 모두 있음", "또는 작가·단체 계정이지만 «상시 동의» 계정이고 날짜가 있음", "또는 운영자가 다른 갈래에서 옮겨 온 글",
            "«공공기관»: 기관 계정 글이고 날짜·장소가 있어 피카 앱에 허락 없이 공개할 수 있는 글",
            "«상시동의»: 피카 앱 협약으로 앞으로의 소식까지 공개를 허락한 작가·단체 계정 글(날짜 있음)이라 허락을 다시 받지 않고 공개할 수 있는 글",
            "둘 다 피카 앱(picka.news 행사 목록) 기준입니다. 인스타그램 게시 기준과는 다릅니다"],
        todo: "원문을 열어 보고 골라서 «공개 승인»", next: "승인하면 바로 날짜·중복·포스터·원문 링크를 확인해 공개. 걸리면 이유를 알리고 «검증 실패»로 남으며, 다음 정기 실행이 다시 확인",
    },
    {
        name: "동의 필요", who: "인스타그램 글",
        rule: ["작가·단체 계정의 글(상시 동의 계정이 아님)", "상시 동의 계정이어도 날짜를 읽지 못한 글", "또는 운영자가 사람 판단에서 옮겨 온 글"],
        todo: "소개 허락(댓글·DM)을 받으면 그 글은 바로 «공개 승인». 앞으로의 소식까지 허락받으면 계정의 동의 단계를 «상시»로", next: "«상시 동의»로 바꾸면 날짜 있는 글은 다음 정기 실행이 공개 후보로 옮김",
    },
    {
        name: "사람 판단", who: "인스타그램 글",
        rule: ["소식을 옮겨 싣는 계정(인플루언서)의 글", "날짜를 읽지 못한 글", "포스터 그림에만 정보가 있는 글", "기관 계정인데 장소를 읽지 못한 글", "계정 역할이 정해지지 않은 글", "누리집·블로그·KOPIS 수집분 중 자동으로 공개되지 않는 것(날짜 없음·포스터 없음·검증에서 멈춤) — 탭 아래쪽. 시작이 60일보다 뒤라 아직 검사 전인 글은 넣지 않음(공개 범위에 들어오면 정기 실행이 검사)"],
        todo: "원문을 보고 공개할 만하면 바로 «공개 승인»(날짜가 없으면 시작일·끝나는 날을 넣고), 작가·단체 글이라 허락이 필요하면 «동의 필요로 옮기기», 아니면 «반영 안 함»", next: "승인하면 바로 날짜·중복·포스터·원문 링크를 확인해 공개. 날짜·포스터 주소만 저장한 글은 다음 정기 실행이 다시 검사",
    },
];

const WEB: Item = {
    name: "자동 공개 대기", who: "기관 누리집·블로그·KOPIS 수집분",
    rule: ["링크·중복·포스터 검사를 모두 통과하고, 시작일이 60일보다 뒤라 공개일만 기다리는 글", "그 아래 접힌 묶음: 시작이 60일보다 뒤라 아직 검사 전인 글(쉬는 출처 포함) — 공개 범위에 들어오면 정기 실행이 검사"],
    todo: "할 일 없음. 공개되지 않을 글(날짜 없음·포스터 없음·원본 링크 실패·극장 영화·쉬는 출처)은 «사람 판단»에 이유와 함께 있음", next: "시작 60일 전이 되면 정기 실행이 그대로 공개",
};

function Criterion({ it }: { it: Item }) {
    const label = "mt-1.5 text-[12px] font-bold text-ink-soft";
    return (
        <Inset>
            <h3 className="text-[15px] font-bold text-ink">{it.name} <span className="text-[12px] font-medium text-ink-soft">{it.who}</span></h3>
            <p className={label}>여기 오는 기준</p>
            <ul className="mt-0.5 list-disc space-y-0.5 pl-4">{it.rule.map(r => <li key={r}>{r}</li>)}</ul>
            <p className={label}>운영자가 할 일</p>
            <p>{it.todo}</p>
            <p className={label}>그다음</p>
            <p>{it.next}</p>
        </Inset>
    );
}

export function CriteriaModal({ opened, onClose }: { opened: boolean; onClose: () => void }) {
    return (
        <AdminModal opened={opened} onClose={onClose} size="xl" title="판단 기준 — 어떤 글이 어느 갈래로 오는지">
            <p className="text-[13.5px] leading-relaxed text-ink">
                정기 실행(매일 10:00·16:00)이 수집한 글을 아래 순서로 나눕니다. 위에서부터 처음 맞는 규칙 하나만 적용합니다.
            </p>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-[13.5px] leading-relaxed text-ink">
                <li>끝나는 날(없으면 시작일)이 오늘보다 앞이면 <b>만료</b> — 공개 판단에 오지 않습니다.</li>
                <li>이미 공개된 행사와 같으면(시작일이 같고 제목이 서로 포함, 또는 같은 제목이고 이 글의 시작일이 공개 행사 기간 안) <b>중복</b> — 공개 판단에 오지 않습니다.</li>
                <li>피카가 다루지 않는 글은 <b>다루지 않음</b>으로 «반영 안 한 것»에 갑니다: 행사 모음(«한눈에 보는», «12월 행사 모음»), 모집·공모(입주작가·단원·강사·봉사자 모집, 공모전), 홍보·기념 이벤트(«달성 기념», 댓글·팔로우·경품 이벤트), 도서관 계정·장소의 책·독서 이벤트(독서퀴즈·챌린지·필사·북큐레이션·책 소개). 제목과 본문 첫 3줄만 보고 판정하고(공연 글 끝의 «단원 모집 중» 한 줄로 빼지 않음), 운영자가 공개 승인한 글에는 쓰지 않습니다.</li>
                <li>인스타그램 글은 계정 역할과 읽힌 정보에 따라 <b>공개 후보 · 동의 필요 · 사람 판단</b>으로 갑니다.</li>
                <li>기관 누리집·블로그·KOPIS 수집분은 날짜(오늘~60일)·원문 링크·중복 검증을 통과하면 <b>바로 공개</b>되고, 검사는 통과했는데 60일보다 뒤인 것은 <b>자동 공개 대기</b>, 통과하지 못한 것(날짜 없음·포스터 없음·검증에서 멈춤)은 <b>사람 판단</b>에 이유와 함께 남습니다.</li>
            </ol>

            <div className="mt-3 grid gap-2.5 md:grid-cols-2">
                {INSTA.map(it => <Criterion key={it.name} it={it} />)}
                <Criterion it={WEB} />
            </div>

            <ul className="mt-3 list-disc space-y-1 pl-4 text-[12.5px] leading-relaxed text-ink-soft">
                <li>운영자가 한 번 옮긴 갈래는 정기 실행이 다시 바꾸지 않습니다(만료·중복만 다시 봅니다).</li>
                <li>«공개 승인»을 누르면 그 자리에서 날짜·중복·포스터·링크를 확인해 공개합니다. 고치기만 한 것은 다음 정기 실행이 확인합니다.</li>
                <li>정기 실행의 링크 확인은 인스타그램 글이 지워졌는지는 가려내지 못합니다. 승인 전에 원문을 열어 보세요.</li>
                <li>«반영 안 함»은 지우지 않고 남겨 두어 같은 글이 다시 수집되지 않게 합니다. «반영 안 한 것»에서 되돌릴 수 있습니다.</li>
                <li>글마다 «자세히 · 코멘트»에서 판단이 왜 맞거나 틀렸는지 적어 두면, 분류 규칙을 손볼 때 근거로 씁니다.</li>
            </ul>
        </AdminModal>
    );
}
