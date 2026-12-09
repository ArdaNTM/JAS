"""Owner CLI for exact multi-role drafts, manual approval and offline partial completion."""
from __future__ import annotations

import argparse
from pathlib import Path
import sys

# Production source is shipped alongside Core. Import the permission-neutral
# selection model and receipt checker, never construct a provider or process.
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from aura_core.providers.portrait_production_mcp import PortraitUnavailable
from story_cast_project import encode
from story_portrait_roster_plan import from_inputs, validate_original, verify, write_draft
from story_portrait_roster_status import read_status, verify_remaining, write_remaining


def args_parser():
    parser = argparse.ArgumentParser(description="Yerel portre işleri: her karakter için ayrı onay, otomatik üretim yok.")
    action = parser.add_subparsers(dest="action", required=True)
    for code, help_text in (
        ("hazirla", "Seçilen öyküde ayrı ayrı incelenecek özgün oyuncu taslakları hazırla."),
        ("dogrula", "Seçilen iş sırasının kapalı yerel dosyalarını yeniden doğrula."),
        ("kaynak", "İlk taslağı tam özgün öykü, portreler ve seçim dosyasıyla yeniden eşle."),
        ("durum", "Sadece seçilen tamamlanan paketleri mevcut yerel makbuzlarıyla eşle."),
        ("kalan", "Henüz teslim seçilmeyen işleri aynı dosya izleriyle ayrı bir taslağa çıkar."),
        ("kalan-dogrula", "Kalan taslağın aynı ilk iş sırasından ve kesin teslimlerden geldiğini doğrula."),
    ):
        command = action.add_parser(code, help=help_text)
        if code in ("hazirla", "kaynak"):
            command.add_argument("--oyku", type=Path, required=True)
            command.add_argument("--portreler", type=Path, required=True)
            command.add_argument("--secim", type=Path, required=True)
            command.add_argument("--secim-onayi", required=True)
        if code != "hazirla":
            command.add_argument("--taslak", type=Path, required=True)
            command.add_argument("--taslak-onayi", required=True)
        if code == "kalan-dogrula":
            command.add_argument("--ilk-taslak", type=Path, required=True)
            command.add_argument("--ilk-taslak-onayi", required=True)
        if code in ("durum", "kalan", "kalan-dogrula"):
            command.add_argument("--yerel-cikti-koku", type=Path, required=True)
            command.add_argument("--teslimler", type=Path, required=True)
            command.add_argument("--teslim-onayi", required=True)
        if code in ("hazirla", "kalan"):
            command.add_argument("--cikti", type=Path, required=True)
    return parser


def main():
    parser = args_parser()
    args = parser.parse_args()
    try:
        if args.action == "hazirla":
            draft = from_inputs(args.oyku, args.portreler, args.secim, args.secim_onayi)
            result = write_draft(draft, args.cikti)
            print(f"Yerel portre iş sırası izi (SHA-256): {result}")
            return
        draft = verify(args.taslak, args.taslak_onayi)
        if args.action == "dogrula":
            print("Kapalı yerel iş sırası doğrulandı. Hiçbir onay verilmedi ve üretim başlamadı.")
        elif args.action == "kaynak":
            validate_original(draft, from_inputs(args.oyku, args.portreler, args.secim, args.secim_onayi))
            print("İlk iş sırası üç tam özgün kaynakla doğrulandı. Ayrı yetkili onayı yine gerekli.")
        elif args.action == "durum":
            status = read_status(draft, args.yerel_cikti_koku, args.teslimler, args.teslim_onayi)
            print(encode(status).decode(), end="")
        elif args.action == "kalan-dogrula":
            first = verify(args.ilk_taslak, args.ilk_taslak_onayi)
            verify_remaining(draft, first, args.yerel_cikti_koku, args.teslimler, args.teslim_onayi)
            print("Kalan işler ilk taslak ve seçilen tam yerel teslimlerle doğrulandı. Hiçbir onay taşınmadı.")
        else:
            result = write_remaining(draft, args.yerel_cikti_koku, args.teslimler, args.teslim_onayi,
                                     args.cikti, (args.taslak,))
            print(f"Kalan yerel iş sırası izi (SHA-256): {result}" if result else
                  "Doğrulanan teslim seçiminde kalan iş yok. Yeni taslak hazırlanmadı.")
    except (ValueError, PortraitUnavailable, OSError, TypeError, KeyError) as error:
        parser.exit(2, f"{error}\n")


if __name__ == "__main__":
    main()
