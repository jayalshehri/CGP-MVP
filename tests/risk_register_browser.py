"""Smoke-test the published page implementation with a synthetic risk fixture."""
import json
import sys
from io import BytesIO
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from openpyxl import load_workbook
from playwright.sync_api import sync_playwright, expect
from data_office_browser_fixture import session, profile, API

APP=sys.argv[1]
CHROME=sys.argv[2] if len(sys.argv)>2 else None
STAMP="2026-11-28T07:00:00Z"
BASE=dict(risk_scope="it_assets",risk_owner="مدير تشغيل البنية التحتية والخدمات الرقمية",risk_description="سيناريو اصطناعي للتحقق من المصفوفة والتصدير",
          risk_method="nfcrm_1_2025",identification_date="2026-11-26",assessment_date="2026-11-28",last_assessment_date="2026-11-28",
          risk_cause="سبب تجريبي",threat="تهديد تجريبي",risk_analysis="أثر تجريبي خلال مرحلة انتقالية.",
          inherent_likelihood=4,inherent_impact=5,inherent_score=20,inherent_override=None,residual_likelihood=3,residual_impact=4,residual_score=12,
          residual_verified_at="2026-11-28T08:00:00Z",residual_risk_description="وُثّق وضع المعالجة.",
          current_likelihood=4,current_impact=4,current_assessed_at="2026-11-26T08:00:00Z",current_basis="حماية قائمة",
          target_likelihood=2,target_impact=2,treatment_type="mitigate",treatment_description="خطة اختبار",treatment_owner="فريق التشغيل",
          treatment_result="مرجع الاختبار",action_due_date="2026-11-25",asset_id=None,risk_status="treatment_in_progress",
          notes=None,decision_reference=None,decision_reason=None,decision_review_date=None,next_steps="المتابعة",updated_at=STAMP)
ROWS=[dict(BASE,id=1,risk_code="RISK-DEMO-001",risk_title="خطر تغيير سجلات منصة المعاملات ذات الحساسية العالية"),
      dict(BASE,id=2,risk_code="RISK-DEMO-002",risk_title="خطر انقطاع خدمة الهوية الرقمية",risk_method="legacy_nca_workbook",residual_verified_at=None,current_likelihood=None,current_impact=None,current_basis=None,current_assessed_at=None)]

def install(context, cyber_role="admin"):
    rows=[row.copy() for row in ROWS]
    auth=session("manager")
    context.add_init_script('localStorage.setItem("sb-example-auth-token",'+json.dumps(json.dumps(auth))+');')
    def handle(route):
        request=route.request
        if not request.url.startswith(API):
            return route.continue_()
        headers={"access-control-allow-origin":APP,"access-control-allow-methods":"GET,POST,PATCH,DELETE,OPTIONS",
                 "access-control-allow-headers":"*","access-control-expose-headers":"Content-Range"}
        if request.method=="OPTIONS":
            return route.fulfill(status=204,headers=headers)
        path=urlsplit(request.url).path
        if path=="/auth/v1/user":
            answer=auth["user"]
        elif path=="/rest/v1/profiles":
            answer=dict(profile("manager"), cyber_role=cyber_role)
        elif path=="/rest/v1/cyber_risks":
            if request.method=="PATCH":
                values=request.post_data_json
                assert "id=eq.2" in request.url and "updated_at=eq." in request.url
                rows[1].update(values)
                rows[1]["inherent_score"]=rows[1]["inherent_likelihood"]*rows[1]["inherent_impact"]
                rows[1]["residual_score"]=(rows[1]["residual_likelihood"]*rows[1]["residual_impact"]
                                          if rows[1]["residual_likelihood"] else None)
                answer=rows[1]
            elif request.method=="DELETE":
                query=parse_qs(urlsplit(request.url).query)
                assert query["updated_at"]==["eq."+STAMP]
                if query["id"]==["eq.1"]:
                    return route.fulfill(status=409,headers=headers,json={"code":"23503","message":"linked"})
                assert query["id"]==["eq.2"]
                rows.pop(1)
                answer=[{"id":2}]
            else:
                answer=rows
                headers["Content-Range"]=f"0-{len(rows)-1}/{len(rows)}"
        else:
            answer=[]
            headers["Content-Range"]="*/0"
        return route.fulfill(status=200,headers=headers,json=answer)
    context.route("**/*",handle)

