import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("Home Manager installs the Rex extension and its Markdown profiles", () => {
  const module = readFileSync(new URL("../pi.nix", import.meta.url), "utf8");
  assert.match(
    module,
    /"\.pi\/agent\/extensions\/rex-agents"\.source = \.\/pi\/rex-agents;/,
  );
  assert.match(module, /"\.pi\/agent\/subagents"\.source = \.\/pi\/subagents;/);
  assert.doesNotMatch(module, /"\.pi\/agent\/rex-agents\.json"/);
});
