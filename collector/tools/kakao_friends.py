"""카카오채널 「피카」 친구 수를 날짜별로 기록한다 (운영자 2026-11-28 「수치에 카카오채널 구독 추가」).

카카오는 채널 친구 수·통계를 주는 API가 없다(developers.kakao.com 카카오톡 채널 API는 사용자별 관계 조회와
고객파일 관리뿐). 그래서 2차 예약 작업이 MAX 크롬에서 파트너센터 › 피카 › 인사이트 › 친구
(https://business.kakao.com/space/10805734/channel/_xoxdxkvX/statistics/friend) 의 「상세 통계」 표를 읽어
이 도구로 옮겨 적는다. 당일 수는 다음날 나오므로 어제까지의 줄만 넣는다.

출력: docs/insta/report/kakao_friends.json  {"rows": [{"date", "friends", "adds", "chat_requests"}]}
       같은 날짜는 새 값으로 바꾼다. report_app_daily.py 가 읽어 app.json 의 kakao_friends·kakao_adds 칸을 채운다.
사용(collector 폴더): PYTHONIOENCODING=utf-8 python tools/kakao_friends.py 2026-11-27=1/1/1 2026-11-26=0/0/1
       값은 「친구수/친구추가수/채팅 요청 친구수」.
"""
import json
import os
import re
import sys
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(HERE, "..", "docs", "insta", "report", "kakao_friends.json")
KST = timezone(timedelta(hours=9))
ARG = re.compile(r"^(\d{4}-\d{2}-\d{2})=(\d+)/(\d+)/(\d+)$")


def main(args):
    new = {}
    for a in args:
        m = ARG.match(a)
        if not m:
            sys.exit(f"❌ 형식이 틀림: {a}  (예: 2026-11-27=1/1/1)")
        d, f, ad, c = m.groups()
        new[d] = {"date": d, "friends": int(f), "adds": int(ad), "chat_requests": int(c)}
    if not new:
        sys.exit("❌ 넣을 날짜가 없음")
    today = datetime.now(KST).date().isoformat()
    if today in new:
        sys.exit(f"❌ 오늘({today}) 수는 파트너센터에서 다음날 집계된다 — 어제까지만 넣는다")
    doc = {"rows": []}
    if os.path.exists(OUT):
        with open(OUT, encoding="utf-8") as fh:
            doc = json.load(fh)
    rows = {r["date"]: r for r in doc.get("rows", [])}
    rows.update(new)
    doc["rows"] = [rows[k] for k in sorted(rows)]
    doc["source"] = doc.get("source") or "카카오비즈니스 파트너센터 › 피카 › 인사이트 › 친구 (상세 통계)"
    doc["read_at"] = datetime.now(KST).isoformat(timespec="minutes")
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as fh:
        json.dump(doc, fh, ensure_ascii=False, indent=1)
    last = doc["rows"][-1]
    print(f"✅ 카카오채널 친구 {len(new)}일 기록 → 마지막 {last['date']} 친구 {last['friends']}명")


if __name__ == "__main__":
    main(sys.argv[1:])
