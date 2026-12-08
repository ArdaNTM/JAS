"""Actual offline garden review, exact download, and returned Blender proof."""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


if __name__=="__main__":
    core=Path(__file__).resolve().parents[1]
    parser=argparse.ArgumentParser()
    parser.add_argument("--chromium",default="chromium")
    parser.add_argument("--output",type=Path,required=True)
    parser.add_argument("--package",type=Path)
    parser.add_argument("--screenshot",type=Path)
    args=parser.parse_args()
    fixtures=core/"tests"/"fixtures"
    story=fixtures/"son-seferin-isigi.json"
    seed=fixtures/"cati-bahce-onayi.json"
    with sync_playwright() as runtime:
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
        page.goto((core/"tools"/"story-garden-editor"/"index.html").as_uri())
        expect(page.locator("#review-prepare")).to_be_disabled()
        expect(page.locator("#pick-result")).to_be_disabled()
        page.locator("#story").set_input_files(story)
        expect(page.locator("#roof")).to_have_value("cati")
        page.locator("#open-garden").set_input_files(seed)
        expect(page.locator("#review-prepare")).to_be_enabled()
        page.locator("#review-prepare").click()
        expect(page.locator("#review-command")).to_be_visible()
        # A previous on-screen review must not survive changing approved bytes.
        page.locator("#px").fill("-45")
        page.locator("#px").press("Tab")
        expect(page.locator("#review-command")).not_to_be_visible()
        expect(page.locator("#pick-result")).to_be_disabled()
        expect(page.locator("#review-message")).to_contain_text("Plan değişti")
        page.locator("#review-prepare").click()
        expect(page.locator("#review-command")).to_be_visible()
        with page.expect_download() as downloaded:
            page.locator("#download").click()
        downloaded.value.save_as(args.output)
        garden_sha=hashlib.sha256(args.output.read_bytes()).hexdigest()
        story_sha=hashlib.sha256(story.read_bytes()).hexdigest()
        command=page.locator("#review-command").input_value()
        assert command==(
            f"python core/scripts/story_narrative_review.py uret --plan plan.json --onay {story_sha} "
            f"--cikti kendi-bahcem --ayrintili-mekan --bahce-plani bahce-cati.json --bahce-onayi {garden_sha} "
            "--sahne-isigi gunduz")
        assert json.loads(args.output.read_bytes())["bitkiler"][0]["x_cm"]==-45

        if args.package:
            manifest=args.package/"manifest.json"
            altered=json.loads(manifest.read_bytes())
            altered["brief_sha256"]="0"*64
            page.locator("#result-file").set_input_files({
                "name":"manifest.json","mimeType":"application/json","buffer":json.dumps(altered).encode()})
            expect(page.locator("#artifact-results")).to_contain_text("eşleşmiyor")
            expect(page.locator("#pick-glb")).to_be_disabled()
            page.locator("#result-file").set_input_files(manifest)
            expect(page.locator("#artifact-results")).to_contain_text("izleriyle eşleşiyor")
            expect(page.locator("#pick-glb")).to_be_enabled()
            glb=args.package/"mekan-cati.glb"
            altered=bytearray(glb.read_bytes());altered[-1]^=1
            page.locator("#glb-file").set_input_files({
                "name":glb.name,"mimeType":"model/gltf-binary","buffer":bytes(altered)})
            expect(page.locator("#artifact-results")).to_contain_text("boyutu veya izi")
            page.locator("#glb-file").set_input_files(glb)
            expect(page.locator("#artifact-results")).to_contain_text("4 bitki, 12 ayrı parça")
            png=args.package/"mekan-cati-ayrinti.png"
            page.locator("#shot-file").set_input_files(png)
            expect(page.locator("#result-preview")).to_be_visible()
            expect(page.locator("#result-image")).to_have_js_property("naturalWidth",720)
            expect(page.locator("#artifact-results")).to_contain_text("PNG karesinin dosya izi doğrulandı")
            if args.screenshot:page.screenshot(path=args.screenshot,full_page=True)
            page.locator("#irrigation").check()
            expect(page.locator("#result-preview")).not_to_be_visible()
            expect(page.locator("#pick-shot")).to_be_disabled()
        assert not forbidden and not exceptions,(forbidden,exceptions)
        browser.close()
        print(f"PASS Chromium file://: valid handoff & exact download, edit invalidation, "
              f"returned Blender GLB/PNG verified={bool(args.package)}, garden digest={garden_sha}")
