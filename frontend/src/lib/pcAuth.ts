// PC(정기 수집)가 서버를 부를 때의 공유 비밀값 검사(specs/031 remote_screen.md). 바깥 모듈을 읽지 않는다(node 시험).
// 서버에 값이 없으면 503(아직 설정 안 됨), 틀리면 401. 비교는 길이·글자와 관계없이 같은 시간이 걸리게 한다.

export function checkSecret(given: string | null | undefined, expected: string | null | undefined): 200 | 401 | 503 {
    const want = (expected || "").trim();
    if (!want) return 503;
    const got = (given || "").trim();
    let diff = got.length ^ want.length;
    for (let i = 0; i < want.length; i++) diff |= (got.charCodeAt(i % Math.max(got.length, 1)) || 0) ^ want.charCodeAt(i);
    return diff === 0 && got.length === want.length ? 200 : 401;
}
