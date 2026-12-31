"""The version of the privacy policy a person accepts when signing in.

It is the constant of the frontend (`PRIVACY_VERSION` in `frontend/src/utils/privacy.ts`, next to the text of the policy),
repeated here so the server does not read frontend sources at run time. `dev-tests/test_accounts_api.py` fails when the two
differ: raise both together.
"""
PRIVACY_VERSION = "2026-12-31.2"
