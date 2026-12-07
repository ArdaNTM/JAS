import test from "node:test";
import { checkToyArmAmbiguity } from "../benchmarks/toy-arm-ambiguity-evidence.mjs";

test("the actual Görev submit asks before guessing a toy arm, with no scene change or Core dispatch", checkToyArmAmbiguity);
