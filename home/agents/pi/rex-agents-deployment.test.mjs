import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (file) => readFileSync(new URL(file, import.meta.url), "utf8");

test("Home Manager deploys Rex-native delegation instead of Tintinweb", () => {
  const module = read("../pi.nix");
  assert.match(module, /"\.pi\/agent\/extensions\/rex-agents"\.source = \.\/pi\/rex-agents;/);
  assert.match(module, /"\.pi\/agent\/rex-agents\.json"\.text = builtins\.toJSON rexAgentConfig;/);
  assert.doesNotMatch(module, /npm:@tintinweb\/pi-subagents|"\.pi\/agent\/subagents\.json"/);
});
