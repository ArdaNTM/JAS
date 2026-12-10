from __future__ import annotations

import hashlib
import json
import subprocess
from datetime import datetime, timezone
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]


EXCLUDED_PARTS = {
    ".git",
    ".venv",
    "__pycache__",
    ".pytest_cache",
    "node_modules",
    "dist",
    ".aura-backup",
    ".mypy_cache",
    ".ruff_cache",
    ".tox",
}


# Pin the closed, owner-reviewed local story bake/review graph. Do not glob
# Godot folders: local imports, generated projects and user art are not release
# sources, even when someone accidentally stages them next to the templates.
REQUIRED_LOCAL_STORY_SOURCES = tuple(
    "core/scripts/" + name for name in (
        "build_story_game_assets_blender.py", "create_deformable_character_blender.py",
        "character_costume_blender.py", "character_face_detail_blender.py",
        "character_footwear_blender.py", "character_hands_blender.py",
        "character_portrait_blender.py", "character_iris_detail_blender.py", "character_pupil_craft.py", "story_pupil_craft.py", "character_trouser_blender.py",
        "character_dialogue_blender.py", "story_dialogue_glb.py", "story_dialogue_plan.py",
        "character_haircraft_blender.py", "character_hair_attachment.py", "story_hair_attachment_receipt.py",
        "character_ear_craft.py", "character_ear_evidence.py", "character_lip_craft.py",
        "character_oral_craft.py",
        "character_lid_craft.py", "character_lid_attachment.py", "character_lid_canthus.py",
        "character_lower_face_craft.py",
        "character_neck_craft.py",
        "character_brow_craft.py", "character_blink_craft.py",
        "character_smile_attachment.py", "story_smile_attachment.py",
        "character_gaze_craft.py",
        "story_portrait_roster_plan.py", "story_portrait_roster_review.py", "story_portrait_roster_status.py",
        "story_portrait_review_sheets.py", "story_portrait_review_sheets_blender.py",
        "story_portrait_review_sheets_png.py", "story_portrait_review_sheets_pair.py",
        "story_portrait_review_sheets_silhouette.py", "story_portrait_review_sheets_silhouette_blender.py",
        "story_portrait_review_sheets_silhouette_mask.py",
        "story_portrait_review_sheets_depth.py", "story_portrait_review_sheets_depth_blender.py",
        "story_portrait_review_sheets_depth_map.py",
        "story_portrait_review_sheets_material.py", "story_portrait_review_sheets_material_blender.py",
        "story_portrait_review_sheets_material_values.py",
        "story_portrait_review_sheets_mouth.py", "story_portrait_review_sheets_mouth_blender.py",
        "story_portrait_review_sheets_mouth_values.py",
        "story_portrait_review_sheets_mouth_pixels.py", "story_portrait_review_sheets_mouth_rgb.py",
        "story_portrait_review_sheets_mouth_excerpt.py", "story_portrait_review_sheets_mouth_excerpt_pixels.py",
        "story_portrait_review_sheets_mouth_marks.py", "story_portrait_review_sheets_mouth_marks_pixels.py",
        "story_portrait_review_sheets_mouth_followup.py", "story_portrait_review_sheets_mouth_followup_pixels.py",
        "story_portrait_review_sheets_mouth_followup_board.py", "story_portrait_review_sheets_mouth_followup_board_pixels.py",
        "character_wardrobe_blender.py", "story_costume_plan.py",
        "story_environment_architecture.py", "story_environment_biome.py",
        "story_environment_detail.py", "story_environment_lighting.py",
        "story_role_scene_witness.py", "story_role_route_audit.py",
        "story_garden_plan.py", "story_motion_plan.py", "story_motion_deck.py",
        "story_actor_recipe_preflight.py",
        "story_actor_recipe_review_handoff.py",
        "story_actor_hair_revision_evidence.py",
        "fit_derin_oral_refinement.py", "story_actor_pose_continuity.py",
        "story_actor_oral_revision_evidence.py", "verify_story_actor_oral_continuity_blender.py",
        "verify_story_actor_oral_blender.py", "derive_story_actor_oral_glb.py",
        "derive_story_actor_opaque_skin.py",
        "story_actor_expression_pair_receipt.py", "story_actor_godot_preview.py", "story_actor_review_launch.py", "story_actor_review/review.gd", "story_actor_review/pose_memory.gd",
        "story_actor_review/closeup_views.gd",
        "story_actor_review/iris_trial.gd", "story_actor_review/mouth_trial.gd", "story_actor_review/hair_trial.gd",
        "story_role_handoff.py",
        "story_motion_deck_blender.py", "story_narrative_review.py",
        "story_narrative_ollama.py", "story_cast_project.py", "story_role_proposal.py", "story_role_adoption.py", "story_project_godot.py", "story_project_receipt.py",
        "portrait_production_worker.py", "story_character_face_craft.py", "story_portrait_plan.py", "story_portrait_options.py", "story_character_gaze.py", "story_character_brows.py", "story_character_lids.py", "story_godot_export.py",
        "story_godot/build_scenes.gd", "story_godot/ear_pigment.gd", "story_godot/portrait_review.gd",
        "story_godot/portrait_light_study.gd", "story_godot/portrait_studio_controls.gd",
        "story_godot/project.godot", "story_godot/review.gd",
        "story_godot/review.tscn", "story_godot/verify_scenes.gd",
        "story_staging_plan.py", "story_staging_blender.py", "story_godot/staging.gd",
        "story_practical_light_plan.py", "story_practical_light_blender.py", "story_godot/practical_lights.gd",
        "story_bench_plan.py", "story_bench_blender.py", "story_godot/workbench.gd",
        "story_wall_rack_plan.py", "story_wall_rack_blender.py", "story_godot/wall_rack.gd",
        "story_quest_route_plan.py", "story_quest_route_blender.py", "story_quest_passage_plan.py",
        "story_godot/quest_passages.gd",
        "story_godot/quest_route.gd", "story_godot/quest_route_review.gd",
        "story_godot/quest_actor.gd",
        "story_project_connector.py", "story_project_connector_godot/project.godot",
        "story_observation_installation.py", "story_observation_installation_blender.py",
        "story_observation_installation_import.gd",
        "story_route_lighting.py", "story_route_lighting_blender.py", "story_route_lighting_import.gd",
        "story_station_trim_blender.py",
        "story_station_trim_plan.py",
        "story_project_connector_godot/review.gd", "story_project_connector_godot/review.tscn",
        "story_project_connector_godot/verify.gd",
        "story_level_blender.py", "story_level_plan.py", "story_level_review.py",
        "story_level_dressing.py",
        "story_level_floorcraft.py",
        "story_level_godot/build_level.gd", "story_level_godot/project.godot",
        "story_level_godot/verify_level.gd", "story_level_godot/walk.gd",
        "story_level_godot/yuru.tscn",
    )
)


