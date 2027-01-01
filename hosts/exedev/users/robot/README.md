# Robot

[The account module](default.nix) provisions Robot’s tools and runs Amp in `/var/lib/robot`. Home Manager runs after backup restore and before the runner starts.

[Home Manager](home/default.nix) installs:

- `~/.config/AGENTS.md` from [the shared instructions](home/agents/AGENTS.md).
- `~/.agents/skills/` from [the skill directories](home/agents/skills/).

Nix provides Himalaya, Calendula, Cardamum, SOPS and age. [Credential handling](home/agents/skills/managing-secrets/SKILL.md) describes how clients obtain passwords directly from SOPS. The account configurations, encrypted credentials, age identity, Amp settings and personal memory belong to the backed-up home, not the Nix store.
