"""Actual offline AURA 3D view of verified, locally generated Blender GLB."""
from __future__ import annotations

import argparse
from pathlib import Path
import re
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


if __name__=="__main__":
    root=Path(__file__).resolve().parents[2]
    parser=argparse.ArgumentParser()
    parser.add_argument("--url",default="http://127.0.0.1:5289/")
    parser.add_argument("--chromium",default="chromium")
    parser.add_argument("--package",type=Path,required=True)
    parser.add_argument("--screenshot",type=Path)
    args=parser.parse_args()
    base=urlsplit(args.url)
    if base.scheme!="http" or base.hostname!="127.0.0.1" or not base.port or base.username or base.password:
        parser.error("--url must be an explicit HTTP 127.0.0.1 test origin.")
    fixtures=root/"core"/"tests"/"fixtures"
    with sync_playwright() as runtime:
        browser=runtime.chromium.launch(executable_path=args.chromium,args=["--no-sandbox","--disable-dev-shm-usage",
            "--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"])
        context=browser.new_context(viewport={"width":1280,"height":920},locale="tr-TR")
        page=context.new_page()
        forbidden,child_network=[],[]
        def local_only(route):
            candidate=urlsplit(route.request.url)
            if (candidate.scheme,candidate.netloc)==(base.scheme,base.netloc):route.continue_()
            else:forbidden.append(route.request.url);route.abort()
        context.route(re.compile(r"^https?://"),local_only)
        page.on("request", lambda r: child_network.append(r.url)
                if r.frame != page.main_frame and r.url.startswith(("http:","https:")) else None)
        page.goto(args.url)
        page.get_by_role("button",name="Ayarlar ve araçlar",exact=True).click()
        page.get_by_role("button",name="Görüntü stüdyosu",exact=True).click()
        page.get_by_role("button",name="Çatı bahçesi düzenleyicisini aç").click()
        frame=page.frame_locator('iframe[title="Çatı bahçesi çalışma alanı"]')
        expect(frame.get_by_role("heading",name="Çatı bahçesi",exact=True)).to_be_visible(timeout=20000)
        frame.locator("#story").set_input_files(fixtures/"son-seferin-isigi.json")
        expect(frame.locator("#roof")).to_have_value("cati")
        frame.locator("#open-garden").set_input_files(fixtures/"cati-bahce-onayi.json")
        frame.locator("#review-prepare").click()
        expect(frame.locator("#review-command")).to_be_visible()
        frame.locator("#result-file").set_input_files(args.package/"manifest.json")
        expect(frame.locator("#artifact-results")).to_contain_text("izleriyle eşleşiyor")
        opening=frame.locator("#open-garden-geometry")
        expect(opening).to_be_disabled()
        glb=args.package/"mekan-cati.glb"
        corrupted=bytearray(glb.read_bytes());corrupted[-1]^=1
        frame.locator("#glb-file").set_input_files({"name":glb.name,"mimeType":"model/gltf-binary","buffer":bytes(corrupted)})
        expect(frame.locator("#artifact-results")).to_contain_text("boyutu veya izi")
        expect(opening).to_be_disabled()
        frame.locator("#glb-file").set_input_files(glb)
        expect(opening).to_be_enabled()
        opening.click()
        canvas=frame.locator("#garden-view canvas")
        expect(canvas).to_have_attribute("data-drawn","true",timeout=20000)
        original=canvas.screenshot()
        frame.locator("#garden-yaw").evaluate("(el) => { el.value = '117'; el.dispatchEvent(new Event('input',{bubbles:true})); }")
        altered=canvas.screenshot()
        assert altered!=original,"orbit must change actual rendered pixels"
        choices=frame.locator("#garden-mesh option").all_text_contents()
        chosen=next(label for label in choices if "mor-sol" in label and "Bahçe yaprağı" in label)
        frame.locator("#garden-mesh").select_option(label=chosen)
        expect(frame.locator("#garden-material")).to_contain_text("Dar yaprak damarları")
        expected=canvas.screenshot()
        frame.locator("#garden-isolate").check()
        expect(frame.locator("#garden-mesh-status")).to_contain_text("tek başına")
        assert canvas.screenshot()!=expected,"isolation must change actual rendered pixels"
        frame.locator("#garden-isolate").uncheck()
        if args.screenshot: canvas.screenshot(path=args.screenshot)
        frame.locator("#close-garden-geometry").click()
        expect(frame.locator("#garden-view")).not_to_be_visible()
        opening.click()
        expect(canvas).to_have_attribute("data-drawn","true")
        frame.locator("#irrigation").check()
        expect(frame.locator("#garden-view")).not_to_be_visible()
        expect(opening).to_be_disabled()
        assert not child_network, child_network
        browser.close()
        print(f"PASS Chromium AURA: actual pixels orbit/isolate, named mesh/material, bad digest blocked, lifecycle safe. {len(choices)-1} local parts; child HTTP requests={len(child_network)}, host intercepted={len(forbidden)}.")
