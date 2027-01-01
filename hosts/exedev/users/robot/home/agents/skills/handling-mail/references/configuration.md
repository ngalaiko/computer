# Himalaya Configuration Reference

Configuration file location: `~/.config/himalaya/config.toml`

These examples target Himalaya 1.2.0, not the incompatible 2.x CLI/configuration.
Keep `~/.config/himalaya/config.toml` private (0600, directory 0700).
Read `../../managing-secrets/SKILL.md` before credential changes. Only Himalaya
should invoke the configured password command; never run it directly.

## iCloud Configuration

Replace the example addresses with the configured iCloud identity.

```toml
[accounts.icloud]
email = "user@example.com"
display-name = "Your Name"

backend.type = "imap"
backend.host = "imap.mail.me.com"
backend.port = 993
backend.encryption.type = "tls"
backend.login = "user@example.com"
backend.auth.type = "password"
backend.auth.cmd = "/run/current-system/sw/bin/env SOPS_AGE_KEY_FILE=/var/lib/robot/.config/assistant/age-key.txt /etc/profiles/per-user/robot/bin/sops decrypt --extract '[\"icloud\"][\"app_password\"]' /var/lib/robot/.config/assistant/secrets.json"

message.send.backend.type = "smtp"
message.send.backend.host = "smtp.mail.me.com"
message.send.backend.port = 587
message.send.backend.encryption.type = "start-tls"
message.send.backend.login = "user@example.com"
message.send.backend.auth.type = "password"
message.send.backend.auth.cmd = "/run/current-system/sw/bin/env SOPS_AGE_KEY_FILE=/var/lib/robot/.config/assistant/age-key.txt /etc/profiles/per-user/robot/bin/sops decrypt --extract '[\"icloud\"][\"app_password\"]' /var/lib/robot/.config/assistant/secrets.json"
```

**Note:** Have the user generate an app-specific password through their Apple
Account and store it in the external credential provider, not this file.

## Folder Aliases

Map custom folder names:

```toml
[accounts.icloud.folder.aliases]
inbox = "INBOX"
sent = "Sent"
drafts = "Drafts"
trash = "Trash"
```

## Verify Authentication

After authorized setup, run `himalaya account doctor <account>` without `--fix`,
then `himalaya folder list --account <account>` to check access. These contact
the mail servers. Do not send a test message unless explicitly requested.
If setup fails, inspect the error without dumping configuration, tokens, or
verbose protocol logs. Never disable TLS or certificate checks as a workaround.

## Additional Options

### Signature

```toml
[accounts.icloud]
signature = "Best regards,\nYour Name"
signature-delim = "-- \n"
```

### Downloads directory

```toml
[accounts.icloud]
downloads-dir = "~/Downloads/himalaya"
```

### Editor for composing

Set via environment variable:

```bash
export EDITOR="vim"
```
