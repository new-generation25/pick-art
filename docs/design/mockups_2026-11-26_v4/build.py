"""피카 화면 시안 4차(3번 색 + 1번 짜임 + 지도 버튼, 1안 3화면) 페이지 조립.

    python build.py

dirs/f01.html(시안 조각)과 captures/f01.json(tools/preview.py 확인 결과)을 모아
  - mockups_v4.html          한 파일. 포스터(축소본)·글꼴(쓰인 글자만)을 base64로 넣었다. 앱 미리보기·Artifact용
  - artifact.html            위 파일에서 문서 틀(<html>·<head>·<body>)을 뺀 Artifact 게시용
을 만든다. ?only=f01-home 을 붙이면 그 화면 하나만 375×812로 연다(캡처 확인용).
같은 포스터를 여러 시안이 쓰므로, 이미지는 한 번만 넣고 페이지가 열릴 때 제자리에 채운다.
"""
import base64, io, json, re, html
from pathlib import Path
from fontTools import subset
from fontTools.ttLib import TTFont
from PIL import Image

ROOT = Path(__file__).resolve().parent
FULL = ROOT.parent / "mockups_2026-11-26_v2" / "fonts_full"
V2CAP = ROOT.parent / "mockups_2026-11-26_v2" / "captures"
NOW = ROOT.parent.parent / "plan" / "design_plan"
IMG_MAX_W = 480

FACES = [  # (family, weight, file)
    ("PT", "400", "Pretendard-Regular.ttf"), ("PT", "500", "Pretendard-Medium.ttf"), ("PT", "600", "Pretendard-SemiBold.ttf"),
    ("PT", "700", "Pretendard-Bold.ttf"), ("PT", "800", "Pretendard-ExtraBold.ttf"), ("BHS", "400", "BlackHanSans-Regular.ttf"),
    ("GB", "400", "GowunBatang-Regular.ttf"), ("GB", "700", "GowunBatang-Bold.ttf"), ("DH", "400", "DoHyeon-Regular.ttf"),
    ("SG", "300 700", "SpaceGrotesk-VF.ttf"), ("PX", "500", "IBMPlexMono-Medium.ttf"), ("PX", "600", "IBMPlexMono-SemiBold.ttf"),
]


def font_face_css(text):
    out = []
    for fam, w, f in FACES:
        opts = subset.Options(); opts.flavor = "woff2"; opts.layout_features = ["*"]; opts.notdef_outline = True
        font = TTFont(FULL / f)
        s = subset.Subsetter(opts); s.populate(text=text); s.subset(font)
        font.flavor = "woff2"; buf = io.BytesIO(); font.save(buf)
        b64 = base64.b64encode(buf.getvalue()).decode()
        out.append(f'@font-face{{font-family:"{fam}";src:url("data:font/woff2;base64,{b64}") format("woff2");font-weight:{w};font-display:block}}')
    return "\n".join(out)


def img_data(path: Path, max_w=IMG_MAX_W):
    im = Image.open(path).convert("RGBA")
    if im.width > max_w:
        im = im.resize((max_w, round(im.height * max_w / im.width)), Image.LANCZOS)
    if path.name == "logo.png":
        buf = io.BytesIO(); im.save(buf, "PNG"); return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()
    bg = Image.new("RGBA", im.size, (255, 255, 255, 255)); bg.alpha_composite(im)
    buf = io.BytesIO(); bg.convert("RGB").save(buf, "WEBP", quality=80, method=6)
    return "data:image/webp;base64," + base64.b64encode(buf.getvalue()).decode()


