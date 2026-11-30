"""UI checks against a mocked Supabase API. No live records are used."""
import json
import re
import sys
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect
from data_office_browser_fixture import session, profile, API

APP=sys.argv[1]
BROWSER=sys.argv[2] if len(sys.argv)>2 else None
C=[{"id":10,"code":"1-1-1","title":"استراتيجية الأمن السيبراني طويلة لاختبار التفاف العرض"},
   {"id":11,"code":"1-1-2","title":"متابعة تنفيذ استراتيجية الأمن السيبراني"}]
ID="00000000-0000-4000-8000-000000000111"

def install(context, admin):
    state={"job":None}
    for name in (urlsplit(API).hostname.split(".")[0],):
        context.add_init_script("localStorage.setItem("+json.dumps(f"sb-{name}-auth-token")+","+json.dumps(json.dumps(session("manager")))+");")
    context.add_init_script("delete window.showSaveFilePicker")
    def handle(route):
        rq=route.request
        u=urlsplit(rq.url)
        if not rq.url.startswith(API):
            return route.continue_()
        headers={"access-control-allow-origin":APP,"access-control-allow-methods":"GET,POST,OPTIONS","access-control-allow-headers":"*"}
        if rq.method=="OPTIONS":
            return route.fulfill(status=204,headers=headers)
        if u.path=="/auth/v1/user":
            answer=session("manager")["user"]
        elif u.path=="/rest/v1/profiles":
            answer=dict(profile("manager"),role="admin" if admin else "control_owner")
        elif u.path=="/rest/v1/rpc/audit_evidence_package":
            cmd=rq.post_data_json
            mode=cmd.get("p",{}).get("scope",{}).get("mode","audit")
            if cmd["action"]=="catalog":
                answer=C
            elif cmd["action"]=="list":
                answer=[state["job"]] if state["job"] else []
            elif cmd["action"]=="preview":
                ids=cmd["p"]["scope"]["ids"]
                filtered=[c for c in C if not ids or c["id"] in ids]
                answer={"controls":filtered,"fingerprint":"a"*64,"items":[{"code":"1-1-1","name":"دليل تجريبي طويل لاختبار معاينة الملف.pdf","controlId":10,"evidenceId":9,"decision":"accepted"}] if filtered[0]["id"]==10 else [],"excluded":[],"missing":[c for c in filtered if c["id"]!=10]}
            elif cmd["action"]=="create":
                state["job"]={"id":ID,"status":"queued","from":"2026-01-01","to":"2026-11-30","mode":mode,"count":1,"createdAt":"2026-11-30T17:00:00Z","expiresAt":"2026-12-01T17:00:00Z","failure":None}
                answer={"id":ID}
            else:
                raise AssertionError(cmd["action"])
        elif u.path=="/functions/v1/audit-evidence-export":
            action=rq.post_data_json["action"]
            if action=="download":
                return route.fulfill(status=200,headers={**headers,"content-type":"application/zip"},body=b"zip-transport-test")
            state["job"]["status"]="ready"
            return route.fulfill(status=202,headers=headers,json={"status":"building"})
        else:
            answer=[]
        return route.fulfill(status=200,headers=headers,json=answer)
    context.route("**/*",handle)

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=BROWSER,args=["--no-sandbox"])
    for width in (1440,820,390):
        cx=browser.new_context(viewport={"width":width,"height":900},accept_downloads=True)
        install(cx,True)
        page=cx.new_page()
        page.goto(APP+"/evidence/export")
        expect(page.get_by_role("heading",name="حزمة أدلة التدقيق")).to_be_visible()
        expect(page.get_by_text("فهرس وملخص التدقيق")).to_be_visible()
        assert page.evaluate("document.documentElement.scrollWidth")<=width
        scope=page.get_by_label("الضوابط المطلوبة")
        scope.select_option("sample")
        expect(page.get_by_role("button",name="تجهيز حزمة التدقيق")).to_be_disabled()
        page.get_by_role("checkbox",name=re.compile("1-1-1")).check()
        page.get_by_role("button",name="تجهيز حزمة التدقيق").click()
        expect(page.get_by_role("heading",name="الحزم الأخيرة")).to_be_focused()
        expect(page.get_by_text("جاهزة",exact=True)).to_be_visible()
        with page.expect_download() as ready:
            page.get_by_role("button",name="تنزيل ZIP").click()
        assert Path(ready.value.path()).read_bytes()==b"zip-transport-test"
        page.screenshot(path=f"/tmp/cgp-audit-evidence-{width}.png",full_page=True)
        cx.close()
    cx=browser.new_context()
    install(cx,False)
    page=cx.new_page()
    page.goto(APP+"/evidence/export")
    expect(page.locator("main").get_by_role("alert")).to_contain_text("مدير النظام فقط")
    expect(page.get_by_role("button",name="تنزيل ZIP")).to_have_count(0)
    browser.close()
print("PASS evidence package UI at 1440, 820, 390 and non-admin denial")
