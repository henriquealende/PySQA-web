"""Rate limit by client address, shared by the bug reports and the sign-in (#40, #380).

The addresses live only in this process's memory, for the length of the window: they are never written down.

    PYSQA_TRUSTED_PROXY_HOPS   how many proxies in front of the app append to X-Forwarded-For (default 1; Render: 2); the
                               limit reads the address the outermost of them saw, never an entry the client wrote
"""
from __future__ import annotations

import os
import threading
import time
from collections import deque
from typing import Deque, Dict

TRUSTED_PROXY_HOPS = max(0, int(os.environ.get("PYSQA_TRUSTED_PROXY_HOPS", "1") or 0))
_PRUNE_AT = 10_000     # addresses kept before the expired ones are dropped


def client_address(request, hops: int) -> str:
    """The client address for a rate limit. Each proxy appends the address it received the request from to X-Forwarded-For,
    so with N trusted proxies the N-th entry from the right is the one the outermost proxy saw. Entries further left were written
    by the client (anyone can send "X-Forwarded-For: 1.2.3.4") and are ignored (issue #40)."""
    forwarded = [h.strip() for h in request.headers.get("x-forwarded-for", "").split(",") if h.strip()]
    if hops and forwarded:
        return forwarded[-min(hops, len(forwarded))]
    return request.client.host if request.client else "?"


class SlidingWindow:
    """At most `limit` hits per address in `window_s` seconds."""

    def __init__(self, limit: int, window_s: float):
        self.limit, self.window_s = limit, window_s
        self.hits: Dict[str, Deque[float]] = {}
        self._lock = threading.Lock()

    def allow(self, who: str) -> bool:
        """Count one more attempt of `who`; False (and not counted) when the window is full."""
        now = time.monotonic()
        with self._lock:
            if len(self.hits) >= _PRUNE_AT:
                for key in [k for k, q in self.hits.items() if not q or now - q[-1] > self.window_s]:
                    del self.hits[key]
            q = self.hits.setdefault(who, deque())
            while q and now - q[0] > self.window_s:
                q.popleft()
            if len(q) >= self.limit:
                return False
            q.append(now)
            return True