PAGE_CSS = """
.pg{--ink:#18181B;--soft:#5B5B63;--line:#D9D9DE;--bg:#F4F4F2;background:var(--bg);color:var(--ink);font-family:"PT",sans-serif;font-size:15px;line-height:1.6;word-break:keep-all}
.pg *{box-sizing:border-box}
.pg-in{max-width:1280px;margin:0 auto;padding-block:32px 96px;padding-left:max(16px,env(safe-area-inset-left,0px));padding-right:max(16px,env(safe-area-inset-right,0px))}
.pg h1,.pg h2,.pg h3,.pg p{margin:0}
.pg-meta{font-size:13px;font-weight:600;color:var(--soft)}
.pg-h1{font-size:40px;font-weight:800;line-height:1.15;letter-spacing:-.02em;margin-top:6px;text-wrap:balance}
.pg-lead{max-width:78ch;font-size:16px;margin-top:12px}
.pg-rules{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));margin-top:20px}
.pg-rules div{background:#fff;border:1px solid var(--line);border-radius:12px;padding:14px 16px;font-size:14px}
.pg-rules b{display:block;font-size:15px;margin-bottom:4px}
.pg-toc{display:flex;flex-wrap:wrap;gap:8px;margin-top:20px}
.pg-toc a{font-size:14px;font-weight:700;color:var(--ink);text-decoration:none;background:#fff;border:1px solid var(--line);border-radius:999px;padding:6px 12px}
.pg-toc a:focus-visible,.pg-toc a:hover{border-color:var(--ink)}
.pg-now{margin-top:36px;display:flex;gap:16px;flex-wrap:wrap;align-items:flex-start}
.pg-now figure{margin:0}
.pg-now img{width:180px;height:auto;border-radius:10px;border:1px solid var(--line);display:block}
.pg-now figcaption{font-size:12.5px;color:var(--soft);margin-top:6px;max-width:180px}
.pg-sec{margin-top:64px;border-top:2px solid var(--ink);padding-top:20px;scroll-margin-top:16px}
.pg-sec-h{display:flex;align-items:baseline;gap:14px;flex-wrap:wrap}
.pg-no{font-family:"SG",sans-serif;font-weight:700;font-size:40px;line-height:1;font-variant-numeric:tabular-nums}
.pg-sec-h h2{font-size:28px;font-weight:800;letter-spacing:-.02em}
.pg-bench{font-size:14px;font-weight:700;color:var(--soft)}
.pg-concept{max-width:80ch;margin-top:8px;font-size:15px}
.pg-sw{display:flex;flex-wrap:wrap;gap:6px 14px;margin-top:10px;font-size:12.5px;color:var(--soft);align-items:center}
.pg-sw span{display:inline-flex;align-items:center;gap:6px}
.pg-sw i{width:16px;height:16px;border-radius:4px;border:1px solid rgba(0,0,0,.18);display:inline-block}
.pg-row{display:flex;gap:28px;margin-top:20px;overflow-x:auto;padding-bottom:8px;align-items:flex-start}
.pg-shot{flex:none;width:379px}
.pg-shot-t{font-size:13px;font-weight:700;color:var(--soft);margin-bottom:6px}
.pg-frame{border:2px solid var(--ink);border-radius:14px;overflow:hidden;width:379px;background:#fff}
.pg-notes{margin:12px 0 0;padding:0;list-style:none;font-size:13.5px;line-height:1.55}
.pg-notes li{position:relative;padding-left:14px;margin-top:5px}
.pg-notes li::before{content:"";position:absolute;left:2px;top:.6em;width:5px;height:5px;border-radius:50%;background:var(--ink)}
.pg-chk{margin-top:10px;font-size:12.5px;background:#fff;border:1px solid var(--line);border-radius:8px;padding:7px 10px;color:var(--ink)}
.pg-pick{margin-top:64px;border-top:2px solid var(--ink);padding-top:20px}
.pg-pick h2{font-size:28px;font-weight:800}
.pg-pick ol{margin:14px 0 0;padding-left:22px;max-width:86ch;display:grid;gap:10px;font-size:15px}
.pg-foot{margin-top:40px;font-size:12.5px;color:var(--soft);max-width:96ch}
body.only{background:#fff}
"""


