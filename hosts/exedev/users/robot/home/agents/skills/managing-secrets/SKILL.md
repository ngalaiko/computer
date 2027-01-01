---
name: managing-secrets
description: Configure credential consumers, troubleshoot iCloud authentication, or rotate SOPS credentials and age recipients.
---

# Private credentials

Run the client directly. Its private account configuration lets SOPS pass only
the requested field from the encrypted store to the client. Never run a password
command by itself, dump the store or copy secrets into memory or `~/Vault`.

For authorized setup, set the relevant TOML field in the client's private
`~/.config/<client>/config.toml` to the string below. Keep the age key path
scoped to the password command. Do not export the decrypted value.

- Himalaya: `backend.auth.cmd` and `message.send.backend.auth.cmd`
- Calendula: `caldav.auth.basic.password.command`
- Cardamum: `carddav.auth.basic.password.command`

```toml
"/run/current-system/sw/bin/env SOPS_AGE_KEY_FILE=/var/lib/robot/.config/assistant/age-key.txt /etc/profiles/per-user/robot/bin/sops decrypt --extract '[\"icloud\"][\"app_password\"]' /var/lib/robot/.config/assistant/secrets.json"
```

For other integrations, use the consumer's credential command and extract only
the approved field. If the field or account is unknown, ask rather than listing
secrets. Check authentication with `himalaya envelope list --page-size 1`,
`calendula calendar list` or `cardamum addressbook list`, discarding private
output. Never send a message or create an event to test credentials.

## Setup and rotation

- Reuse `~/.config/assistant/age-key.txt` (private age identity) and
  `~/.config/assistant/secrets.json` (SOPS-encrypted JSON). Keep the directory
  mode 0700 and files 0600. Check metadata, never print their contents.
- For authorized setup, have the operator use a private editor with swap,
  backups and screen sharing disabled. Set `SOPS_AGE_KEY_FILE` to the identity
  path for `sops edit` and use approved public recipients for a new store.
  Store the Apple app-specific password in `icloud.app_password`.
- Recipient changes require explicit approval. Test recovery with a retained
  identity before retiring a key. Rotating the SOPS data key does not revoke a
  provider password. For approved password rotation, update the store and
  verify all three clients. Report failures without revealing secret values.

For initial provisioning or recovery, consult the [SOPS documentation](https://getsops.io/docs/)
and [age instructions](https://github.com/FiloSottile/age#usage).
