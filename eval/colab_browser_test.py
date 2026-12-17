import subprocess, time, textwrap
def sh(c, t=900):
    r = subprocess.run(c, shell=True, capture_output=True, text=True, timeout=t); print((r.stdout + r.stderr)[-1800:])
sh("cd /content && rm -rf web && mkdir web && tar xzf dist.tgz -C web && pip -q install playwright >/dev/null 2>&1 && playwright install --with-deps chromium >/dev/null 2>&1; echo installed")
srv = subprocess.Popen("cd /content/web/dist && python3 -m http.server 8123", shell=True)
time.sleep(2)
test = textwrap.dedent('''
from playwright.sync_api import sync_playwright
import re
TEXT = """Self-attention networks do not need recurrence; the model dispenses with recurrence and convolutions entirely (Vaswani et al., 2017). Residual networks make very deep networks harder to optimize and degrade accuracy (He et al., 2016).

References
Vaswani, A., Shazeer, N., Parmar, N., Uszkoreit, J., Jones, L., Gomez, A. N., Kaiser, L., & Polosukhin, I. (2017). Attention Is All You Need. Advances in Neural Information Processing Systems. https://doi.org/10.48550/arXiv.1706.03762
He, K., Zhang, X., Ren, S., & Sun, J. (2016). Deep Residual Learning for Image Recognition. https://doi.org/10.1109/CVPR.2016.90"""
with sync_playwright() as p:
    b = p.chromium.launch(); g = b.new_page(viewport={"width": 1280, "height": 900}); log = []
    g.on("pageerror", lambda e: log.append(str(e)))
    g.goto("http://localhost:8123/"); g.wait_for_selector("h1")
    g.locator("textarea").fill(TEXT)
    g.get_by_text("Optional settings").click()
    g.get_by_role("button", name=re.compile("Load claim-check model")).click()
    g.get_by_role("button", name=re.compile("Claim-check model active|unavailable")).wait_for(timeout=420000)
    print("nli button:", g.get_by_role("button", name=re.compile("Claim-check model")).inner_text())
    g.get_by_role("button", name="Verify references").click()
    g.wait_for_selector("text=Claim check", timeout=240000); g.wait_for_timeout(15000)
    print([t for t in g.locator("p:has-text('Claim check')").all_inner_texts()])
    g.screenshot(path="/content/claimcheck.png", full_page=True); print("errors", log[:3]); b.close()
''')
open("/content/t.py", "w").write(test)
sh("cd /content && python3 t.py", 1200)
srv.terminate()
