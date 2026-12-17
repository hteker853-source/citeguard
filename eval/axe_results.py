"""axe-core on the RESULTS view (after a real verification run) at desktop and phone width, plus keyboard checks."""
from playwright.sync_api import sync_playwright
ax=open('/tmp/axe/node_modules/axe-core/axe.min.js').read()
REFS="""References
Vaswani, A., Shazeer, N., Parmar, N., Uszkoreit, J., Jones, L., Gomez, A. N., Kaiser, L., & Polosukhin, I. (2017). Attention is all you need. Advances in Neural Information Processing Systems, 30.
Hinton, G. E., Smith, J. R., & Okafor, T. (2021). Recursive gradient folding for sparse transformers. Journal of Machine Learning Research, 22(118), 1-44. https://doi.org/10.5555/fake.2021.118
Watson, J. D., & Crick, F. H. C. (1953). Molecular structure of nucleic acids. Nature, 171, 737-738. https://doi.org/10.1038/171737a0
Lecun, Y., Bengio, Y., & Hinton, G. (2015). Deep learning. Nature, 521, 436-444.
"""
with sync_playwright() as p:
    b=p.chromium.launch(); errs=[]
    for w,h in ((1280,900),(390,844)):
        pg=b.new_context(bypass_csp=True,viewport={"width":w,"height":h}).new_page()
        pg.on("console",lambda m: errs.append(m.text[:150]) if m.type=="error" else None)
        pg.goto("http://127.0.0.1:8799/",wait_until="networkidle")
        pg.fill("#refs",REFS)
        pg.get_by_role("button",name="Verify").first.click() if pg.get_by_role("button",name="Verify").count() else pg.click("button.bg-indigo-800")
        pg.wait_for_selector("text=/Finished|checked|Verified/i",timeout=120000); pg.wait_for_timeout(3000)
        live=pg.evaluate("document.querySelector('[aria-live=polite]')?.textContent")
        pg.add_script_tag(content=ax)
        r=pg.evaluate("axe.run(document,{runOnly:['wcag2a','wcag2aa','wcag21aa','wcag22aa']})")
        print(w,"live region:",live); print(w,"violations",[(v['id'],len(v['nodes']),v['nodes'][0]['html'][:100]) for v in r['violations']])
        # keyboard: first filter button reachable, aria-pressed toggles with Enter
        pg.focus("[aria-pressed]"); pg.keyboard.press("Enter"); pg.wait_for_timeout(200)
        print(w,"pressed toggled:",pg.evaluate("[...document.querySelectorAll('[aria-pressed]')].map(e=>e.getAttribute('aria-pressed')).join(',')"))
        pg.screenshot(path=f"eval/results_view_{w}.png",full_page=False)
    print("console errors",errs)