REQUIRED_LOCAL_VOICE_SOURCES = ("core/scripts/piper_tts_mcp.py", "core/scripts/compare_local_acoustic_receipts.py")


def required_entry_points(
    tracked: set[Path], relatives: tuple[str, ...], group: str,
) -> tuple[Path, ...]:
    paths = tuple(ROOT / relative for relative in relatives)
    for path in paths:
        # A normal checkout must own both the file and every ancestor under the
        # repository root. Reject symlinks before opening or hashing bytes.
        relative = path.relative_to(ROOT)
        cursor = ROOT
        for part in relative.parts:
            cursor /= part
            if cursor.is_symlink():
                raise ValueError(f"Symlink in local {group} release source: {relative.as_posix()}")
        if not path.is_file() or path.resolve() not in tracked:
            raise ValueError(f"Missing tracked local {group} release source: {relative.as_posix()}")
    return paths


def git_commit() -> str:
    try:
        return subprocess.check_output(
            [
                "git",
                "rev-parse",
                "HEAD",
            ],
            cwd=ROOT,
            text=True,
        ).strip()
    except Exception:
        return "uncommitted"


def included(path: Path) -> bool:
    if any(part in EXCLUDED_PARTS for part in path.parts):
        return False

    if path.name.endswith(".aura-backup") or any(part.endswith(".egg-info") for part in path.parts):
        return False

    if path.name.endswith(".pyc"):
        return False

    return path.is_file()


