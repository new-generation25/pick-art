// 칸 규칙의 보기: DB 함수 _space_clean(space_edit.mjs)과 화면의 checkField(src/lib/__tests__/spaceEdit.test.mjs)가 같은 답을 내는지 함께 본다.
// [칸, 넣은 값, 다듬은 값 또는 { error }]
const e = error => ({ error }), L = "가".repeat(200);
export const FIELD_CASES = [
    ["oneline", "  골목 끝   작은 무대 ", "골목 끝 작은 무대"], ["oneline", "가".repeat(60), "가".repeat(60)], ["oneline", "가".repeat(61), e("too_long")], ["oneline", " \n ", null], ["oneline", null, null], ["oneline", 3, e("bad_value")],
    ["oneline", "🎭".repeat(60), "🎭".repeat(60)],
    ["intro", "첫 줄  \r\n\r\n\r\n\r\n둘째 줄\n", "첫 줄\n\n둘째 줄"], ["intro", "문의 hall@example.com", e("private_contact")], ["intro", "010-1234-5678 로 연락", e("private_contact")], ["intro", "+82 10 1234 5678", e("private_contact")],
    ["intro", "문의 010 - 1234 - 5678", e("private_contact")], ["intro", "０１０-1234-5678", e("private_contact")], ["booking", "예약 010-1234 - 5678", e("private_contact")],
    ["hours", "10:00 - 12:30\n13:00 - 18:00", "10:00 - 12:30\n13:00 - 18:00"], ["intro", "2010. 10. 1234년부터 82석, 10시 1000번 5000명", "2010. 10. 1234년부터 82석, 10시 1000번 5000명"], ["intro", "ＡＢＣ 홀", "ＡＢＣ 홀"],
    ["intro", "051-123-4567 로 연락", "051-123-4567 로 연락"], ["intro", "2010-1234-5678번째", "2010-1234-5678번째"],
    ["hours", "화–일 10:00–18:00\n점심시간 12:00–13:00", "화–일 10:00–18:00\n점심시간 12:00–13:00"], ["address", "부산 중구\n시험로 1", "부산 중구 시험로 1"],
    ["phone", " 051-123-4567 ", "051-123-4567"], ["phone", "010 1234 5678", "010 1234 5678"], ["phone", "전화 주세요", e("bad_value")], ["phone", "123", e("bad_value")], ["phone", "", null],
    ["homepage", "example.com/a?b=1", "https://example.com/a?b=1"], ["homepage", "http://한글.kr", "http://한글.kr"], ["homepage", "javascript:alert(1)", e("bad_value")], ["homepage", "https://a b.com", e("bad_value")], ["homepage", "https://example.com/<b>", e("bad_value")], ["homepage", "example", e("bad_value")],
    ["insta", "@Test.Hall", "test.hall"], ["insta", "https://www.instagram.com/test.hall/?hl=ko", "test.hall"], ["insta", "시험 소극장", e("bad_value")], ["insta", "instagram.com/test.hall", "test.hall"], ["insta", "www.instagram.com/test.hall/", "test.hall"], ["insta", "https://m.instagram.com/test.hall", "test.hall"],
    ["insta", "https://www.instagram.com/p/ABC123/", e("bad_value")], ["insta", "instagram.com/reel/ABC", e("bad_value")], ["insta", "www.instagram.com", e("bad_value")], ["insta", "instagram.com", e("bad_value")],
    ["come", ["1층에 있어요", "", "  계단이   있어요 "], ["1층에 있어요", "계단이 있어요"]], ["come", ["", " "], null], ["come", "글", e("bad_value")], ["come", [L], [L]], ["come", [L + "가"], e("too_long")], ["come", Array(13).fill("줄"), e("too_long")], ["come", [1], e("bad_value")], ["after", ["a@b.co 로 보내 주세요"], e("private_contact")],
    ["words", [{ title: " 처음 온다면 ", text: "편하게 오세요\n\n" }, { title: "빈 것", text: "" }], [{ title: "처음 온다면", text: "편하게 오세요" }]], ["words", [{ title: "", text: "글" }], e("bad_value")], ["words", [{ title: "가", text: "가".repeat(501) }], e("too_long")], ["words", ["글"], e("bad_value")], ["words", [], null],
    ["name", "새 이름", e("bad_field")], ["photos", [], e("bad_field")],
];
