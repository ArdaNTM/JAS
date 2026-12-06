"""Read-only, offline audit of exact AURA candidate refs. This does not plan a merge."""
from __future__ import annotations

import argparse
import itertools
import json
import os
import re
import subprocess
from pathlib import Path

SHA = re.compile(r"[0-9a-f]{40}")
BRANCH = re.compile(r"friday/[a-z0-9]+(?:-[a-z0-9]+)*")


class AuditError(ValueError):
    pass


def git(repo: Path, *args: str, ok: tuple[int, ...] = (0,)) -> subprocess.CompletedProcess[bytes]:
    try:
        result = subprocess.run(
            ["git", "-C", str(repo), *args], stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL, check=False, timeout=15,
            env={**os.environ, "GIT_NO_LAZY_FETCH": "1", "GIT_NO_REPLACE_OBJECTS": "1"},
        )
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise AuditError("Yerel Git okuması tamamlanamadı.") from exc
    if result.returncode not in ok:
        raise AuditError("Yerel Git nesneleri okunamadı.")
    return result


def metadata(path: Path) -> tuple[str, list[dict]]:
    try:
        with path.open("rb") as stream:
            raw = stream.read(16 * 1024 + 1)
        if len(raw) > 16 * 1024:
            raise ValueError
        data = json.loads(raw)
        if not isinstance(data, dict) or set(data) != {"main", "candidates"} or not SHA.fullmatch(data["main"]):
            raise ValueError
        rows = data["candidates"]
        if not isinstance(rows, list) or not 1 <= len(rows) <= 16:
            raise ValueError
        for row in rows:
            if (not isinstance(row, dict) or set(row) != {"pr", "branch", "head"}
                    or type(row["pr"]) is not int or not 1 <= row["pr"] <= 1_000_000
                    or not BRANCH.fullmatch(row["branch"]) or not SHA.fullmatch(row["head"])):
                raise ValueError
        if any(len({row[key] for row in rows}) != len(rows) for key in ("pr", "branch", "head")):
            raise ValueError
        return data["main"], rows
    except (OSError, ValueError, TypeError) as exc:
        raise AuditError("Aday denetim listesi geçersiz.") from exc


def exact_ref(repo: Path, ref: str, expected: str) -> bool:
    found = git(repo, "rev-parse", "--verify", "--quiet", ref + "^{commit}", ok=(0, 1))
    return found.returncode == 0 and found.stdout.strip() == expected.encode("ascii")


def file_delta(repo: Path, left: str, right: str) -> set[bytes]:
    output = git(repo, "diff", "--no-ext-diff", "--no-renames", "--name-only", "-z", left, right, "--").stdout
    return set(filter(None, output.split(b"\0")))


def audit(repo: Path, manifest: Path) -> dict:
    main, rows = metadata(manifest)
    if not exact_ref(repo, "refs/remotes/origin/main", main):
        raise AuditError("Yerel origin/main kaydı eksik veya listeden farklı. Yeniden doğrula.")
    if any(not exact_ref(repo, "refs/remotes/origin/" + row["branch"], row["head"]) for row in rows):
        raise AuditError("En az bir adayın yerel dal ucu eksik veya listeden farklı. Yeniden doğrula.")

    def ancestor(before: str, after: str) -> bool:
        return git(repo, "merge-base", "--is-ancestor", before, after, ok=(0, 1)).returncode == 0

    candidates = []
    overlap = []
    for row in rows:
        number, head = row["pr"], row["head"]
        commit = git(repo, "cat-file", "-p", head).stdout.split(b"\n\n", 1)[0].splitlines()
        parents = [line[7:].decode("ascii") for line in commit if line.startswith(b"parent ")]
        included = [other["pr"] for other in rows if other is not row and ancestor(other["head"], head)]
        proven_on_main = ancestor(head, main)
        based_on_main = ancestor(main, head)
        candidates.append({
            "pr": number, "head": head, "parents": parents, "contains": included,
            "main_relation": "ana dalda" if proven_on_main else "ana daldan ileride" if based_on_main else "ilişki kanıtlanmadı",
            "files_from_main": len(file_delta(repo, main, head)) if based_on_main else None,
        })
    for left, right in itertools.combinations(rows, 2):
        a, b = left["head"], right["head"]
        if ancestor(a, b) or ancestor(b, a):
            continue
        base = git(repo, "merge-base", "--all", a, b, ok=(0, 1)).stdout.decode("ascii").split()
        count = len(file_delta(repo, base[0], a) & file_delta(repo, base[0], b)) if len(base) == 1 else None
        overlap.append({"left": left["pr"], "right": right["pr"], "overlap": count})
    return {"main": main, "candidates": candidates, "shared_paths": overlap}


def main() -> int:
    parser = argparse.ArgumentParser(description="Yerel AURA aday dallarını değişiklik yapmadan denetle.")
    parser.add_argument("manifest", type=Path, help="Kesin dal uçlarını içeren JSON dosyası")
    parser.add_argument("--repo", type=Path, default=Path.cwd(), help="Yerel depo")
    args = parser.parse_args()
    try:
        result = audit(args.repo, args.manifest)
    except AuditError as exc:
        parser.exit(1, f"{exc}\n")
    print(f"Ana dal (yerel izleme kaydı): {result['main']}")
    for row in result["candidates"]:
        includes = ", ".join(f"#{num}" for num in row["contains"]) or "yok"
        print(f"#{row['pr']} {row['head']}: {row['main_relation']}; "
              f"seçili üstsoy adayları: {includes}; ana daldan farklı dosya: "
              f"{row['files_from_main'] if row['files_from_main'] is not None else 'bilinmiyor'}.")
    for pair in result["shared_paths"]:
        if pair["overlap"] is None:
            print(f"#{pair['left']} / #{pair['right']}: tek ortak taban doğrulanamadı.")
        elif pair["overlap"]:
            print(f"#{pair['left']} / #{pair['right']}: ortak tabandan sonra her iki tarafta değişen dosya: {pair['overlap']}.")
    print("Ortak dosyalar çakışma kanıtı değildir. CI, Windows doğrulaması ve yayın bu denetime dahil değildir.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
