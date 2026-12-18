"""공간 안내 설문 문항 원본(docs/partner/venue_survey_items.json)을 유형별로 훑어보는 HTML 로 만든다.

사용 (저장소 루트, PYTHONIOENCODING=utf-8): python collector/tools/venue_survey_preview.py
→ docs/partner/venue_survey_v2_preview.html (한 파일, 외부 파일 없음)
"""
import html, json, os

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
d = json.load(open(os.path.join(ROOT, "docs/partner/venue_survey_items.json"), encoding="utf-8"))
pf = {x: p["label"] for p in d["prefill_fields"] for x in p["items"]}
E = html.escape
PUB = {"public": "공개", "stat": "합계만", "admin": "운영자만"}
tabs, panes = [], []
for n, t in enumerate(d["types"]):
    tid = t["id"]
    opt = next((o for s in d["sections"] for i in s["items"] if i["id"] == "c_type" for o in i["options"] if o == t["label"]), t["label"])
    secs = lambda part: [s for s in d["sections"] if s["part"] == part and tid in s["applies"]]
    body, counts = [], []
    for part, title in ((1, "1부 — 이용 안내 (찾은 답은 «맞아요/고칠게요» 카드, 못 찾은 것만 질문)"), (2, "2부 — 숫자·이야기·사진 (모두 선택, 1부 뒤 바로)")):
        body.append(f"<h2>{title}</h2>")
        c = 0
        for s in secs(part):
            vis = [it for it in s["items"] if not (it.get("show_if", {}).get("c_type") and opt not in it["show_if"]["c_type"])]
            if not vis:
                continue
            body.append(f'<section><h3>{E(s["label"])}</h3>' + (f'<p class="intro">{E(s["intro"])}</p>' if s.get("intro") else "") + "<ol>")
            for it in vis:
                c += 1
                tags = []
                if it.get("required"):
                    tags.append('<span class="req">필수</span>')
                if it["id"] in pf:
                    tags.append(f'<span class="pre">미리 찾은 답 확인: {E(pf[it["id"]])}</span>')
                if it.get("pica"):
                    tags.append('<span class="pre">피카가 센 값 먼저 보여 줌</span>')
                if it.get("show_if") and "c_type" not in it["show_if"]:
                    tags.append('<span class="if">앞 답에 따라 나옴</span>')
                tags.append(f'<span class="pub">{PUB.get(it["publish"], "")}</span>')
                k = it["kind"]
                if it.get("options"):
                    o = " · ".join(E(x) for x in it["options"]) + (" (여럿)" if k == "multi" else "")
                elif k == "number":
                    o = "숫자" + (f' ({E(it.get("unit", ""))})' if it.get("unit") else "") + (" · 대략" if it.get("approx") else "")
                elif k in ("text", "url"):
                    o = "글칸" + (f' · {it["max_len"]}자' if it.get("max_len") else "") + (f' · 예: {E(it["example"])}' if it.get("example") else "")
                elif k == "photo":
                    o = f'사진 {it.get("max_count", "")}장까지 · 앞 칸 이름: ' + " · ".join(E(x) for x in t.get("photo_slots", []))
                else:
                    o = "동의 체크"
                body.append(f'<li><div class="q">{E(it["q"])}</div><div class="opts">{o}</div><div class="tags">{"".join(tags)}</div></li>')
            body.append("</ol></section>")
        counts.append(c)
    tabs.append(f'<button onclick="show({n})">{E(t["label"])}<small>{counts[0]}+{counts[1]}</small></button>')
    panes.append(f'<div class="pane"><p class="desc">{E(t["desc"])} · 1부 {counts[0]}문항 · 2부 {counts[1]}문항 (미리 찾은 답이 있는 문항은 확인만)</p>{"".join(body)}</div>')
css = """body{font-family:Pretendard,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;background:#F6F1E8;color:#1F1B16;margin:0}
header{padding:20px 20px 8px}h1{font-size:22px;margin:0 0 6px}header p{margin:0;color:#6B6157;font-size:14px}
nav{display:flex;flex-wrap:wrap;gap:6px;padding:10px 20px;position:sticky;top:0;background:#F6F1E8;border-bottom:1px solid #E2D9CC}
nav button{border:1.5px solid #2E6B4E;background:#fff;color:#2E6B4E;border-radius:999px;padding:7px 12px;font-size:13px;cursor:pointer}nav button small{margin-left:6px;opacity:.7}
nav button.on{background:#2E6B4E;color:#fff}.pane{display:none;padding:8px 20px 40px;max-width:860px}.pane.on{display:block}
.desc{color:#6B6157;font-size:14px}h2{font-size:18px;margin:26px 0 8px;color:#2E6B4E}section{background:#fff;border-radius:14px;padding:14px 18px;margin:10px 0}
h3{font-size:16px;margin:2px 0 8px}.intro{font-size:13px;color:#6B6157;margin:0 0 8px}ol{margin:0;padding-left:20px}li{margin:10px 0}
.q{font-weight:600;font-size:15px}.opts{font-size:13px;color:#4A433B;margin-top:3px}.tags span{display:inline-block;font-size:11.5px;border-radius:6px;padding:2px 6px;margin:4px 4px 0 0;background:#EFE8DC}
.tags .req{background:#F3D9CF;color:#8A2E12}.tags .pre{background:#E6EFE9;color:#2E6B4E}.tags .if{background:#EAE6F3}"""
doc = f"""<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>공간 안내 설문 — 유형별 문항 미리보기</title><style>{css}</style></head><body>
<header><h1>공간 안내 설문 — 유형별 문항 미리보기</h1><p>문항 원본 docs/partner/venue_survey_items.json (판 {E(d["version"])}). 초록 꼬리표 = 사전조사로 미리 찾은 값이 있으면 질문 대신 «맞아요/고칠게요» 확인 카드로 나오는 문항.</p></header>
<nav>{"".join(tabs)}</nav>{"".join(panes)}
<script>function show(n){{document.querySelectorAll('.pane').forEach((p,i)=>p.classList.toggle('on',i==n));document.querySelectorAll('nav button').forEach((b,i)=>b.classList.toggle('on',i==n));}}show(0)</script></body></html>"""
open(os.path.join(ROOT, "docs/partner/venue_survey_v2_preview.html"), "w", encoding="utf-8").write(doc)
print("ok", len(doc))
