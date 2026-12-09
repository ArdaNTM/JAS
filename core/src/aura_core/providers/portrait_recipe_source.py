"""Identity of the local Python recipe that drives the actual Blender worker.

This is exact trusted source binding, not authenticity or a Blender sandbox.
No imports are executed. Host Python and Blender have their own trust boundary.
"""
from __future__ import annotations

import ast
import hashlib
import json
from pathlib import Path
import re
from typing import Callable

_ENTRY = "portrait_production_worker.py"
_IDENTIFIER = re.compile(r"[A-Za-z_][A-Za-z0-9_]{0,95}")
_SOURCE_MAX = 512_000
_TOTAL_MAX = 4_000_000
_COUNT_MAX = 128


class RecipeSourceChanged(ValueError):
    """The inspected script tree is not a bounded standalone recipe."""


def _imports(source: bytes) -> set[str]:
    inspected = set()
    for node in ast.walk(ast.parse(source)):
        if isinstance(node, ast.Import):
            modules = [entry.name for entry in node.names]
        elif isinstance(node, ast.ImportFrom):
            if node.level or node.module is None:
                raise RecipeSourceChanged("Yerel üretim tarifi bağıl modül kullanıyor.")
            modules = [node.module]
        else:
            continue
        inspected.update(name.split(".")[0] for name in modules)
    return inspected


def portrait_recipe_source_identity(
    scripts: Path, read_exact: Callable[[Path, int], bytes],
) -> str:
    """Bind the entry and its transitively imported, checkout-local Python modules.

    Local imports inside function bodies are significant. Checkout-relative
    names, not workstation paths, identify those modules. Imports absent
    from this root are Python/Blender/runtime dependencies, not recipe files.
    The configured module root contains only trusted packaged sources.
    """
    identities: dict[str, str] = {}
    todo = {_ENTRY}
    total = 0
    while todo:
        filename = min(todo)
        todo.remove(filename)
        if filename in identities:
            continue
        if len(identities) == _COUNT_MAX:
            raise RecipeSourceChanged("Yerel üretim tarifinin kaynak sayısı sınırı aşıyor.")
        raw = read_exact(scripts / filename, _SOURCE_MAX)
        total += len(raw)
        if total > _TOTAL_MAX:
            raise RecipeSourceChanged("Yerel üretim tarifinin kaynakları boyut sınırını aşıyor.")
        identities[filename] = hashlib.sha256(raw).hexdigest()
        try:
            direct = _imports(raw)
        except (SyntaxError, UnicodeError, RecursionError):
            raise RecipeSourceChanged("Yerel üretim tarifinin kaynakları okunamadı.") from None
        for name in direct:
            if not _IDENTIFIER.fullmatch(name):
                raise RecipeSourceChanged("Yerel üretim tarifinde desteklenmeyen modül var.")
            package = scripts / name / "__init__.py"
            if package.exists() or package.is_symlink():
                raise RecipeSourceChanged("Bu yerel üretim tarifi bağımsız Python dosyaları gerektirir.")
            module = scripts / (name + ".py")
            if module.exists() or module.is_symlink():
                todo.add(module.name)
    manifest = json.dumps(identities, sort_keys=True, separators=(",", ":")).encode("ascii")
    return hashlib.sha256(b"aura-portrait-recipe-source-v1\x00" + manifest).hexdigest()
