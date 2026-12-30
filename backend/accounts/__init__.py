"""Optional user accounts (epic #377).

`db` is the access to Postgres (DATABASE_URL; without it the feature is off), `migrate` applies the numbered SQL files of
`migrations/`, and `contract` is the API the account routes follow (`/api/auth/*`, `/api/me`, `/api/me/items`).

The rule of the whole feature: **no analysis ever depends on it.** The database down, slow or missing must leave every
calculation working. Audio, results, passwords and IP addresses are never stored.
"""
