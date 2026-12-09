import assert from "node:assert/strict";
import test from "node:test";
import {
  ASTRAL_DEMO_DURATION, ASTRAL_FOCUS_SWEEP_MS, astralDemoFrame, heldAstralDemoFrame, astralMotionDemoSteps,
  astralDisplayedMotion, astralMotionOptions, astralWorkMotion, resolveAstralMotion,
} from "../src/components/astralMotion.ts";
import { createAstralAppearanceSession } from "../src/components/astralAppearance.ts";

test("system reduced motion and tab lock override every profile, but do not change the stored choice", () => {
  for (const { id } of astralMotionOptions) {
    assert.equal(resolveAstralMotion(id,false,false),id);
    assert.equal(resolveAstralMotion(id,true,false),"still");
    assert.equal(resolveAstralMotion(id,false,true),"still");
    assert.equal(resolveAstralMotion(id,true,true),"still");
  }
  const session = createAstralAppearanceSession();
  session.applyPreferences("astral","focus");
  assert.equal(resolveAstralMotion(session.motionSnapshot(),true,false),"still");
  assert.equal(resolveAstralMotion(session.motionSnapshot(),false,false),"focus");
});

test("focus eases only work, then holds the exact final pose with no continuous draw", () => {
  for (const mode of ["processing","responding"]) {
    assert.deepEqual(astralWorkMotion("focus",mode,0),{clock:0,continues:true});
    const middle = astralWorkMotion("focus",mode,ASTRAL_FOCUS_SWEEP_MS/2000);
    assert.ok(middle.continues && middle.clock > 1 && middle.clock < 2);
    assert.deepEqual(astralWorkMotion("focus",mode,ASTRAL_FOCUS_SWEEP_MS/1000),{clock:2,continues:false});
    assert.deepEqual(astralWorkMotion("focus",mode,90),{clock:2,continues:false});
    assert.deepEqual(astralWorkMotion("flow",mode,90),{clock:90,continues:true});
    assert.deepEqual(astralWorkMotion("still",mode,90),{clock:0,continues:false});
  }
  for (const mode of ["idle","wake","listening","speaking","offline","awaiting_approval","error"]) {
    for (const { id } of astralMotionOptions) assert.deepEqual(astralWorkMotion(id,mode,1),{clock:0,continues:false});
  }
});

test("the finite sample timeline has predictable boundaries for manual and animated review", () => {
  let total = 0;
  for (const [index,step] of astralMotionDemoSteps.entries()) {
    assert.deepEqual(astralDemoFrame(total),{index,elapsed:0,complete:false,untilNext:step.duration});
    assert.equal(astralDemoFrame(total + step.duration - 1).untilNext,1);
    total += step.duration;
  }
  assert.equal(total,ASTRAL_DEMO_DURATION);
  assert.deepEqual(astralDemoFrame(-Infinity),astralDemoFrame(0));
  assert.deepEqual(astralDemoFrame(total),astralDemoFrame(total + 3000));
  assert.equal(astralDemoFrame(total).complete,true);
});

test("appearance and movement apply as one coherent update; invalid partial data cannot apply", () => {
  const session = createAstralAppearanceSession();
  const events = [];
  session.subscribe(() => events.push([session.snapshot(),session.motionSnapshot()]));
  assert.equal(session.applyPreferences("oled","focus"),true);
  assert.equal(session.applyPreferences("clear","invalid"),false);
  assert.equal(session.applyPreferences("invalid","still"),false);
  assert.equal(session.applyPreferences("oled","focus"),false);
  assert.equal(session.apply("clear"),true);
  assert.deepEqual(events,[["oled","focus"],["clear","focus"]]);
  assert.equal(createAstralAppearanceSession().motionSnapshot(),"flow");
});

test("an interrupted preview clock never skips a named state after a delayed render", () => {
  for (const [index, current] of astralMotionDemoSteps.entries()) {
    const atEnd = heldAstralDemoFrame(index, current.duration + 8_000);
    const next = astralMotionDemoSteps[index + 1];
    if (next) {
      assert.deepEqual(atEnd, { index: index + 1, elapsed: 0, complete: false, untilNext: next.duration });
      assert.equal(heldAstralDemoFrame(index + 1, -6).elapsed, 0);
    } else assert.deepEqual(atEnd, { index, elapsed: 0, complete: true, untilNext: 0 });
  }
});

test("visible motion distinguishes system colors, OS reduction, and an independent tab pin", () => {
  for (const { id, label } of astralMotionOptions) {
    for (const systemReduced of [false, true]) {
      for (const forcedColors of [false, true]) {
        for (const fixed of [false, true]) {
          const view = astralDisplayedMotion(id, { systemReduced, fixed, forcedColors });
          const overridden = systemReduced || forcedColors || fixed;
          assert.equal(view.id, overridden ? "still" : id);
          assert.equal(view.label, overridden ? "Sabit" : label);
          assert.equal(view.selection, label);
          assert.equal(view.differs, overridden && id !== "still");
          assert.equal(view.reasons.includes("Sistem ayarı"), systemReduced);
          assert.equal(view.reasons.includes("Sistem renklerinde"), forcedColors);
          assert.equal(view.reasons.includes("Bu sekmede"), fixed);
        }
      }
    }
  }
});