with sync_playwright() as browser:
    chromium=browser.chromium.launch(executable_path=CHROME,args=["--no-sandbox"])
    for width in (1440,820,390):
        context=chromium.new_context(viewport={"width":width,"height":900},accept_downloads=True)
        install(context)
        page=context.new_page()
        page.goto(APP+"/risks")
        expect(page.get_by_text("RISK-DEMO-001",exact=True)).to_be_visible()
        assert page.evaluate("document.documentElement.scrollWidth")<=width
        first=page.get_by_role("row").filter(has_text="RISK-DEMO-001")
        second=page.get_by_role("row").filter(has_text="RISK-DEMO-002")
        expect(first).to_contain_text("12/25")
        expect(first).not_to_contain_text("16/25")
        expect(first).to_contain_text("20/25")
        expect(second).to_contain_text("فريق التشغيل")
        page.get_by_role("button",name="تحليل المخاطر").click()
        dialog=page.get_by_role("dialog")
        dialog.get_by_role("button",name="احتمالية 3، أثر 4، متوسط، 1 مخاطر").click()
        dialog.get_by_role("button",name=ROWS[0]["risk_title"]).click()
        expect(dialog.get_by_text("٣. الخطر المتبقي",exact=True)).to_be_visible()
        expect(dialog.get_by_role("button",name="راجع قرار الإغلاق")).to_be_visible()
        assert page.evaluate("document.documentElement.scrollWidth")<=width
        page.keyboard.press("Escape")
        page.get_by_role("searchbox").fill("RISK-DEMO-001")
        page.get_by_text("تصدير Excel",exact=True).click()
        with page.expect_download() as filtered:
            page.get_by_role("button",name="نتائج البحث (1)").click()
        book=load_workbook(BytesIO(Path(filtered.value.path()).read_bytes()))
        assert book.sheetnames==["سجل المخاطر","ملخص المخاطر","مصفوفة المخاطر"]
        sheet=book.worksheets[0]
        assert sheet.max_column==24 and sheet.max_row==2 and sheet["U2"].value=="متوسط" and sheet["D2"].is_date
        with page.expect_download() as all_rows:
            page.get_by_role("button",name="السجل الكامل (2)").click()
        full=load_workbook(BytesIO(Path(all_rows.value.path()).read_bytes())).worksheets[0]
        assert {full[f"A{i}"].value:full[f"U{i}"].value for i in (2,3)}=={"RISK-DEMO-001":"متوسط","RISK-DEMO-002":"مرتفع"}
        page.get_by_role("searchbox").fill("")
        second.get_by_role("button",name="تقييم الخطر الكامن",exact=True).click()
        baseline=dialog.get_by_role("group",name="الخطر الكامن قبل الحماية",exact=True)
        expect(dialog.locator('[name="current_likelihood"]')).to_have_count(0)
        baseline.get_by_label("الاحتمالية").select_option("4")
        baseline.get_by_label("الأثر").select_option("5")
        with page.expect_response(lambda r: r.request.method=="PATCH") as initial:
            dialog.get_by_role("button",name="حفظ التحديث").click()
        assert initial.value.request.post_data_json["inherent_impact"]==5
        dialog.get_by_text("إجراءات أخرى",exact=True).click()
        dialog.get_by_role("button",name="خطة المعالجة",exact=True).click()
        expect(dialog.locator('[name="target_likelihood"]')).to_have_count(0)
        dialog.get_by_role("textbox",name="خطة المعالجة",exact=True).fill("اختبار المعالجة المنفذة")
        dialog.get_by_label("مسؤول المعالجة").fill("مالك المعالجة التجريبي")
        with page.expect_response(lambda r: r.request.method=="PATCH") as treatment:
            dialog.get_by_role("button",name="حفظ التحديث").click()
        assert "inherent_likelihood" not in treatment.value.request.post_data_json
        dialog.get_by_role("button",name="سجّل المتبقي بعد التحقق").click()
        dialog.get_by_label("الاحتمالية").select_option("2")
        dialog.get_by_role("combobox",name="الأثر",exact=True).select_option("4")
        dialog.get_by_label("نتيجة التحقق ومرجع الدليل").fill("دليل تجريبي")
        dialog.get_by_label("وصف الخطر المتبقي ومبرر الدرجة").fill("التحقق بعد المعالجة")
        with page.expect_response(lambda r: r.request.method=="PATCH") as saved:
            dialog.get_by_role("button",name="حفظ التحديث").click()
        payload=saved.value.request.post_data_json
        assert payload["residual_likelihood"]==2 and "inherent_impact" not in payload
        expect(dialog.get_by_text("٣. الخطر المتبقي",exact=True)).to_be_visible()
        page.keyboard.press("Escape")
        expect(second).to_contain_text("8/25")
        expect(second).to_contain_text("20/25")
        expect(second).to_contain_text("مالك المعالجة التجريبي")
        page.screenshot(path=f"/tmp/cgp-risk-v2-{width}.png",full_page=True)
        first.get_by_role("button",name=ROWS[0]["risk_title"]).click()
        dialog.get_by_role("button",name="حذف الخطر").click()
        dialog.get_by_role("button",name="إلغاء").click()
        expect(dialog.get_by_role("heading",name=ROWS[0]["risk_title"])).to_be_visible()
        dialog.get_by_role("button",name="حذف الخطر").click()
        dialog.get_by_role("button",name="تأكيد الحذف النهائي").click()
        expect(dialog.get_by_role("alert")).to_contain_text("سجلات مرتبطة")
        dialog.get_by_role("button",name="إلغاء").click()
        page.keyboard.press("Escape")
        second.get_by_role("button",name=ROWS[1]["risk_title"]).click()
        dialog.get_by_role("button",name="حذف الخطر").click()
        expect(dialog).to_contain_text("RISK-DEMO-002")
        dialog.get_by_role("button",name="تأكيد الحذف النهائي").click()
        expect(page.get_by_text("تم حذف الخطر RISK-DEMO-002.",exact=True)).to_be_visible()
        expect(second).to_have_count(0)
        expect(first).to_be_visible()
        context.close()
    context=chromium.new_context()
    install(context, cyber_role="cyber_director")
    page=context.new_page()
    page.goto(APP+"/risks")
    page.get_by_role("button",name=ROWS[0]["risk_title"]).click()
    details=page.get_by_role("dialog")
    expect(details.get_by_role("heading",name=ROWS[0]["risk_title"])).to_be_visible()
    expect(details.get_by_role("button",name="حذف الخطر")).to_have_count(0)
    context.close()
    chromium.close()
print("PASS: 1440/820/390, matrix drilldown and XLSX scores, independent inherent, treatment owner and residual saves, admin deletion, cancel and linked risk protection")
