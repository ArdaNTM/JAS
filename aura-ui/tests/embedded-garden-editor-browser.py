"""Loopback AURA route, isolated iframe, exact reviewed local plan download."""
from __future__ import annotations

import argparse
import hashlib
import json
import re
from urllib.parse import urlsplit
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


if __name__=="__main__":
    root=Path(__file__).resolve().parents[2]
    parser=argparse.ArgumentParser()
    parser.add_argument("--url",default="http://127.0.0.1:5289/")
    parser.add_argument("--chromium",default="chromium")
    parser.add_argument("--output",type=Path,required=True)
    parser.add_argument("--screenshot",type=Path)
    parser.add_argument("--mobile-screenshot",type=Path)
    args=parser.parse_args()
    url=urlsplit(args.url)
    if url.scheme!="http" or url.hostname!="127.0.0.1" or not url.port or url.username or url.password:
        parser.error("--url must be an explicit HTTP 127.0.0.1 test origin.")
    expected_origin=(url.scheme,url.netloc)
    fixtures=root/"core"/"tests"/"fixtures"
    story=fixtures/"son-seferin-isigi.json"
    seed=fixtures/"cati-bahce-onayi.json"
    selection='iframe[title="Çatı bahçesi çalışma alanı"]'

    with sync_playwright() as runtime:
        browser=runtime.chromium.launch(executable_path=args.chromium,args=["--no-sandbox","--disable-dev-shm-usage"])
        context=browser.new_context(accept_downloads=True,viewport={"width":1280,"height":920},locale="tr-TR")
        page=context.new_page()
        forbidden,exceptions,child_network=[],[],[]
        def local_only(route):
            candidate=urlsplit(route.request.url)
            if (candidate.scheme,candidate.netloc)==expected_origin:
                route.continue_()
            else:
                forbidden.append(route.request.url)
                route.abort()
        context.route(re.compile(r"^https?://"),local_only)
        page.on("pageerror",lambda exception:exceptions.append(str(exception)))
        page.on("request", lambda r: child_network.append(r.url)
                if r.frame != page.main_frame and r.url.startswith(("http:","https:")) else None)
        page.goto(args.url)
        def drawer():
            page.get_by_role("button",name="Ayarlar ve araçlar",exact=True).click()
            page.get_by_role("button",name="Görüntü stüdyosu",exact=True).click()
        drawer()
        expect(page.locator(selection)).to_have_count(0)
        page.get_by_role("button",name="Çatı bahçesi düzenleyicisini aç").press("Enter")
        expect(page.locator(selection)).to_have_attribute("sandbox","allow-scripts allow-downloads allow-modals")
        frame=page.frame_locator(selection)
        expect(frame.get_by_role("heading",name="Çatı bahçesi",exact=True)).to_be_visible(timeout=20000)
        child=next(f for f in page.frames if f.url=="about:srcdoc")
        isolated=child.evaluate("""() => {
          try { void parent.document; return false; } catch { return true; }
        }""")
        assert isolated
        assert child.evaluate("Boolean(crypto.subtle)")
        assert child.evaluate("fetch('https://example.invalid/blocked').then(()=>false,()=>true)")
        assert child.evaluate("window.open('about:blank') === null")
        assert page.url==args.url
        features=child.evaluate("""() => ['camera','microphone','geolocation'].map(
            x => document.featurePolicy?.allowsFeature(x))""")
        assert all(result is not True for result in features)
        assert "https://example.invalid/blocked" not in forbidden and not child_network, (forbidden,child_network)

        closer=page.get_by_role("button",name="Bahçe düzenleyicisini kapat")
        closer.focus()
        page.keyboard.press("Tab")
        expect(frame.get_by_role("button",name="Öykü dosyası seç")).to_be_focused()
        page.keyboard.press("Shift+Tab")
        expect(closer).to_be_focused()
        closer.press("Enter")
        expect(page.locator(selection)).to_have_count(0)
        expect(page.get_by_role("button",name="Çatı bahçesi düzenleyicisini aç")).to_be_focused()
        page.get_by_role("button",name="Çatı bahçesi düzenleyicisini aç").press("Enter")
        expect(frame.get_by_role("button",name="Öykü dosyası seç")).to_be_visible()
        child=next(f for f in page.frames if f.url=="about:srcdoc")

        frame.locator("#story").set_input_files(story)
        expect(frame.locator("#roof")).to_have_value("cati")
        frame.locator("#open-garden").set_input_files(seed)
        expect(frame.locator("#plants [data-index]")).to_have_count(4)
        frame.locator("#px").fill("-41")
        frame.locator("#px").press("Tab")
        frame.get_by_role("button",name="Onay izlerini hesapla").click()
        expect(frame.locator("#review-command")).to_be_visible()
        with page.expect_download() as downloaded:
            frame.get_by_role("button",name="Bahçe planını indir").click()
        downloaded.value.save_as(args.output)
        garden_sha=hashlib.sha256(args.output.read_bytes()).hexdigest()
        assert garden_sha in frame.locator("#review-command").input_value()
        assert json.loads(args.output.read_bytes())["bitkiler"][0]["x_cm"]==-41
        if args.screenshot:page.screenshot(path=args.screenshot,full_page=True)
        page.set_viewport_size({"width":390,"height":844})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        assert child.evaluate("document.documentElement.scrollWidth <= innerWidth")
        if args.mobile_screenshot:page.screenshot(path=args.mobile_screenshot,full_page=True)

        # Closing the existing drawer removes the entire isolated working copy.
        page.get_by_role("button",name="Kapat",exact=True).first.click()
        expect(page.locator(selection)).to_have_count(0)
        op=page.get_by_role("button",name="Görüntü stüdyosu",exact=True)
        if not op.is_visible():page.get_by_role("button",name="Ayarlar ve araçlar",exact=True).click()
        op.click()
        page.get_by_role("button",name="Çatı bahçesi düzenleyicisini aç").click()
        expect(page.frame_locator(selection).locator("#story-name")).to_have_text("Henüz öykü açılmadı.")
        assert not exceptions and not child_network, (exceptions,forbidden,child_network)
        if forbidden: print("Host off-origin requests intercepted/aborted:", sorted(set(forbidden)))
        browser.close()
        print(f"PASS AURA drawer: isolated origin, CSP/no network/devices/popups, actual reviewed download {garden_sha}, no session data after close.")
