"""Actual offline Chromium authoring/validation/download path; optional Playwright."""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import tempfile

from playwright.sync_api import expect, sync_playwright


if __name__=="__main__":
    core=Path(__file__).resolve().parents[1]
    parser=argparse.ArgumentParser()
    parser.add_argument("--chromium",default="chromium")
    parser.add_argument("--fixture-folder",type=Path,default=core/"tests"/"fixtures")
    parser.add_argument("--output",type=Path,required=True)
    parser.add_argument("--screenshot",type=Path)
    parser.add_argument("--mobile-screenshot",type=Path)
    args=parser.parse_args()
    args.output.resolve().parent.mkdir(parents=True,exist_ok=True)
    script=(core/"tools"/"story-garden-editor"/"index.html").as_uri()
    with sync_playwright() as runtime, tempfile.TemporaryDirectory() as work:
        browser=runtime.chromium.launch(executable_path=args.chromium,args=["--no-sandbox","--disable-dev-shm-usage"])
        context=browser.new_context(accept_downloads=True,viewport={"width":1200,"height":920},locale="tr-TR")
        page=context.new_page()
        forbidden,exceptions=[],[]
        def abort(route):
            forbidden.append(route.request.url)
            route.abort()
        context.route("https://**",abort)
        context.route("http://**",abort)
        page.on("pageerror",lambda exception:exceptions.append(str(exception)))
        page.goto(script)
        expect(page.get_by_role("heading",name="Çatı bahçesi")).to_be_visible()
        expect(page.locator("#download")).to_be_disabled()
        expect(page.locator("#add-left")).to_be_disabled()
        # The real CSP must reject a fetch before it reaches any external network.
        assert page.evaluate("fetch('https://example.invalid/blocked').then(()=>false,()=>true)")
        assert not forbidden

        story=args.fixture_folder/"son-seferin-isigi.json"
        garden=args.fixture_folder/"cati-bahce-onayi.json"
        with page.expect_file_chooser() as picking_story:
            page.get_by_role("button",name="Öykü dosyası seç").press("Enter")
        picking_story.value.set_files(story)
        expect(page.locator("#roof")).to_have_value("cati")
        with page.expect_file_chooser() as picking_garden:
            page.get_by_role("button",name="Bahçe dosyası seç").click()
        picking_garden.value.set_files(garden)
        expect(page.locator("#plants [data-index]")).to_have_count(4)
        expect(page.locator("#download")).to_be_enabled()

        invalid=Path(work)/"yanlis.json"
        invalid.write_bytes(b'{"mekan":"cati","mekan":"avlu"}')
        page.locator("#open-garden").set_input_files(invalid)
        expect(page.locator("#message")).to_contain_text("birden fazla")
        expect(page.locator("#plants [data-index]")).to_have_count(4)
        invalid.write_bytes(b"\xff")
        page.locator("#open-garden").set_input_files(invalid)
        expect(page.locator("#message")).to_contain_text("UTF-8")
        expect(page.locator("#plants [data-index]")).to_have_count(4)

        # Real pointer drag of source specimen.
        point=page.locator("#plants [data-index='0']").bounding_box()
        assert point
        x,y=point["x"]+point["width"]/2,point["y"]+point["height"]*.60
        page.mouse.move(x,y);page.mouse.down();page.mouse.move(x+18,y-13,steps=6);page.mouse.up()
        expect(page.locator("#pid")).to_have_value("mor-sol")
        moved=float(page.locator("#px").input_value())
        assert moved>-55
        page.locator("#plants [data-index='0']").press("Shift+ArrowRight")
        assert float(page.locator("#px").input_value())==moved+5
        page.locator("#undo").click()
        assert float(page.locator("#px").input_value())==moved
        page.locator("#redo").click()
        assert float(page.locator("#px").input_value())==moved+5

        def field(id,value):
            target=page.locator("#"+id)
            target.fill(str(value));target.press("Tab")
        field("px",-12);field("py",52)
        expect(page.locator("#errors")).to_contain_text("24 cm")
        expect(page.locator("#download")).to_be_disabled()
        page.locator("#undo").click(); page.locator("#undo").click()
        expect(page.locator("#download")).to_be_enabled()
        page.locator("#add-right").click()
        expect(page.locator("#plants [data-index]")).to_have_count(5)
        page.locator("#species").select_option("al-yaprak")
        field("height",47)
        assert not page.locator("#irrigation").is_checked()
        page.locator("#irrigation").check()
        if args.screenshot:
            page.screenshot(path=args.screenshot,full_page=True)

        with page.expect_download() as downloaded:
            page.locator("#download").click()
        download=downloaded.value
        assert download.suggested_filename=="bahce-cati.json"
        download.save_as(args.output)
        result=json.loads(args.output.read_bytes())
        assert result["mekan"]=="cati" and result["sulama_yolu"] is True
        assert len(result["bitkiler"])==5
        assert result["bitkiler"][0]["x_cm"]==moved+5
        assert result["bitkiler"][-1]["boy_cm"]==47 and result["bitkiler"][-1]["tur"]=="al-yaprak"
        if args.mobile_screenshot:
            page.set_viewport_size({"width":390,"height":920})
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            page.screenshot(path=args.mobile_screenshot,full_page=True)
        assert not forbidden and not exceptions, (forbidden,exceptions)
        browser.close()
        print(f"PASS Chromium file://: source files, duplicate/UTF-8 rejection, pointer+keys, undo/redo, overlap blocking and local download: {args.output}")
