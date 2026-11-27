// node capture.js [base] : 로컬 운영 빌드(기본 http://localhost:3002)를 375×812로 찍는다. 로그인 안 한 상태
const puppeteer = require('F:/projects/html-to-video/node_modules/puppeteer-core');
const path = require('path'), fs = require('fs'), os = require('os');
const BASE = process.argv[2] || 'http://localhost:3002';
const OUT = __dirname;
const IG_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 345.0.0.0.0 (iPhone14,5; iOS 17_5; ko_KR; ko; scale=3.00; 1170x2532)';
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: 'new', userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'r023-')), args: ['--no-first-run'] });
  const p = await b.newPage();
  await p.setViewport({ width: 375, height: 812, deviceScaleFactor: 2 });
  const go = async (u) => { await p.goto(BASE + u, { waitUntil: 'networkidle2', timeout: 90000 }); await sleep(1200); };
  const shot = async (n) => { await p.screenshot({ path: path.join(OUT, n) }); console.log('saved', n); };
  const ox = async () => p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

  await go('/'); await shot('home_top.png'); console.log(' overflowX', await ox());
  await p.evaluate(() => window.scrollBy(0, 900)); await sleep(700); await shot('home_scrolled.png');
  await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await sleep(700); await shot('home_bottom.png');
  await go('/?date=all'); await shot('home_all.png');
  await go('/partners');
  await p.evaluate(() => { const el = document.getElementById('join') || [...document.querySelectorAll('h2')].find(h => h.innerText.includes('동의')); if (el) el.scrollIntoView({ block: 'start' }); window.scrollBy(0, -64); }); await sleep(700);
  await shot('partners_join.png');
  await p.evaluate(() => { const bt = [...document.querySelectorAll('a,button')].find(e => /로그인하고 보내기/.test(e.innerText)); if (bt) bt.scrollIntoView({ block: 'center' }); }); await sleep(600);
  await shot('partners_join_bottom.png');
  await go('/tip'); await shot('tip.png');
  const ev = await (async () => { await go('/'); return p.evaluate(() => { const a = document.querySelector('a[href^="/events/"]'); return a ? a.getAttribute('href') : null; }); })();
  if (ev) { await go(ev); await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await sleep(700); await shot('detail_bottom.png'); }
  await p.setUserAgent(IG_UA); await go('/login'); await shot('login_inapp.png');
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
