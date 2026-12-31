"""Which tools need a free account, and the one check the routes make (#382).

A tool in `ACCOUNT_TOOLS` computes on the person's own data only for someone signed in; on the site's example files (and on
files made from them) it works for everyone. **Everything is open unless accounts are certainly working**: with no database,
no sign-in provider at the address of the request, a provider or a database that is down, slow or failing, the answer is
"allowed". The refusal is the 401
`account_required` of `accounts/contract.py`, raised before any calculation.
"""
from __future__ import annotations

from typing import Callable

from fastapi import Request

from . import db, providers, sessions, web

# The one list: the routes name their tool and ask here. Taking a name out of it opens that tool.
#   batch        the Batch page: POST /api/audio/{session}/batch/access, /metrics with `batch`, and /batch
#   flow         POST /api/flow/run
#   modal        POST /api/frf/{session}/modal, /modal/fit and /export/uff with mode shapes (poles)
#   vold_kalman  GET /api/audio/.../orders/vk, POST /api/processing/order-filter and /order-split
ACCOUNT_TOOLS = frozenset({"batch", "flow", "modal", "vold_kalman"})

LOOKUP_TIMEOUT_MS = 2000       # the session lookup: a slower database counts as down


class AccountRequired(Exception):
    """Answered by main.py with 401 `account_required`."""


class Gate:
    """The check of one request for one tool. The session is looked up at most once, and only when the data is not an
    example."""

    def __init__(self, tool: str, request: Request):
        self.tool = tool
        self.request = request
        self._refuse: bool | None = None

    def require(self, only_examples: Callable[[], bool]) -> None:
        """Raise `AccountRequired` unless this request may run the tool on this data. `only_examples` says whether all of it
        comes from the site's example files; it is only called when that decides the answer."""
        if self.tool not in ACCOUNT_TOOLS or self._refuse is False or not _sign_in_works(self.request):
            return
        if only_examples():
            return
        if self._refuse is None:
            self._refuse = _signed_out(self.request)
        if self._refuse:
            raise AccountRequired(self.tool)


def _sign_in_works(request: Request) -> bool:
    """Whether the person could sign in here and now: nothing is refused to someone who cannot."""
    offered = providers.offered(web.host_of(request))
    return bool(offered) and db.available() and any(p.reachable() for p in offered)


def require(tool: str, request: Request, only_examples: Callable[[], bool]) -> None:
    Gate(tool, request).require(only_examples)


def _signed_out(request: Request) -> bool:
    """True only when the database answered and there is no live session. The transaction also runs for a request without a
    cookie: it is what shows that the database still answers."""
    try:
        with db.connection(statement_timeout_ms=LOOKUP_TIMEOUT_MS) as conn:
            return sessions.user_of(conn, web.session_token(request)) is None
    except Exception as e:    # noqa: BLE001  (whatever fails, the tool is open; the message may quote data: the kind only)
        print(f"[accounts] session not checked ({type(e).__name__}): tool left open.", flush=True)
        return False
