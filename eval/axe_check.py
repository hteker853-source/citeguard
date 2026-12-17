from playwright.sync_api import sync_playwright
ax=open('/tmp/axe/node_modules/axe-core/axe.min.js').read()
with sync_playwright() as p:
    b=p.chromium.launch(); pg=b.new_context(bypass_csp=True,viewport={"width":1280,"height":900}).new_page(); errs=[]
    pg.on("console",lambda m: errs.append(m.text[:150]) if m.type=="error" else None)
    pg.goto("http://127.0.0.1:8799/",wait_until="networkidle")
    pg.focus("#tab-verify"); pg.keyboard.press("ArrowRight"); pg.wait_for_timeout(300)
    print("focused tab:",pg.evaluate("document.activeElement.id"),"selected:",pg.evaluate("document.querySelector('[aria-selected=true]').id"))
    pg.add_script_tag(content=ax)
    for name in ("evaluation","about","verify"):
        pg.click(f"#tab-{name}"); pg.wait_for_timeout(500)
        r=pg.evaluate("axe.run(document,{runOnly:['wcag2a','wcag2aa','wcag21aa','wcag22aa']})")
        print(name,"violations",[(v['id'],len(v['nodes'])) for v in r['violations']])
    print("console errors",errs)
