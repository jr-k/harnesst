"""The relay between a run and a connected computer, both sides for real: the
bridge posts to the service's own functions, over an in-memory transport."""

import asyncio
import contextlib
from uuid import uuid4

import httpx
import pytest

from app.computers import relay, service
from app.computers.bridge import Bridge, LocalSudoStore
from app.computers.schemas import ComputerEvents
from app.desktop import elevation
from app.mcp.client.connection import ConnectionSpec, build_client


class _Stream(httpx.AsyncByteStream):
    def __init__(self, events):
        self.events = events

    async def __aiter__(self):
        async for event in self.events:
            yield event.encode()

    async def aclose(self):
        await self.events.aclose()


class Server(httpx.AsyncBaseTransport):
    """The server's two computer endpoints; `failure` breaks its posts."""

    def __init__(self):
        self.computer_id = uuid4()
        self.user_id = uuid4()
        self.failure = None
        self.connected = asyncio.Event()

    async def handle_async_request(self, request):
        if request.method == "GET":
            events = service.stream_computer(self.computer_id, self.user_id)
            return httpx.Response(200, stream=_Stream(events), request=request)
        body = await request.aread()
        if self.failure is not None and (status := self.failure(body)):
            return httpx.Response(status, request=request)
        events = ComputerEvents.model_validate_json(body).events
        await service.deliver(self.computer_id, events)
        self.connected.set()
        return httpx.Response(200, request=request)

    async def call(self, tool, **arguments):
        transport = relay.ComputerRelayTransport(str(self.computer_id))
        spec = ConnectionSpec(url="computer://test", transport=transport)
        async with asyncio.timeout(8), build_client(spec) as client:
            result = await client.call_tool(tool, arguments, raise_on_error=False)
            return result.content[0].text


@pytest.fixture
async def server(monkeypatch, tmp_path):
    async def touch(_computer_id):
        return None

    monkeypatch.setattr(service, "_touch", touch)
    monkeypatch.setattr(relay, "_PING_INTERVAL_SECONDS", 0.2)
    monkeypatch.setattr(relay, "_PING_TIMEOUT_SECONDS", 1)
    server = Server()
    real_client = httpx.AsyncClient
    monkeypatch.setattr(
        "app.computers.bridge.httpx.AsyncClient",
        lambda **kwargs: real_client(**kwargs, transport=server),
    )
    store = LocalSudoStore(tmp_path / "state", "key")
    monkeypatch.setattr(elevation, "_settings_source", store.settings, raising=False)
    server.store = store
    return server


@contextlib.asynccontextmanager
async def connected(server):
    server.connected.clear()
    bridge = Bridge("http://server", "token", server.user_id, server.store)
    task = asyncio.create_task(bridge.run())
    try:
        async with asyncio.timeout(5):
            await server.connected.wait()
        yield bridge
    finally:
        task.cancel()
        with contextlib.suppress(asyncio.CancelledError, Exception):
            await task


async def appears(path):
    async with asyncio.timeout(5):
        while not path.exists():  # noqa: ASYNC110
            await asyncio.sleep(0.02)


async def test_commands_run_in_parallel(server):
    async with connected(server):
        started = asyncio.get_running_loop().time()
        answers = await asyncio.gather(
            *(
                server.call("run_command", command="sleep 0.6; echo ok")
                for _ in range(6)
            )
        )
        assert all(answer.startswith("ok") for answer in answers)
        assert asyncio.get_running_loop().time() - started < 2.4


async def test_background_process_does_not_hold_the_call(server):
    async with connected(server):
        answer = await server.call("run_command", command="sleep 3 & echo started")
    assert answer.startswith("started")
    assert "still running in the background" in answer


async def test_a_restarted_app_fails_the_pending_call(server, tmp_path):
    started = tmp_path / "started"
    async with connected(server):
        call = asyncio.create_task(
            server.call("run_command", command=f"touch {started}; sleep 5")
        )
        await appears(started)
    async with connected(server):
        with pytest.raises(Exception, match="connection to this computer was lost"):
            await call
        assert (await server.call("run_command", command="echo ok")).startswith("ok")


async def test_a_silent_computer_fails_the_pending_call(server, tmp_path):
    started = tmp_path / "started"
    async with connected(server) as bridge:
        call = asyncio.create_task(
            server.call("run_command", command=f"touch {started}; sleep 5")
        )
        await appears(started)
        bridge._dispatch = lambda _event: None  # asleep, its stream still open
        with pytest.raises(Exception, match="connection to this computer was lost"):
            await call


async def test_an_answer_waits_for_the_server_to_come_back(server, monkeypatch):
    async with connected(server):

        def outage(_body):
            raise httpx.ConnectError("down")

        monkeypatch.setattr(relay, "_PING_TIMEOUT_SECONDS", 6)
        call = asyncio.create_task(
            server.call("run_command", command="sleep 0.5; echo ok")
        )
        await asyncio.sleep(0.3)
        server.failure = outage
        await asyncio.sleep(1.5)
        server.failure = None
        assert (await call).startswith("ok")


async def test_a_refused_answer_becomes_an_error_and_spares_the_others(
    server, tmp_path
):
    big = tmp_path / "big.txt"
    big.write_text(("x" * 100 + "\n") * 1_000)
    async with connected(server):
        server.failure = lambda body: 413 if len(body) > 50_000 else None
        refused, neighbour = await asyncio.gather(
            server.call("read_file", path=str(big)),
            server.call("run_command", command="echo ok"),
            return_exceptions=True,
        )
        assert "too large" in str(refused)
        assert neighbour.startswith("ok")


async def test_an_older_stream_ending_keeps_the_computer_online(
    server, fake_shared_redis
):
    old = service.stream_computer(server.computer_id, server.user_id)
    await anext(old)
    new = service.stream_computer(server.computer_id, server.user_id)
    await anext(new)
    key = relay.online_key(str(server.computer_id))
    await old.aclose()
    assert await fake_shared_redis.exists(key)
    await new.aclose()
    assert not await fake_shared_redis.exists(key)


async def test_an_answer_posted_twice_is_ignored(server, monkeypatch):
    deliver = service.deliver

    async def twice(computer_id, events):
        await deliver(computer_id, events)
        await deliver(computer_id, events)

    monkeypatch.setattr(service, "deliver", twice)
    async with connected(server):
        for _ in range(2):
            answer = await server.call("run_command", command="echo ok")
            assert answer.startswith("ok")
