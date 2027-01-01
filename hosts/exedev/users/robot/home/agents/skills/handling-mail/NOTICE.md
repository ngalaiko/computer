# Source and adaptations

Adapted from the existing [Himalaya skill and references](https://github.com/openclaw/openclaw/tree/de38a04548251cbd6cc7e190c1470412c077908b/skills/himalaya)
at revision `de38a04548251cbd6cc7e190c1470412c077908b`.
The accompanying `LICENSE` preserves the upstream MIT notice. This attribution
is provenance, not a runtime dependency or integration configuration.

Local adaptations: renamed the skill to `handling-mail`, removed integration
metadata, specified Nix provisioning and external credentials, corrected command
syntax for Himalaya 1.2.0, used non-mutating reads, corrected folder aliases, and
added authorization and uncertain-delivery safeguards.

Authentication fields were checked against the [Himalaya 1.2.0 configuration sample](https://github.com/pimalaya/himalaya/blob/v1.2.0/config.sample.toml).
