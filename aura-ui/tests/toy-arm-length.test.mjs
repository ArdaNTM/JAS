import test from "node:test";
import { checkToyArmLength } from "../benchmarks/toy-arm-length-evidence.mjs";

test("Görev changes only the named arm length; reopened GLBs preserve pivot, angles, undo and project data", checkToyArmLength);
