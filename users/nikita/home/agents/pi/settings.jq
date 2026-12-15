def package_id:
  (if type == "object" then .source else . end)
  | if type != "string" then .
    elif startswith("npm:") then sub("@[^@/]+$"; "")
    else
      sub("^git:"; "")
      | sub("^(https?://|ssh://git@|git@)?github\\.com[:/]"; "github.com/")
      | if startswith("github.com/") then sub("@[^@]+$"; "") | sub("\\.git$"; "") else . end
    end;

if (.[0] | type) != "object" then
  error("expected Pi settings JSON objects")
else
  (if length == 1 then {} else .[0] end | del(.subagents)) as $existing
  | .[-1] as $managed
  | ([$managed.packages[] | package_id] + ["npm:@tintinweb/pi-subagents"]) as $reserved
  | ($existing.packages // [] | map(select((package_id as $id | $reserved | index($id)) == null))) as $extras
  | $existing + $managed + {packages: ($managed.packages + $extras)}
end
