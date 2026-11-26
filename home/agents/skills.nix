{
  config,
  inputs,
  lib,
  ...
}:
let
  upstreamSkills = lib.genAttrs [
    "code-review"
    "codebase-design"
    "diagnosing-bugs"
    "research"
    "tdd"
  ] (name: lib.mkDefault "${inputs.mattpocock-skills}/skills/engineering/${name}");
in
{
  options.agents.skills = lib.mkOption {
    type = lib.types.attrsOf lib.types.path;
    default = { };
    description = "Shared skills; harness-specific skills use their own options.";
  };

  config = {
    agents.skills = upstreamSkills // {
      writing-for-agents = lib.mkDefault "${inputs.mattpocock-skills}/skills/productivity/writing-for-agents";
      jujutsu = ./skills/jujutsu;
      pr = ./skills/pr;
      rex = ./skills/rex;
    };
    home.file = lib.mapAttrs' (
      name: source: lib.nameValuePair ".agents/skills/${name}" { inherit source; }
    ) config.agents.skills;
    programs.claude-code.skills = config.agents.skills;
  };
}
