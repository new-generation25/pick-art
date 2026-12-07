"""src.html 의 장마다 PNG 를 뽑는다(스토리 1080x1920, 표지 1080x1080). 실행: python render.py"""
import os
from playwright.sync_api import sync_playwright

here = os.path.dirname(os.path.abspath(__file__))
os.makedirs(os.path.join(here, "png"), exist_ok=True)
with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={"width": 1080, "height": 1920})
    pg.goto("file:///" + os.path.join(here, "src.html").replace("\\", "/"), wait_until="networkidle")
    pg.evaluate("""async () => { const t = document.body.innerText;
        await Promise.race([Promise.all(["700 40px 'Gowun Batang'", "700 40px 'Space Grotesk'", "600 40px 'Pretendard Variable'", "800 40px 'Pretendard Variable'"]
            .map(f => document.fonts.load(f, t))), new Promise(r => setTimeout(r, 15000))]); await document.fonts.ready; }""")
    for el in pg.query_selector_all("[data-name]"):
        el.screenshot(path=os.path.join(here, "png", el.get_attribute("data-name") + ".png"))
    b.close()
print("ok", len(os.listdir(os.path.join(here, "png"))))
