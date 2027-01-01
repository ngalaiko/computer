---
name: managing-calendar
description: Check iCloud agendas and availability, schedule meetings, or change calendar events with Calendula.
---

# Calendar

Use `calendula` directly with the configured iCloud CalDAV account. Let Calendula retrieve its password from SOPS. For setup or authentication errors,
read `../managing-secrets/SKILL.md`.
If access fails, offer a draft rather than claiming a booking.

## Availability

Set `from` and `to` to the requested dates (`YYYY-MM-DD`).

```sh
calendula calendar list --json
calendula event list --calendar "$calendar" --from "$from" --to "$to" --json
calendula event read --calendar "$calendar" "$id" --json
```

Use returned calendar and event IDs, not names or iCalendar UIDs. Check all
relevant calendars. Both date bounds are inclusive UTC days; cover the entire
local interval, then filter in the requested zone (default Europe/Stockholm).
A bounded list expands recurrences. Pass `--recurrence-id` from `recurrenceId`
to read one occurrence. Check status and transparency before declaring a conflict.
Follow `nextPage` with `--page-token`; report partial results on `errors` or exit 3.

## Draft and verify

Confirm calendar, date, zone, duration, location and conflicts. A reminder is
not a booking. Set `start` to the local date and time (`YYYY-MM-DDTHH:MM`).
Build a private draft outside the repository and review it:

```sh
umask 077
draft=$(mktemp)
calendula event build --summary Appointment \
  --start "Europe/Stockholm:$start" --duration PT1H > "$draft"
calendula event build "$draft" --json
```

For all-day events use dates with an exclusive `--end`. Keep recurring events,
exceptions and events with organizers or attendees read-only here: deletion
can remove a whole series and invitations can notify others.

## Authorized changes

Run only the approved operation. For updates and deletions use the exact `etag`
from a fresh, reviewed read. Update only the intended fields; supplying an
entire replacement file drops omitted properties. Delete has no prompt.

```sh
calendula event add --calendar "$calendar" "$draft" --json
calendula event update --calendar "$calendar" "$id" --if-match "$etag" --summary 'New title' --json
calendula event delete --calendar "$calendar" "$id" --if-match "$etag" --json
```

Read back the returned ID or verify deletion. Report queued writes as pending.
On conflict or uncertainty, re-read before retrying; for an uncertain add use
`event read --calendar "$calendar" --uid "$uid"` with the draft UID to avoid
duplicates. Remove the temporary draft when finished.