def main():
    frags = []
    for i in range(1, 2):
        key = f"f{i:02d}"
        p = ROOT / "dirs" / f"{key}.html"
        if not p.exists():
            print("없음:", key); continue
        t = p.read_text(encoding="utf-8")
        meta = json.loads(re.search(r'<script type="application/json" id="meta-%s">(.*?)</script>' % key, t, re.S).group(1))
        body = re.sub(r'<script type="application/json" id="meta-%s">.*?</script>' % key, "", t, flags=re.S)
        style = "\n".join(re.findall(r"<style>(.*?)</style>", body, re.S))
        body = re.sub(r"<style>.*?</style>", "", body, flags=re.S).strip()
        phones = re.findall(r'(<div class="ph [^"]*" data-screen="([^"]+)".*?)(?=<div class="ph [^"]*" data-screen=|\Z)', body, re.S)
        chk = {}
        cj = ROOT / "captures" / f"{key}.json"
        if cj.exists():
            chk = {k: v.get("summary", "") for k, v in json.loads(cj.read_text(encoding="utf-8")).items()}
        frags.append((key, meta, style, phones, chk))

    # 이미지: 한 번만 넣는다
    keys = sorted(set(re.findall(r'src="img/([^"]+)"', "".join(b for _, _, _, ph, _ in frags for b, _ in ph))))
    imgmap = {k: img_data(ROOT / "img" / k) for k in keys}
    now_imgs = {n: img_data(NOW / n, 360) for n in ["design_now_home_top.jpg", "design_now_detail_top.jpg"]}
    V3CAP = ROOT.parent / "mockups_2026-11-26_v3" / "captures"
    ref_imgs = {n: img_data(V3CAP / n, 360) for n in ["e03-home.png", "e01-home.png", "e01-detail.png"]}
    # CSS url('img/…') 도 같은 지도로
    def css_img(m):
        k = m.group(2)
        if k not in imgmap: imgmap[k] = img_data(ROOT / "img" / k)
        return f'url("{imgmap[k]}")'

    sec_html, css_all = [], [PAGE_CSS]
    for key, meta, style, phones, chk in frags:
        css_all.append(re.sub(r"""url\((['"]?)img/([^'")]+)\1\)""", css_img, style))
        sw = "".join(f'<span><i style="background:{html.escape(c)}"></i>{html.escape(c)} {html.escape(n)}</span>' for c, n in meta.get("palette", []))
        fonts = " · ".join({"PT": "Pretendard", "BHS": "Black Han Sans", "GB": "Gowun Batang", "DH": "Do Hyeon", "SG": "Space Grotesk", "PX": "IBM Plex Mono"}.get(f, f) for f in meta.get("fonts", []))
        shots = []
        for block, scr in phones:
            kind = scr.split("-", 1)[1]
            label = {"home": "홈 피드", "map": "«지도» 버튼을 누른 화면", "detail": "행사 상세 (어린이 서커스 쇼)", "venue": "공간 페이지 (김해서부문화센터 · 협약 배지는 표시 예시)", "me": "내 정보 (이름·찜은 예시)"}.get(kind, kind)
            notes = "".join(f"<li>{html.escape(n)}</li>" for n in meta.get("notes", {}).get(kind, []))
            c = chk.get(scr, "")
            block = re.sub(r'src="img/([^"]+)"', lambda m: f'src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" data-img="{m.group(1)}"', block.strip())
            shots.append(f'<div class="pg-shot"><p class="pg-shot-t">{key}-{label}</p><div class="pg-frame">{block}</div>'
                         f'<ul class="pg-notes">{notes}</ul>' + (f'<p class="pg-chk">캡처 확인(375×812): {html.escape(c)}</p>' if c else "") + "</div>")
        sec_html.append(f'<section class="pg-sec" id="{key}"><div class="pg-sec-h"><span class="pg-no">{key[1:]}</span><h2>{html.escape(meta.get("name", key))}</h2>'
                        f'<span class="pg-bench">가져온 것: {html.escape(" · ".join(meta.get("bench", [])))}</span></div>'
                        f'<p class="pg-concept">{html.escape(meta.get("concept", ""))}</p>'
                        f'<div class="pg-sw">{sw}<span>글꼴: {html.escape(fonts)}</span></div>'
                        f'<div class="pg-row">{"".join(shots)}</div></section>')

    toc = "".join(f'<a href="#{k}">{k[1:]} {html.escape(m.get("name", k))}</a>' for k, m, *_ in frags)
    body = f"""<div class="pg"><div class="pg-in">
<p class="pg-meta">pica · 2026.11.26 · 화면 시안 확정본 (운영자 11/26 확정, 코드 반영 전)</p>
<h1 class="pg-h1">피카 화면 확정 시안 — 종이색 · 선반 · 지도 버튼</h1>
<p class="pg-lead">3차 3안에서 운영자가 고른 대로 합쳤습니다. 색은 03(종이색·짙은 초록·명조 제목), 짜임은 01(맨 위 로고·찾기·내 정보 한 줄, 칩 한 줄, 좌우 선반, 맨 위에 포스터를 세운 상세), 지도는 01의 아래 «지도» 버튼 하나만 남기고, 누르면 지도가 아래에서 올라오는 화면을 그렸습니다. 운영자가 이 시안을 확정했고(11/26), 공간 페이지(협약 공간 배지, 기관·단체 아이콘)와 내 정보 화면을 같은 디자인으로 더했습니다. 화면은 필터 «이번 주 + 김해»를 켠 상태이고, 틀 안에서 넘겨 볼 수 있습니다.</p>
<div class="pg-rules">
<div><b>지킨 것</b>필터는 위에 붙는 한 줄 · 첫 화면에 행사 3건 이상 · 카드에 시각·관람료·«피카가 본 이유» · 상세 첫 화면에 제목·기간·장소 · «원본 안내 페이지 열기» 아래 고정 · 가로 넘침 없음</div>
<div><b>바꾸지 않은 원칙</b>확인한 정보만(김해 오늘 6건·이번 주 11건·장소 좌표 모두 11/26 picka.news 공개 데이터) · 포스터는 원본 그대로 · 포스터 없는 행사는 글자 포스터 · AI 그림·이모지 없음 · 큰 기관 행사라고 카드를 키우지 않음</div>
<div><b>알아 둘 것</b>«공연 이미지 준비 중» 안내 그림만 있는 4건은 글자 포스터로 보였습니다(제안). 브랜드 가이드의 까치 우편 4색은 이번에도 따르지 않았습니다. «피카가 본 이유» 문장은 시안용 예시입니다.</div>
</div>
<nav class="pg-toc" aria-label="시안 목록">{toc}</nav>
<div class="pg-now"><figure><img src="{ref_imgs['e03-home.png']}" alt="3차 03 홈"><figcaption>색: 3차 03 «종이색 선반»</figcaption></figure>
<figure><img src="{ref_imgs['e01-home.png']}" alt="3차 01 홈"><figcaption>짜임·지도 버튼: 3차 01 «밝은 선반»</figcaption></figure>
<figure><img src="{ref_imgs['e01-detail.png']}" alt="3차 01 상세"><figcaption>상세 짜임: 3차 01</figcaption></figure><figure><img src="{now_imgs['design_now_home_top.jpg']}" alt="지금 사이트 홈"><figcaption>지금 사이트 홈 (11/26)</figcaption></figure>
<figure><img src="{now_imgs['design_now_detail_top.jpg']}" alt="지금 사이트 상세"><figcaption>지금 사이트 상세 (11/26)</figcaption></figure></div>
{''.join(sec_html)}
<section class="pg-pick"><h2>다음에 정할 것</h2><ol>
<li><b>협약 여부를 어디에 둘지.</b> 지금 DB에는 «협약 맺은 공간·단체» 칸이 없습니다. 배지를 실제로 보이려면 공간·단체 표에 협약 여부(와 맺은 날)를 더해야 합니다.</li>
<li><b>브랜드 가이드 고치기.</b> 확정한 색·글꼴(종이색 #F4EFE6, 짙은 초록 #2E6B4E, Gowun Batang 제목)을 가이드에 먼저 적은 뒤 코드로 옮깁니다.</li>
<li><b>지도 불러오는 방식.</b> 아래 «지도 호출 비용»을 보고, 상세·공간 페이지의 작은 지도를 실제 지도로 할지 그림·링크로 할지.</li>
</ol></section>
<section class="pg-pick"><h2>지도 호출 비용 (네이버 · 카카오, 11/26 공식 요금표)</h2>
<div style="overflow-x:auto;margin-top:14px"><table style="border-collapse:collapse;font-size:14px;min-width:640px">
<thead><tr style="text-align:left;border-bottom:2px solid #18181B"><th style="padding:8px 12px 8px 0">항목</th><th style="padding:8px 12px">네이버 Maps (지금 사이트가 씀)</th><th style="padding:8px 12px">카카오맵 API</th></tr></thead>
<tbody>
<tr style="border-bottom:1px solid #D9D9DE"><td style="padding:8px 12px 8px 0">웹 지도 무료량</td><td style="padding:8px 12px">Dynamic Map 월 6,000,000건 (대표 계정 1개)</td><td style="padding:8px 12px">지도 Web SDK 하루 300,000건 (개발자 계정의 첫 번째 앱만)</td></tr>
<tr style="border-bottom:1px solid #D9D9DE"><td style="padding:8px 12px 8px 0">무료량 넘으면</td><td style="padding:8px 12px">건당 0.1원 (사용한 만큼 월 청구)</td><td style="padding:8px 12px">건당 0.1원 (비즈월렛 연결·유료 설정을 안 했으면 호출이 막힘)</td></tr>
<tr style="border-bottom:1px solid #D9D9DE"><td style="padding:8px 12px 8px 0">정적 지도(그림)</td><td style="padding:8px 12px">Static Map 월 3,000,000건 무료, 넘으면 건당 2원</td><td style="padding:8px 12px">정적 지도 하루 1,000건 무료, 넘으면 건당 2원</td></tr>
<tr><td style="padding:8px 12px 8px 0">옮길 때 드는 일</td><td style="padding:8px 12px">없음 (내 주변 지도·길찾기가 이미 네이버)</td><td style="padding:8px 12px">지도 코드·키·길찾기 링크를 새로</td></tr>
</tbody></table></div>
<p class="pg-foot" style="margin-top:12px">출처: ncloud.com Maps 요금·FAQ, developers.kakao.com 쿼터·카카오맵 공통 안내 (2026-11-26 확인). 두 곳 모두 «1건»이 지도 한 번 띄우기인지 타일 단위인지는 요금 페이지에 적혀 있지 않습니다. 실제 사용량은 각 콘솔에서 확인합니다.</p>
</section>
<p class="pg-foot">행사 정보·장소 좌표: picka.news 공개 데이터(2026-11-26 조회) · 포스터는 각 주최 측과 공연예술통합전산망(KOPIS) 원본(축소본) · 지도는 시안용 도식(실제 길·동네 이름 없음, 핀 위치는 위도·경도 비례) · 글꼴: Pretendard · Gowun Batang · Space Grotesk (모두 OFL)</p>
</div></div>"""

    text = body + "".join(css_all) + "".join(json.dumps(m, ensure_ascii=False) for _, m, *_ in frags)
    fonts = font_face_css("".join(sorted(set(text) | set(chr(c) for c in range(0x20, 0x7F)))))
    shell = (ROOT / "tools" / "shell.css").read_text(encoding="utf-8")
    shell = re.sub(r"@font-face\{[^}]*\}\s*", "", shell)
    script = ("<script>(function(){var M=" + json.dumps(imgmap) + ";"
              "document.querySelectorAll('img[data-img]').forEach(function(i){var s=M[i.getAttribute('data-img')];if(s)i.src=s;});"
              "var q=new URLSearchParams(location.search).get('only');if(!q)return;var el=document.querySelector('[data-screen=\"'+q+'\"]');if(!el)return;"
              "document.body.classList.add('only');document.querySelector('.pg').style.display='none';document.body.prepend(el);})();</script>")
    style = "<style>\n" + fonts + "\n" + shell + "\n" + "\n".join(css_all) + "\n</style>"
    title = "<title>피카 화면 확정 시안</title>"
    (ROOT / "mockups_v4.html").write_text(
        f'<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">{title}{style}</head>'
        f'<body style="margin:0">{body}{script}</body></html>', encoding="utf-8")
    (ROOT / "artifact.html").write_text(
        f'{title}\n<meta name="claude:viewport-fit-sides" content="cover">\n{style}\n<style>body{{background:#F4F4F2}}</style>\n{body}{script}', encoding="utf-8")
    for n in ["mockups_v4.html", "artifact.html"]:
        print(n, f"{(ROOT / n).stat().st_size / 1024 / 1024:.2f} MB")
    print("시안", len(frags), "· 이미지", len(imgmap))


if __name__ == "__main__":
    main()
