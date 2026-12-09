"""Focused closed-input checks for immutable local before/after scene witnesses."""
from __future__ import annotations

import unittest

from test_story_cast_project import encode
from story_cast_project import sha
from story_role_scene_witness import Source, check_ids, verify_revision, verify_room_instances


def fixtures():
    premises = "Yarım kalmış bir saatin hikâyesi."
    rooms = [{"id": "giris", "label": "Saat girişi", "kind": "entry", "hook": "Kapı açılır."},
             {"id": "cati", "label": "Gözlem çatısı", "kind": "roof", "hook": "Saate bakılır."}]
    cast = [{"id": f"rol-{i}", "name": f"Kişi {i}", "role": f"Görev {i}", "goal": f"Amaç {i}",
             "location": "giris" if i < 3 else "cati", "height": 1.65} for i in range(1,4)]
    plan = {"surum": 1, "title": "Saat ustası", "premise": premises, "locations": rooms, "characters": cast}
    roles = {"roller":[{"kimlik": row["id"], "rol": row["role"], "amac": row["goal"]} for row in cast]}
    return plan, roles


def as_source(value: dict, padding: bytes = b"") -> Source:
    raw = encode(value) + padding
    return Source(raw,sha(raw),value)


PACKED_ROSTER = b'''[gd_scene load_steps=3 format=3]

[ext_resource type="PackedScene" path="res://karakterler/rol-1.tscn" id="1_a"]
[ext_resource type="PackedScene" path="res://karakterler/rol-2.tscn" id="2_b"]

[node name="VerifiedRoom" type="Node3D"]

[node name="Karakter_rol-1" type="Node3D" parent="." instance=ExtResource("1_a")]
metadata/aura_spawned_character = "rol-1"

[node name="Karakter_rol-2" type="Node3D" parent="." instance=ExtResource("2_b")]
metadata/aura_spawned_character = "rol-2"
'''


class StoryRoleSceneWitnessTests(unittest.TestCase):
    def test_exact_identity_with_a_genuine_supported_scene_change(self):
        before, roles = fixtures()
        after, _ = fixtures()
        after["characters"][0].update(name="Nisan",location="cati")
        after["locations"][0].update(label="Bakım atölyesi",kind="workshop",hook="Kayıt getirildi.")
        verify_revision(as_source(before),as_source(after),before["premise"],roles)

    def test_formatting_different_without_changes_cannot_claim_revision(self):
        plan, roles = fixtures()
        with self.assertRaisesRegex(ValueError,"değişiklik yok"):
            verify_revision(as_source(plan),as_source(plan),plan["premise"],roles)
        with self.assertRaisesRegex(ValueError,"Yalnız dosya biçimi"):
            verify_revision(as_source(plan),as_source(plan,b" "),plan["premise"],roles)

    def test_only_closed_fields_and_source_identities(self):
        before, roles = fixtures()
        for change in (
            lambda plan:plan["characters"][0].update(role="Farklı iş"),
            lambda plan:plan["characters"][0].update(goal="Farklı amaç"),
            lambda plan:plan["characters"][0].update(height=1.8),
            lambda plan:plan["characters"].reverse(),
            lambda plan:plan["locations"][0].update(id="baska"),
            lambda plan:plan["locations"].reverse(),
            lambda plan:plan.update(premise="Farklı bir konu."),
            lambda plan:plan.update(title="Farklı bir başlık"),
        ):
            after, _ = fixtures()
            change(after)
            with self.subTest(after=after), self.assertRaises(ValueError):
                verify_revision(as_source(before),as_source(after),before["premise"],roles)

    def test_selection_is_user_bounded_and_not_a_product_cast_count(self):
        actors={f"rol-{i}" for i in range(1,61)}
        check_ids(["rol-60","rol-1"],actors)
        check_ids([f"rol-{i}" for i in range(1,13)],actors)
        for invalid in ([],["rol-1","rol-1"],["rol-61"],["Kişi 1"],[f"rol-{i}" for i in range(1,14)]):
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                check_ids(invalid,actors)

    def test_resource_declaration_does_not_prove_native_actor_actually_exists(self):
        verify_room_instances(PACKED_ROSTER,["rol-1","rol-2"])
        for invalid in (
            PACKED_ROSTER.replace(b'metadata/aura_spawned_character = "rol-1"', b""),
            PACKED_ROSTER.replace(b'instance=ExtResource("1_a")', b'instance=ExtResource("2_b")'),
            PACKED_ROSTER.replace(b'Karakter_rol-1',b"Karakter_Baska"),
            PACKED_ROSTER.replace(b'metadata/aura_spawned_character = "rol-2"',b'metadata/aura_spawned_character = "rol-1"'),
        ):
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                verify_room_instances(invalid,["rol-1","rol-2"])
