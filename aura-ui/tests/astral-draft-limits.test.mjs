import test from "node:test";
import assert from "node:assert/strict";
import { ASTRAL_LOCAL_DRAFT_LIMIT, astralDraftCanInsert, astralDraftCanSubmit, astralDraftOverflow } from "../src/components/astralDraftLimits.ts";
import { COMPOSER_TEXT_LIMIT } from "../src/voice/reviewTranscript.ts";

test("the editable draft and existing send limit are separate and whitespace is consistent",()=>{
  assert.equal(astralDraftCanSubmit(" \n\t "),false);
  assert.equal(astralDraftCanSubmit(" " + "ş".repeat(COMPOSER_TEXT_LIMIT) + "\n"),true);
  assert.equal(astralDraftCanSubmit("ş".repeat(COMPOSER_TEXT_LIMIT+1)),false);
  assert.equal(astralDraftOverflow("ş".repeat(COMPOSER_TEXT_LIMIT+1)),1);
  assert.ok(ASTRAL_LOCAL_DRAFT_LIMIT>COMPOSER_TEXT_LIMIT);
});

test("capture all pasted characters or reject without clipping selection, with bounded normalization",()=>{
  const mostlyFull="a".repeat(ASTRAL_LOCAL_DRAFT_LIMIT-1);
  assert.equal(astralDraftCanInsert(mostlyFull,"\r\n",0,0),true);
  assert.equal(astralDraftCanInsert(mostlyFull,"ab",0,0),false);
  assert.equal(astralDraftCanInsert(mostlyFull,"ab",0,1),true);
  assert.equal(astralDraftCanInsert(mostlyFull,"ab",1,0),true);
  assert.equal(astralDraftCanInsert("", "a".repeat(ASTRAL_LOCAL_DRAFT_LIMIT+1),0,0),false);
  assert.equal(astralDraftCanInsert("kısa", "a".repeat(ASTRAL_LOCAL_DRAFT_LIMIT),0,10),true);
  assert.equal(astralDraftCanInsert("kısa", "a".repeat(ASTRAL_LOCAL_DRAFT_LIMIT*8),0,0),false);
});
