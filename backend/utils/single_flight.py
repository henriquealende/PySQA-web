"""Identical requests that arrive while the first is still computing share its result (single flight).

A view that re-mounts, or a browser that aborts and re-sends a fetch, used to start the same calculation
again on the server (a synchronous handler is not stopped when its browser leaves). On 2026-12-15 four
identical 1/3-octave requests plus an order map and an envelope of a 72 s stereo file ran at once and the
service was killed for memory. Now the first request computes and the others wait for its answer.
"""
from __future__ import annotations

import threading
from typing import Any, Callable, Dict, Hashable, Optional

from utils.limits import RequestCancelled


class _Call:
    __slots__ = ("done", "result", "error")

    def __init__(self) -> None:
        self.done = threading.Event()
        self.result: Any = None
        self.error: Optional[BaseException] = None


_LOCK = threading.Lock()
_CALLS: Dict[Hashable, _Call] = {}


def in_flight() -> int:
    """How many distinct calculations are running now (for the tests)."""
    with _LOCK:
        return len(_CALLS)


def run(key: Hashable, fn: Callable[[], Any], cancelled: Optional[Callable[[], bool]] = None) -> Any:
    """fn() once per key at a time: a call made while another with the same key runs gets that call's result.

    cancelled: asked while waiting for the other call; when the browser is gone the wait ends with
    RequestCancelled. When the call being waited for was itself cancelled (its own browser left),
    the waiting request computes in its turn instead of failing.
    """
    while True:
        with _LOCK:
            call = _CALLS.get(key)
            leader = call is None
            if leader:
                call = _CALLS[key] = _Call()
        if leader:
            try:
                call.result = fn()
                return call.result
            except BaseException as exc:
                call.error = exc
                raise
            finally:
                with _LOCK:
                    _CALLS.pop(key, None)
                call.done.set()
        while not call.done.wait(0.25):
            if cancelled is not None and cancelled():
                raise RequestCancelled()
        if isinstance(call.error, RequestCancelled):
            continue                     # the first browser left: this one computes
        if call.error is not None:
            raise call.error
        return call.result