def files_to_hash() -> list[Path]:
    roots = (
        ROOT / ".gitattributes",
        ROOT / "core" / "src",
        # Protect attestor signer and release-lock scripts as executable assets.
        ROOT / "core" / "scripts" / "evolution_attestor_sign.py",
        ROOT / "core" / "scripts" / "start_owner_control_plane.py",
        ROOT / "core" / "scripts" / "enroll_local_owner.py",
        ROOT / "core" / "tests" / "test_owner_enrollment.py",
        ROOT / "core" / "scripts" / "provision_windows_owner.ps1",
        # Scope-controlled Windows Owner autonomy bootstrap and lifecycle.
        ROOT / "scripts" / "setup-autonomous-aura.ps1",
        ROOT / "scripts" / "Register-AuraIndependentAttestor.ps1",
        ROOT / "core" / "tests" / "test_evolution_multi_provider_stability.py",
        ROOT / "core" / "tests" / "test_self_patch_review.py",
        ROOT / "core" / "tests" / "test_astral_hud_contract.py",
        ROOT / "core" / "tests" / "test_startup_responsiveness.py",
        ROOT / "core" / "tests" / "test_jarvis_voice_attestor_reliability.py",
        ROOT / "core" / "tests" / "test_voice_transcription_api.py",
        ROOT / "core" / "tests" / "test_jarvis_new_subsystems.py",
        ROOT / "core" / "scripts" / "prepare_stt.py",
        ROOT / "core" / "scripts" / "benchmark_turkish_acoustic.py",
        ROOT / "docs" / "22_IMPLEMENTATION" / "AURA_JARVIS_LOCAL_SUBSYSTEMS.md",
        ROOT / "core" / "tests" / "test_mcp_timeout_real_sdk.py",
        ROOT / "core" / "tests" / "test_full_duplex_session.py",
        ROOT / "core" / "tests" / "test_turkish_acoustic_benchmark.py",
        ROOT / "core" / "tests" / "test_voice_event_wake.py",
        ROOT / "core" / "tests" / "test_voice_capture_maintenance.py",
        ROOT / "core" / "tests" / "test_live_voice_turn_governor.py",
        # Protect the authenticated browser audio-order proof and stand-ins.
        ROOT / "aura-ui" / "scripts" / "verify-turkish-cockpit-candidate.mjs",
        ROOT / "aura-ui/tests/receipt-portrait-schedule.test.mjs",
        ROOT / "aura-ui/tests/receipt-portrait-sampling.test.mjs",
        ROOT / "aura-ui/tests/receipt-portrait-surface.test.mjs",
        ROOT / "aura-ui/scripts/verify-story-portrait-production.mjs",
        ROOT / "aura-ui" / "scripts" / "verify-astral-quiet-capture.mjs",
        ROOT / "aura-ui" / "tests" / "astral-utility-placement.test.mjs",
        ROOT / "aura-ui" / "tests" / "browser" / "verified-piper-foreground-cockpit.mjs",
        ROOT / "aura-ui" / "scripts" / "local-acoustic-endpoint-evidence.mjs",
        ROOT / "aura-ui" / "scripts" / "lib" / "local-acoustic-endpoint-evidence.mjs",
        ROOT / "aura-ui" / "scripts" / "verify-live-voice-core.mjs",
        ROOT / "aura-ui" / "tests" / "acoustic-endpoint-evidence.test.mjs",
        ROOT / "aura-ui" / "tests" / "helpers" / "acoustic-endpoint-evidence-fixtures.mjs",
        ROOT / "aura-ui" / "tests" / "browser" / "acoustic-native-endpoint.mjs",
        ROOT / "aura-ui" / "scripts" / "verify-story-portrait-roster-project.mjs",
        ROOT / "aura-ui" / "tests" / "browser" / "acoustic-active-restart.mjs",
        ROOT / "core" / "tests" / "verify_story_actor_recipe_review_handoff_native.py",
        ROOT / "core" / "tests" / "test_story_actor_recipe_review_handoff.py",
        ROOT / "core" / "tests" / "test_story_actor_hair_revision_evidence.py",
        ROOT / "core" / "tests" / "test_story_actor_pose_continuity.py",
        ROOT / "core" / "tests" / "test_story_actor_oral_revision_evidence.py",
        ROOT / "core" / "tests" / "test_story_actor_opaque_skin.py",
        ROOT / "core" / "tests" / "test_story_actor_expression_pair_receipt.py",
        ROOT / "core" / "tests" / "test_story_actor_godot_preview.py",
        ROOT / "core" / "tests" / "verify_story_actor_godot_preview_native.py",
        ROOT / "core" / "tests" / "verify_story_actor_review_controls_native.py",
        ROOT / "core" / "tests" / "probe_story_actor_pose_memory.gd",
        ROOT / "core" / "tests" / "probe_story_actor_hair_graphical.gd",
        ROOT / "core" / "tests" / "test_piper_continuity.py",
        ROOT / "core" / "tests" / "verify_story_actor_oral_godot.gd",
        ROOT / "core" / "tests" / "verify_story_actor_recipe_native.py",
        ROOT / "core" / "tests" / "test_story_actor_recipe_preflight.py",
        ROOT / "core" / "tests" / "probe_story_actor_recipe_godot.gd",
        ROOT / "core" / "tests" / "probe_story_actor_recipe_blender.py",
        ROOT / "aura-ui" / "tests" / "browser" / "verified-voice-core.mjs",
        ROOT / "aura-ui" / "tests" / "acoustic-formatted-list.test.mjs",
        ROOT / "aura-ui" / "tests" / "single-character-artifact-review.test.mjs",
        ROOT / "aura-ui" / "tests" / "character-detail-viewport.test.mjs",
        ROOT / "aura-ui" / "tests" / "inspected-derin-preview.test.mjs",
        ROOT / "aura-ui" / "tests" / "derin-expression-pair.test.mjs",
        ROOT / "aura-ui" / "tests" / "character-still-revision.test.mjs",
        ROOT / "aura-ui" / "scripts" / "verify-single-character-local-artifact.mjs",
        ROOT / "aura-ui" / "scripts" / "lib" / "verify-inspected-derin-preview.mjs",
        ROOT / "aura-ui" / "scripts" / "lib" / "verify-derin-expression-pair.mjs",
        ROOT / "aura-ui" / "scripts" / "verify-story-single-role.mjs",
        ROOT / "aura-ui" / "scripts" / "verify-story-role-proposal-revision.mjs",
        ROOT / "aura-ui" / "scripts" / "verify-story-role-handoff.mjs",
        ROOT / "core" / "tests" / "verify_story_role_handoff_native.py",
        ROOT / "core" / "tests" / "test_story_role_handoff.py",
        ROOT / "aura-ui" / "scripts" / "verify-astral-quiet-short-window.mjs",
        ROOT / "aura-ui" / "tests" / "browser" / "acoustic-capture-fixture.mjs",
        ROOT / "aura-ui" / "tests" / "browser" / "fixtures" / "live_voice_core.py",
        ROOT / "core" / "tests" / "fixtures" / "piper_fixture_gateway.py",
        ROOT / "core" / "tests" / "fixtures" / "piper_worker_substitute.py",
        ROOT / "scripts" / "test-aura-processes.ps1",
        ROOT / "core" / "scripts" / "stage_self_patch.py",
        ROOT / "docs" / "22_IMPLEMENTATION" / "AURA_GOVERNED_SELF_CODE_IMPROVEMENT.md",
        ROOT / "scripts" / "launch-aura-desktop.ps1",
        ROOT / "scripts" / "aura-processes.ps1",
        ROOT / "core" / "tests" / "test_evolution_windows_job_optin.py",
        ROOT / "core" / "tests" / "test_evolution_windows_live_recovery.py",
        ROOT / "core" / "tests" / "test_evolution_python_mcp_multimodule.py",
        ROOT / ".github" / "workflows" / "aura-windows-launcher.yml",
        ROOT / ".github" / "workflows" / "aura-windows-owner-security.yml",
        ROOT / "core" / "scripts" / "generate_final_lock.py",
        ROOT / "core" / "scripts" / "verify_final_lock.py",
        # Stage C acceptance scripts and the governance test workflow are release-critical.
        ROOT / "core" / "scripts" / "osworld_v2_lab.py",
        ROOT / "core" / "scripts" / "hardware_stage_c_acceptance.py",
        ROOT / ".github" / "workflows" / "aura-stage-c-assurance.yml",
        ROOT / ".github" / "workflows" / "aura-secure-evolution.yml",
        ROOT / ".github" / "workflows" / "aura-physical-trust-acceptance.yml",
        ROOT / ".github" / "workflows" / "aura-real-hardware-osworld.yml",
        ROOT / ".github" / "workflows" / "aura-osworld-secure-live.yml",
        ROOT / "core" / "scripts" / "osworld_secure_worker.py",
        ROOT / "core" / "scripts" / "osworld_gateway_support.py",
        ROOT / "core" / "scripts" / "attest_osworld_network.py",
        ROOT / "core" / "tests" / "test_osworld_secure_live.py",
        ROOT / "core" / "tests" / "test_audit_broker_protocol.py",
        ROOT / "core" / "tests" / "test_audit_broker_security.py",
        ROOT / "core" / "tests" / "test_audit_broker_service.py",
        ROOT / "core" / "tests" / "test_audit_broker_client.py",
        ROOT / "core" / "tests" / "test_audit_broker_f23.py",
        ROOT / "core" / "tests" / "test_audit_broker_attestor.py",
        ROOT / "core" / "tests" / "test_audit_broker_boundary.py",
        ROOT / "core" / "tests" / "test_audit_broker_vm_executor.py",
        ROOT / "core" / "tests" / "test_audit_broker_host_runtime.py",
        ROOT / "core" / "tests" / "test_audit_broker_readiness.py",
        ROOT / "core" / "scripts" / "preflight_osworld_f26.py",
        ROOT / "core" / "scripts" / "aura_ubuntu_broker_forced_command.py",
        ROOT / "core" / "scripts" / "aura_ubuntu_broker_policy.py",
        ROOT / "core" / "scripts" / "aura_ubuntu_broker_helper.py",
        ROOT / "core" / "tests" / "test_audit_broker_ubuntu_transport.py",
        # F2.7: independent operator activation, replay and offline promotion.
        ROOT / "core" / "tests" / "test_audit_broker_f27_activation.py",
        ROOT / "core" / "tests" / "test_audit_broker_f27_bridge.py",
        ROOT / "scripts" / "Invoke-AuraF27OfflinePromotion.ps1",
        ROOT / "scripts" / "Test-AuraF27SealedRuntimeToken.ps1",
        ROOT / "scripts" / "Test-AuraF27NativeRuntimeToken.ps1",
        ROOT / "scripts" / "Invoke-AuraF27BuildRuntime.ps1",
        ROOT / "scripts" / "verify_f27_runtime_imports.py",
        ROOT / "docs" / "aura-f27-operator-acceptance.md",
        ROOT / ".github" / "workflows" / "aura-f27-offline.yml",
        ROOT / "release-manifest.f26.json",
        ROOT / "core" / "scripts" / "inspect_osworld_docker_boundary.py",
        ROOT / "core" / "scripts" / "aura_docker_broker_service.py",
        ROOT / "core" / "scripts" / "physical_webauthn_probe.py",
        ROOT / "core" / "scripts" / "physical_microphone_probe.py",
        ROOT / "core" / "scripts" / "verify_physical_hardware.py",
        ROOT / "core" / "scripts" / "run_osworld_v2_live.py",
        ROOT / "core" / "tests" / "test_real_hardware_osworld.py",
        ROOT / "core" / "scripts" / "start_pinned_egress_proxy.py",
        # Integrate opt-in voice artifacts and the privileged Electron shell.
        ROOT / "core" / "scripts" / "install_nirvana_voice_models.py",
        ROOT / "core" / "scripts" / "kokoro_tts_mcp.py",
        ROOT / "aura-ui" / "public" / "aura-pcm-worklet.js",
        ROOT / "aura-ui" / "public" / "recovery.html",
        ROOT / "aura-ui" / "public" / "aura-recovery.css",
        # Ship the license notices and source digests with local glyph assets.
        ROOT / "aura-ui" / "public" / "third-party" / "fonts",
        ROOT / "aura-ui" / "tests" / "recovery-shell.test.mjs",
        ROOT / "aura-ui" / "electron-main.cjs",
        ROOT / "aura-ui" / "electron-preload.cjs",
        ROOT / "core" / "pyproject.toml",
        ROOT / "core" / "uv.lock",
        ROOT / "aura-ui" / "src",
        # Protect the offline study fixture and exact route proof, not generated studios.
        ROOT / "aura-ui" / "scripts" / "verify-story-role-proposal.mjs",
        ROOT / "aura-ui" / "scripts" / "verify-story-project-packages.mjs",
        ROOT / "aura-ui" / "scripts" / "verify-story-ledger-decor.mjs",
        ROOT / "aura-ui" / "scripts" / "verify-story-lighting-decor.mjs",
        ROOT / "aura-ui" / "tests" / "story-lighting-decor.test.mjs",
        ROOT / "core" / "tests" / "test_story_route_lighting.py",
        ROOT / "core" / "tests" / "verify_story_route_lighting.py",
        ROOT / "core" / "tests" / "verify_story_route_lighting_blender.py",
        ROOT / "core" / "tests" / "verify_story_route_lighting_godot.gd",
        ROOT / "aura-ui" / "tests" / "story-ledger-decor.test.mjs",
        ROOT / "core" / "tests" / "test_story_observation_installation.py",
        ROOT / "core" / "tests" / "verify_story_observation_installation.py",
        ROOT / "core" / "tests" / "verify_story_observation_installation_blender.py",
        ROOT / "core" / "tests" / "verify_story_observation_installation_godot.gd",
        ROOT / "aura-ui" / "tests" / "story-role-route-correction.test.mjs",
        ROOT / "core" / "tests" / "verify_story_revision_route_correction.py",
        ROOT / "core" / "tests" / "verify_story_revision_clue_correction.py",
        ROOT / "core" / "tests" / "verify_story_revision_diamond_correction.py",
        ROOT / "core" / "tests" / "verify_story_revision_diamond_scope_godot.gd",
        ROOT / "aura-ui" / "scripts" / "verify-story-diamond-correction.mjs",
        ROOT / "aura-ui" / "tests" / "story-role-diamond-correction.test.mjs",
        ROOT / "core" / "tests" / "verify_story_project_clue_checkpoint_godot.gd",
        ROOT / "aura-ui" / "tests" / "story-role-clue-correction.test.mjs",
        ROOT / "aura-ui" / "tests" / "story-role-route-audit.test.mjs",
        ROOT / "core" / "tests" / "test_story_role_route_audit.py",
        ROOT / "core" / "tests" / "test_character_pupil_craft.py",
        ROOT / "core" / "tests" / "render_story_pupil_craft_blender.py",
        ROOT / "core" / "tests" / "verify_story_pupil_craft_blender.py",
        ROOT / "core" / "tests" / "verify_story_pupil_craft_godot.gd",
        ROOT / "core" / "tests" / "verify_story_pupil_craft_pixels.py",
        ROOT / "core" / "tests" / "test_story_ear_craft.py",
        ROOT / "core" / "tests" / "verify_story_ear_finish_blender.py",
        ROOT / "core" / "tests" / "verify_story_ear_finish_godot.gd",
        ROOT / "core" / "tests" / "verify_story_ear_finish_pixels.py",
        ROOT / "core" / "tests" / "verify_story_ear_finish_scope_godot.gd",
        ROOT / "aura-ui" / "scripts" / "verify-story-portrait-roster.mjs",
        ROOT / "aura-ui" / "src" / "components" / "LocalStoryPortraitRoster.tsx",
        ROOT / "aura-ui" / "src" / "components" / "LocalStoryPortraitRosterAuthoring.tsx",
        ROOT / "aura-ui" / "src" / "spatial" / "storyPortraitRosterArchive.ts",
        ROOT / "aura-ui" / "src" / "spatial" / "storyPortraitRosterAuthoring.ts",
        ROOT / "aura-ui" / "tests" / "story-portrait-roster-authoring.test.mjs",
        ROOT / "aura-ui" / "src" / "spatial" / "storyPortraitRoster.ts",
        ROOT / "aura-ui" / "tests" / "story-portrait-roster.test.mjs",
        ROOT / "aura-ui" / "tests" / "browser" / "fixtures" / "portrait_roster_core.py",
        ROOT / "core" / "tests" / "test_story_portrait_roster_review.py",
        ROOT / "docs" / "aura-portre-is-sirasi.md",
        ROOT / "core" / "tests" / "verify_story_revision_route_fixtures.py",
        ROOT / "core" / "tests" / "verify_story_revision_route_audit.py",
        ROOT / "core" / "tests" / "verify_story_role_scene_witness.py",
        ROOT / "core" / "tests" / "verify_story_project_chain.py",
        ROOT / "core" / "tests" / "verify_story_project_roundtrip.py",
        ROOT / "core" / "tests" / "test_story_cast_project.py",
        # These locally authored HTML, CSS and scripts are embedded by Vite.
        ROOT / "core" / "tools" / "story-garden-editor",
        ROOT / "core" / "tools" / "story-motion-editor",
        ROOT / "aura-ui" / "tests" / "aura-hud-shell.test.mjs",
        ROOT / "aura-ui" / "package.json",
        ROOT / "aura-ui" / "package-lock.json",
        ROOT / "aura-ui" / "vite.config.ts",
        ROOT / "aura-ui" / "hand-runtime",
        ROOT / "scripts" / "check_offline_hand_wasm.mjs",
        ROOT / "scripts" / "offline-hand-asset-pins.json",
        ROOT / "scripts" / "check_local_hand_assets.py",
        ROOT / "core" / "frontend" / "package.json",
        ROOT / "core" / "frontend" / "package-lock.json",
    )

    result: list[Path] = []

    for root in roots:
        if root.is_file():
            if included(root):
                result.append(root)
            continue

        if root.exists():
            result.extend(
                path
                for path in root.rglob("*")
                if included(path)
            )

    # Local editable installs can create untracked *.egg-info metadata under
    # core/src. The release inventory is the checked-in source set, not build
    # output. Never silently accept extra executable files in source roots.
    try:
        tracked = {
            (ROOT / raw.decode("utf-8")).resolve()
            for raw in subprocess.check_output(
                ["git", "ls-files", "--cached", "-z"], cwd=ROOT,
            ).split(bytes([0])) if raw
        }
    except (OSError, UnicodeError, subprocess.CalledProcessError) as exc:
        raise RuntimeError("Cannot establish tracked release source inventory") from exc

    result.extend(required_entry_points(tracked, REQUIRED_LOCAL_STORY_SOURCES, "story"))
    result.extend(required_entry_points(tracked, REQUIRED_LOCAL_VOICE_SOURCES, "voice"))

    # Block unexpected executable content that could be importable/served even
    # if it was not committed. Benign generated non-code metadata is ignored.
    executable_suffixes = {".py", ".pyi", ".pyd", ".so", ".dll",
                           ".exe", ".js", ".jsx", ".ts", ".tsx", ".cjs", ".mjs"}
    unexpected = sorted(
        path.relative_to(ROOT).as_posix() for path in result
        if path.resolve() not in tracked
        and path.suffix.lower() in executable_suffixes
    )
    if unexpected:
        raise ValueError("Untracked executable release source refused: "
                         + ", ".join(unexpected[:12]))
    return sorted(
        {path for path in result if path.resolve() in tracked},
        key=lambda path: str(path.relative_to(ROOT)).lower(),
    )


