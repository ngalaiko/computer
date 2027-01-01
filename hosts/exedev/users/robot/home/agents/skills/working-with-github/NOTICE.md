# Source and adaptations

Adapted from the existing [GitHub skill](https://github.com/openclaw/openclaw/blob/de38a04548251cbd6cc7e190c1470412c077908b/skills/github/SKILL.md).
The accompanying `LICENSE` preserves the upstream MIT notice. Attribution is not
a runtime dependency.

Renamed to `working-with-github`; removed integration metadata, gateway setup,
session footers, wrapper-specific async-merge instructions, and delegation rules.
Retained CLI authentication, pull requests, issues, CI, API queries, and landing
verification. Specified Nix, external private drafts/credentials, and authorization
for mutations. No bundled scripts or references were required.
