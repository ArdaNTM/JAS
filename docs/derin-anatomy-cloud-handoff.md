# Derin: native anatomy evidence and cloud handoff

The anatomy gate remains open. A04 is the comparison baseline, not a finished head. This handoff preserves what the candidates established; it publishes no model, renders, local paths, or private references.

| Candidate | Retained evidence / decision |
| --- | --- |
| A01 | Initial anatomy trial; eye-region intersections, rejected. |
| A02 | Editable identity with reversible facial changes and matched renders; sharp full-smile cheek fold and blink tips, no anatomy approval. Review package standard. |
| A03 | Local cheek transition change; no new contacts in 21 sampled poses, but full-smile fold remained. |
| A04 | Separate left/right cheek corrections; conservative setting passed 25 native poses and reopen checks. Subtle visible change only; retained working reference. |
| A05 | Broader outward cheek volume; sharper shadow/crease; not selected. |
| A06 | Mouth-anchored tangential cheek trial; small change and new thin shadow, not selected. Corrected masked-to-source vertex mapping before interpreting blink measurements. |
| A07 | Depth and vertical lid relief families did not pass the blink gate. No retained model. |
| A08 | Globe-relative lid trials did not pass. Front-visible opening measured separately from polygon intersections. No retained model. |
| A09 | Whole-lid motion caps reduced aggregate overlap but worsened other pose/visibility outcomes. No retained model. |
| A10 | Overlap concentrated between moving upper rim and comparatively stationary faces; eight targeted variants failed. Native blink counts and lash pairing recorded in this draft; no new model. |

## Upstream comparison run

- [MPFB core-asset license](https://github.com/makehumancommunity/mpfb2/blob/master/LICENSE.md): the core mesh is CC0; do not copy the GPL add-on code into AURA. This run used only the [base OBJ at a pinned upstream revision](https://github.com/makehumancommunity/mpfb2/blob/3dd4b202ab5c2f1ac47e391d89302e0258ca3803/src/mpfb/data/3dobjs/base.obj), SHA-256 `8e761e6624b8f54536409135d1636da63b32486a90d4897f84e121d144f6fb4c`.
- Blender 4.3.2 imported 19,158 vertices and 18,486 quad faces with one UV layer. Exported an uncompressed GLB; Godot 4.7.2 loaded one mesh surface in headless mode. The bare comparator has zero morph targets and this does not verify expressions, skin, fitted anatomy, or visual quality.
- The comparator and Derin have the same reported native vertex count. That is a lead, not proof of shared topology or a valid index correspondence. Compare ordered faces, group semantics and stable landmarks before any transfer. Compare helper-masked meshes on both sides or neither.
- [ICT-FaceKit](https://github.com/USC-ICT/ICT-FaceKit) is a secondary source for landmark layout and expression separation. Check individual asset terms before importing. [Godot's format guide](https://docs.godotengine.org/en/stable/tutorials/assets_pipeline/importing_3d_scenes/available_formats.html) is the export baseline.

## Next geometry gate

Use the A10 diagnostics to isolate one upper/stationary junction example. Check spatial ordering, globe clearance, closure from more than one view, lash root coupling and expression continuity separately. Change actual geometry rather than thresholds. Keep the candidate only if the matched visual comparison improves and deformation does not regress. Synthetic fixtures, a base-mesh roundtrip, and historical test counts are not stage acceptance. No native Derin re-render took place during this cloud comparison.
