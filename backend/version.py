"""Single source of the application version.

The backend, `GET /api/version`, the exports and the frontend (footer and Documentation "About" page, which read
`/api/version`) all take it from here. `frontend/package.json` carries the same number; `dev-tests/test_provenance.py`
fails when the two differ. Bump both together.
"""
__version__ = "0.2.0"
