"""One reviewed, data-only local HUD preference, with scope-bound undo.

The Core composition (not a proposal, discovery result or HUD) must supply an
isolated local state directory, an authenticated profile scope and explicit
opt-in before applying. This module does not change any live UI settings.
"""
from __future__ import annotations

import re
import sqlite3
import stat
from contextlib import closing, contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Iterator, Literal

_SCHEMA = "aura.local-visual-preference.v1"
_RECIPE = "hud.reduce-motion"
_SCOPE = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}", re.ASCII)
_FILENAME = "local-visual-preferences.sqlite3"

MotionMode = Literal["system", "reduce"]


class VisualPreferenceConflict(RuntimeError):
    """The reviewed revision is no longer current."""


@dataclass(frozen=True, slots=True)
class LocalVisualPreferenceStatus:
    motion_mode: MotionMode = "system"
    revision: int = 0


@dataclass(frozen=True, slots=True)
class LocalMotionPilotStatus:
    motion_mode: MotionMode = "system"
    revision: int = 0
    opted_in: bool = False


PilotAction = Literal["opt_in", "reconcile", "pause", "reset"]


def _motion_for_recipe(recipe: object) -> MotionMode:
    if (
        type(recipe) is not dict
        or len(recipe) != 2
        or any(type(key) is not str for key in recipe)
        or type(recipe.get("schema")) is not str
        or type(recipe.get("recipe")) is not str
        or recipe["schema"] != _SCHEMA
        or recipe["recipe"] != _RECIPE
    ):
        raise ValueError("Unsupported local visual preference recipe")
    return "reduce"


def _validate_scope(scope: str) -> None:
    if type(scope) is not str or _SCOPE.fullmatch(scope) is None:
        raise ValueError("A valid authenticated profile scope is required")


def _validate_revision(revision: int) -> None:
    if type(revision) is not int or revision < 0:
        raise ValueError("A nonnegative preference revision is required")


