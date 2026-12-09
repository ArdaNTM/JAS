"""Task-owned MCP client connections with deterministic transport teardown.

AnyIO stream/ClientSession cancel scopes MUST be exited by the same asyncio
Task that entered them.  Gateway request handlers and quarantine callbacks
are different tasks, so a connection-local owner processes serialized RPCs
and closes the transport on its own task rather than calling aclose() from
the arbitrary requesting task.
"""
from __future__ import annotations

import asyncio
import math
from contextlib import AsyncExitStack
from dataclasses import dataclass
from datetime import timedelta
from typing import Any

from mcp.client.session import ClientSession
from mcp.client.stdio import StdioServerParameters, stdio_client
from mcp.client.streamable_http import streamable_http_client


@dataclass(frozen=True, slots=True)
class MCPToolResult:
    """Result returned by an MCP tool invocation."""

    result: Any


class MCPConnection:
    """Managed MCP stdio / Streamable HTTP connection owned by one task."""

    def __init__(self, *, read_timeout_seconds: float | int | timedelta | None = None,
                 cancel_active_calls: bool = False) -> None:
        # MCP 2.0.0 forwards this value unchanged into anyio.fail_after().
        # Normalize at our SDK boundary, not inside a caller or the SDK.
        if isinstance(read_timeout_seconds, timedelta):
            read_timeout_seconds = read_timeout_seconds.total_seconds()
        if read_timeout_seconds is not None:
            if (isinstance(read_timeout_seconds, bool)
                    or not isinstance(read_timeout_seconds, (int, float))
                    or not 0 < read_timeout_seconds <= 300
                    or not math.isfinite(read_timeout_seconds)):
                raise ValueError("Invalid MCP read timeout")
            read_timeout_seconds = float(read_timeout_seconds)
        self._read_timeout: float | None = read_timeout_seconds
        self._cancel_active_calls = cancel_active_calls
        self._stack: AsyncExitStack | None = None
        self._session: ClientSession | None = None
        self._owner: asyncio.Task | None = None
        self._requests: asyncio.Queue | None = None
        self._ready: asyncio.Future | None = None
        self._close_result: asyncio.Future | None = None
        self._active_rpc = False
        self._idle_resource: asyncio.Future | None = None

    @property
    def session(self) -> ClientSession:
        if self._session is None:
            raise RuntimeError("MCP connection is not initialized")
        return self._session

    @property
    def is_connected(self) -> bool:
        return self._session is not None

    async def connect_stdio(self, server: StdioServerParameters) -> None:
        await self._open("stdio", server)

    async def connect_http(self, url: str) -> None:
        await self._open("http", url)

    async def _open(self, kind: str, target: Any) -> None:
        if self._owner is not None:
            raise RuntimeError("MCP connection is already open")
        loop = asyncio.get_running_loop()
        self._requests = asyncio.Queue()
        self._ready = loop.create_future()
        self._close_result = None
        self._owner = asyncio.create_task(
            self._serve(kind, target), name="aura-mcp-transport-owner",
        )
        # A timed-out initialize cannot cancel the owner task's AnyIO scopes
        # from the caller. The caller's finally/close requests owner cleanup.
        await asyncio.shield(self._ready)

    async def _serve(self, kind: str, target: Any) -> None:
        """Enter, use and EXIT both AnyIO scopes in this same Task."""
        stack = AsyncExitStack()
        self._stack = stack
        failure: BaseException | None = None
        try:
            if kind == "stdio":
                read, write = await stack.enter_async_context(stdio_client(target))
            else:
                read, write = await stack.enter_async_context(
                    streamable_http_client(target),
                )
            session_options = ({"read_timeout_seconds": self._read_timeout}
                               if self._read_timeout is not None else {})
            self._session = await stack.enter_async_context(ClientSession(read, write, **session_options))
            await self._session.initialize()
            if not self._ready.done():
                self._ready.set_result(None)

            assert self._requests is not None
            while True:
                operation, arguments, kwargs, answer = await self._requests.get()
                if operation == "__close__":
                    break
                # A cancelled queued request has no remaining caller. Never
                # start it after the client has already given up.
                if answer.cancelled():
                    continue
                self._active_rpc = True
                try:
                    invoke = getattr(self.session, operation)
                    if self._cancel_active_calls and operation in {"call_tool", "read_resource"}:
                        result = await self._await_cancellable_call(invoke(*arguments, **kwargs), answer)
                    else:
                        result = await invoke(*arguments, **kwargs)
                except Exception as exc:
                    if not answer.done():
                        answer.set_exception(exc)
                else:
                    if not answer.done():
                        answer.set_result(result)
                finally:
                    self._active_rpc = False
        except BaseException as exc:
            failure = exc
        finally:
            try:
                # An ExitStack holds AnyIO cancel scopes from stdio_client and
                # ClientSession. NEVER delegate its aclose() to another task.
                await stack.aclose()
            except BaseException as exc:
                if failure is None:
                    failure = exc
            finally:
                self._session = None
                self._stack = None
                if self._ready is not None and not self._ready.done():
                    self._ready.set_exception(
                        failure or RuntimeError("MCP connection stopped before initialize"),
                    )
                if self._requests is not None:
                    while not self._requests.empty():
                        operation, _, _, answer = self._requests.get_nowait()
                        if answer is not None and not answer.done():
                            answer.set_exception(
                                failure or RuntimeError("MCP connection closed"),
                            )
                if self._close_result is not None and not self._close_result.done():
                    initialized = (self._ready is not None and self._ready.done()
                                   and not self._ready.cancelled()
                                   and self._ready.exception() is None)
                    if (failure is None or not initialized
                            or isinstance(failure, asyncio.CancelledError)):
                        # Initialize already reported its own exception to the
                        # caller. Closing its partially opened transport is
                        # still a successful, idempotent cleanup operation.
                        self._close_result.set_result(None)
                    else:
                        self._close_result.set_exception(failure)

    @staticmethod
    async def _await_cancellable_call(call, answer):
        # The SDK sees cancellation of its actual call task and forwards a
        # cancellation notification for exactly that request over MCP stdio.
        task = asyncio.create_task(call)
        try:
            done, _ = await asyncio.wait({task, answer}, return_when=asyncio.FIRST_COMPLETED)
            if task in done:
                return task.result()
            return None
        finally:
            if not task.done():
                task.cancel()
            await asyncio.gather(task, return_exceptions=True)

    async def _request(self, operation: str, *arguments: Any, **kwargs: Any) -> Any:
        if (self._session is None or self._owner is None
                or self._owner.done() or self._close_result is not None):
            raise RuntimeError("MCP connection is not initialized")
        if operation in {"list_tools", "call_tool"}:
            # Authorized Gateway calls discover the live schema before
            # invoking the tool. A best-effort resource check must yield
            # before that prerequisite, not just at the final invocation.
            self._retire_optional_resource()
        answer = asyncio.get_running_loop().create_future()
        assert self._requests is not None
        self._requests.put_nowait((operation, arguments, kwargs, answer))
        return await answer

    def _retire_optional_resource(self) -> None:
        # Only read_resource_if_idle on an already-open, explicitly
        # cancellable connection can create this request's own ticket.
        # The owner task still runs and retires the normal MCP RPC.
        if self._idle_resource is not None:
            self._idle_resource.cancel()

    async def read_resource_if_idle(self, uri: str) -> Any | None:
        """Best-effort observation on an already-open cancellable transport."""
        if (not self._cancel_active_calls or not self.is_connected or self._owner is None
                or self._owner.done() or self._close_result is not None or self._requests is None
                or self._active_rpc or not self._requests.empty() or self._idle_resource is not None):
            return None
        answer = asyncio.get_running_loop().create_future()
        self._idle_resource = answer
        self._requests.put_nowait(("read_resource", (uri,), {}, answer))
        try:
            return await asyncio.shield(answer)
        except asyncio.CancelledError:
            caller = asyncio.current_task()
            if caller is not None and caller.cancelling():
                answer.cancel()
                raise
            return None
        finally:
            if self._idle_resource is answer:
                self._idle_resource = None

    async def list_tools(self) -> Any:
        return await self._request("list_tools")

    async def call_tool(
        self, name: str, arguments: dict[str, Any] | None = None,
    ) -> Any:
        result = await self._request("call_tool", name, arguments=arguments)
        structured = getattr(result, "structured_content", None)
        return structured if structured is not None else result

    async def close(self) -> None:
        """Send teardown to the scope-owning task; callers may be other tasks."""
        owner = self._owner
        if owner is None:
            return
        if self._close_result is None:
            self._close_result = asyncio.get_running_loop().create_future()
            if owner.done():
                self._close_result.set_result(None)
            elif self._ready is not None and not self._ready.done():
                # Initialization in progress: cancel the owner itself, which
                # will unwind its own AsyncExitStack without cross-task exit.
                owner.cancel()
            else:
                assert self._requests is not None
                self._retire_optional_resource()
                self._requests.put_nowait(("__close__", (), {}, None))
        try:
            await asyncio.shield(self._close_result)
            await asyncio.gather(owner, return_exceptions=True)
        finally:
            if owner.done():
                self._owner = None
                self._requests = None
                self._ready = None
                self._close_result = None