def hash_file(path: Path) -> str:
    digest = hashlib.sha256()

    with path.open("rb") as stream:
        while chunk := stream.read(1024 * 1024):
            digest.update(chunk)

    return digest.hexdigest()


def compute_release_digest(
    entries: list[tuple[str, str]],
) -> str:
    digest = hashlib.sha256()

    for relative, file_digest in entries:
        line = f"{relative}\t{file_digest}\n".encode(
            "utf-8"
        )
        digest.update(line)

    return digest.hexdigest()


def main() -> int:
    entries: list[tuple[str, str]] = []

    for path in files_to_hash():
        relative = str(
            path.relative_to(ROOT)
        ).replace("\\", "/")

        entries.append(
            (
                relative,
                hash_file(path),
            )
        )

    release_digest = compute_release_digest(entries)

    manifest = {
        "schema": "aura.release-lock.v2",
        "version": "1.0.0-final",
        "status": "production-locked",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "git_commit": git_commit(),
        "algorithm": "SHA-256",
        "release_digest": f"sha256:{release_digest}",
        "file_count": len(entries),
        "files": [
            {
                "path": relative,
                "sha256": digest,
            }
            for relative, digest in entries
        ],
        "governance": "JAS-Framework",
    }

    output = ROOT / "release-manifest.final.json"

    output.write_text(
        json.dumps(
            manifest,
            indent=2,
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )

    print(
        "AURA release lock generated:"
    )
    print(output)
    print(
        f"release_digest=sha256:{release_digest}"
    )

    return 0


if __name__ == "__main__":
    raise SystemExit(main())