class LocalVisualPreferenceStore:
    """Only writes its own local database, never app config, code, or user files.

    Keep the supplied directory private to the application, not writable by
    fetched/discovered materials. Never derive it or the scope from a proposal.
    Reads are usable without auto-apply opt-in; rollback remains possible after
    the opt-in is revoked. Scope IDs are supplied by the caller's auth context.
    """

    def __init__(self, state_dir: Path, *, allow_auto_apply: bool = False) -> None:
        if type(allow_auto_apply) is not bool:
            raise TypeError("Setting opt-in must be a boolean")
        if not state_dir.is_absolute() or state_dir.is_symlink() or not state_dir.is_dir():
            raise ValueError("An existing local preference state directory is required")
        self._path = state_dir.resolve(strict=True) / _FILENAME
        self._allow_auto_apply = allow_auto_apply

    def _exists(self) -> bool:
        try:
            mode = self._path.lstat().st_mode
        except FileNotFoundError:
            return False
        if not stat.S_ISREG(mode):
            raise PermissionError("Visual preference state is not a regular file")
        return True

    @staticmethod
    def _read(db: sqlite3.Connection, scope: str) -> LocalVisualPreferenceStatus:
        # An empty database can be observed if the first write has not committed.
        schema = db.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='local_motion'",
        ).fetchone()
        if schema is None:
            return LocalVisualPreferenceStatus()
        row = db.execute(
            "SELECT motion_mode, revision FROM local_motion WHERE scope=?", (scope,),
        ).fetchone()
        if row is None:
            return LocalVisualPreferenceStatus()
        mode, revision = row
        if mode not in {"system", "reduce"} or type(revision) is not int or revision < 1:
            raise RuntimeError("Visual preference state is invalid")
        return LocalVisualPreferenceStatus(mode, revision)

    def status(self, scope: str) -> LocalVisualPreferenceStatus:
        _validate_scope(scope)
        if not self._exists():
            return LocalVisualPreferenceStatus()
        with closing(sqlite3.connect(self._path.as_uri() + "?mode=ro", uri=True, timeout=2)) as db:
            return self._read(db, scope)

    @contextmanager
    def _writer(self) -> Iterator[sqlite3.Connection]:
        self._exists()  # Reject symlinks or special files before opening SQLite.
        with closing(sqlite3.connect(self._path, isolation_level=None, timeout=2)) as db:
            db.execute("BEGIN IMMEDIATE")
            try:
                db.execute(
                    "CREATE TABLE IF NOT EXISTS local_motion ("
                    "scope TEXT PRIMARY KEY NOT NULL, "
                    "motion_mode TEXT NOT NULL CHECK(motion_mode IN ('system', 'reduce')), "
                    "revision INTEGER NOT NULL CHECK(revision > 0))",
                )
                yield db
                db.commit()
            except BaseException:
                db.rollback()
                raise

    def _transition(self, scope: str, mode: MotionMode, *, expected_revision: int) -> LocalVisualPreferenceStatus:
        with self._writer() as db:
            current = self._read(db, scope)
            if current.revision != expected_revision:
                raise VisualPreferenceConflict("Local visual preference changed; review its current status")
            if current.motion_mode == mode:
                return current
            next_revision = current.revision + 1
            self._write_motion(db, scope, mode, next_revision)
            return LocalVisualPreferenceStatus(mode, next_revision)

    @staticmethod
    def _write_motion(db: sqlite3.Connection, scope: str, mode: MotionMode, revision: int) -> None:
        db.execute(
            "INSERT INTO local_motion (scope, motion_mode, revision) VALUES (?, ?, ?) "
            "ON CONFLICT(scope) DO UPDATE SET motion_mode=excluded.motion_mode, revision=excluded.revision",
            (scope, mode, revision),
        )

    def apply(self, scope: str, recipe: object, *, expected_revision: int) -> LocalVisualPreferenceStatus:
        """Select reduced HUD motion; never run code or interpret supplied values."""
        _validate_scope(scope)
        mode = _motion_for_recipe(recipe)
        _validate_revision(expected_revision)
        if not self._allow_auto_apply:
            raise PermissionError("Local visual preference auto-apply is disabled")
        # A stale review of an untouched profile must not create even the database.
        if expected_revision != 0 and not self._exists():
            raise VisualPreferenceConflict("Local visual preference changed; review its current status")
        return self._transition(scope, mode, expected_revision=expected_revision)

    def rollback(self, scope: str, *, expected_revision: int) -> LocalVisualPreferenceStatus:
        """Restore system motion preference for this profile without touching other scopes."""
        _validate_scope(scope)
        _validate_revision(expected_revision)
        if not self._exists():
            if expected_revision != 0:
                raise VisualPreferenceConflict("Local visual preference changed; review its current status")
            return LocalVisualPreferenceStatus()
        return self._transition(scope, "system", expected_revision=expected_revision)

    def motion_pilot_status(self, scope: str) -> LocalMotionPilotStatus:
        """Read a consistent motion and per-profile pilot opt-in snapshot."""
        _validate_scope(scope)
        if not self._exists():
            return LocalMotionPilotStatus()
        with closing(sqlite3.connect(self._path.as_uri() + "?mode=ro", uri=True, timeout=2)) as db:
            db.execute("BEGIN")
            current = self._read(db, scope)
            return LocalMotionPilotStatus(current.motion_mode, current.revision, self._read_opt_in(db, scope))

    @staticmethod
    def _read_opt_in(db: sqlite3.Connection, scope: str) -> bool:
        table = db.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='local_motion_opt_in'",
        ).fetchone()
        return table is not None and db.execute(
            "SELECT 1 FROM local_motion_opt_in WHERE scope=?", (scope,),
        ).fetchone() is not None

    def control_motion_pilot(
        self, scope: str, action: PilotAction, *, expected_revision: int,
    ) -> LocalMotionPilotStatus:
        """Only reconcile the fixed recipe after an explicit per-profile opt-in."""
        _validate_scope(scope)
        _validate_revision(expected_revision)
        if type(action) is not str or action not in {"opt_in", "reconcile", "pause", "reset"}:
            raise ValueError("Unsupported local motion pilot action")
        if action in {"opt_in", "reconcile"} and not self._allow_auto_apply:
            raise PermissionError("Local motion pilot is disabled")
        if not self._exists() and action != "opt_in":
            if expected_revision != 0:
                raise VisualPreferenceConflict("Local motion pilot changed; refresh its status")
            return LocalMotionPilotStatus()
        with self._writer() as db:
            current = self._read(db, scope)
            opted_in = self._read_opt_in(db, scope)
            if current.revision != expected_revision:
                raise VisualPreferenceConflict("Local motion pilot changed; refresh its status")
            mode: MotionMode = current.motion_mode
            next_opt_in = opted_in
            if action == "opt_in":
                next_opt_in = True
            elif action == "reconcile" and opted_in:
                # The only candidate is a reviewed built-in data recipe.
                mode = _motion_for_recipe({"schema": _SCHEMA, "recipe": _RECIPE})
            elif action in {"pause", "reset"}:
                next_opt_in = False
                if action == "reset":
                    mode = "system"
            if mode == current.motion_mode and next_opt_in == opted_in:
                return LocalMotionPilotStatus(mode, current.revision, opted_in)
            revision = current.revision + 1
            self._write_motion(db, scope, mode, revision)
            db.execute("CREATE TABLE IF NOT EXISTS local_motion_opt_in (scope TEXT PRIMARY KEY NOT NULL)")
            if next_opt_in:
                db.execute("INSERT OR IGNORE INTO local_motion_opt_in (scope) VALUES (?)", (scope,))
            else:
                db.execute("DELETE FROM local_motion_opt_in WHERE scope=?", (scope,))
            return LocalMotionPilotStatus(mode, revision, next_opt_in)
