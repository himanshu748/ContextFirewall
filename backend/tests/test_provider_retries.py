from __future__ import annotations

import asyncio
from types import SimpleNamespace

import httpx
import pytest

from app.cognee_runtime import hf_embeddings, llm


@pytest.fixture(params=["chat", "embeddings"])
def provider(request, monkeypatch):
    if request.param == "chat":
        monkeypatch.setenv("LLM_API_KEY", "fake")

        def call(attempts):
            return llm.chat([], max_retries=attempts)

        return (
            llm, call, llm.LLMUnavailable, 8,
            {"choices": [{"message": {"content": "ok"}}]}, "ok",
        )

    monkeypatch.setattr(hf_embeddings.HFRouterEmbeddingEngine, "get_tokenizer", lambda self: None)

    def call(attempts):
        engine = hf_embeddings.HFRouterEmbeddingEngine(dimensions=2, max_retries=attempts)
        return engine.embed_text(["test"])

    return hf_embeddings, call, RuntimeError, 16, [[0.25, 0.75]], [[0.25, 0.75]]


@pytest.fixture
def mock_requests(monkeypatch):
    client = httpx.AsyncClient

    def configure(module, outcomes):
        pending = iter(outcomes)
        events = []

        def respond(request):
            events.append("post")
            outcome = next(pending)
            if outcome == "offline":
                raise httpx.ConnectError("offline", request=request)
            return outcome

        async def sleep(delay):
            events.append(delay)

        monkeypatch.setattr(
            module, "httpx", SimpleNamespace(
                AsyncClient=lambda **kwargs: client(transport=httpx.MockTransport(respond), **kwargs),
                TimeoutException=httpx.TimeoutException,
                TransportError=httpx.TransportError,
            )
        )
        monkeypatch.setattr(module, "asyncio", SimpleNamespace(sleep=sleep))
        return events

    return configure


@pytest.mark.parametrize("failure", [503, "offline"])
@pytest.mark.parametrize("attempts", [1, 7])
def test_exhaustion_only_waits_between_attempts(provider, mock_requests, failure, attempts):
    module, call, error, cap, _, _ = provider
    outcome = "offline" if failure == "offline" else httpx.Response(failure)
    events = mock_requests(module, [outcome] * attempts)

    terminal_error = "ConnectError.*offline" if failure == "offline" else "HTTP 503"
    with pytest.raises(error, match=rf"failed after {attempts} retries: .*{terminal_error}"):
        asyncio.run(call(attempts))

    expected = []
    for attempt in range(attempts - 1):
        expected.extend(["post", min(2**attempt, cap)])
    assert events == [*expected, "post"]


def test_recovers_from_status_and_transport_errors(provider, mock_requests):
    module, call, _, _, payload, result = provider
    events = mock_requests(module, [httpx.Response(429), "offline", httpx.Response(200, json=payload)])

    assert asyncio.run(call(3)) == result
    assert events == ["post", 1, "post", 2, "post"]


def test_nonretryable_response_fails_immediately(provider, mock_requests):
    module, call, error, _, _, _ = provider
    events = mock_requests(module, [httpx.Response(400, text="bad request")])

    with pytest.raises(error, match="400: bad request"):
        asyncio.run(call(3))
    assert events == ["post"]


def test_chat_json_falls_back_immediately_after_exhaustion(monkeypatch, mock_requests):
    monkeypatch.setenv("LLM_API_KEY", "fake")
    events = mock_requests(llm, [httpx.Response(503)])
    fallback = {"status": "unavailable"}

    assert asyncio.run(llm.chat_json([], max_retries=1, default=fallback)) == fallback
    assert events == ["post"]
