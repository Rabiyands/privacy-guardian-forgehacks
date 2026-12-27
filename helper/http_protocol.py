"""Lifecycle guard for the pinned Uvicorn 0.54.0 / h11 0.16.0 server.

Windows Proactor can deliver an already completed read after transport.close().
Upstream H11Protocol.shutdown() has already sent ConnectionClosed to h11 at
that point. Parsing that late packet would try a 400 Response in state CLOSED.
Stop at the connection boundary: don't parse or dispatch data after closure.
Open/in-flight requests and their existing validation are otherwise unchanged.
"""
import h11
from uvicorn.protocols.http.h11_impl import H11Protocol


class ClosingAwareH11Protocol(H11Protocol):
    def data_received(self, data: bytes) -> None:
        if self.transport.is_closing() or self.conn.our_state in (h11.CLOSED, h11.ERROR):
            self.transport.close()
            return
        super().data_received(data)
