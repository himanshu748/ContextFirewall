"""Run MCP through the FastAPI mount, real lifespan, SDK and identity resolver."""
from unittest.mock import AsyncMock, patch

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app import identity, main, mcp_server as server

VERSION = "2025-11-25"
KEY = "Bearer cf_live_test"
QUESTION = "What coding rules apply when working in this repo?"


@pytest.fixture(scope="module")
def client():
    # Each SDK session manager can be entered only once.
    with patch.object(main, "configure_cognee"), TestClient(main.app, base_url="https://example.hf.space") as http:
        yield http


def rpc(client, method, params, auth=None):
    headers = {"Accept": "application/json, text/event-stream", "MCP-Protocol-Version": VERSION}
    if auth is not None:
        headers["Authorization"] = auth
    response = client.post("/mcp", headers=headers, json={
        "jsonrpc": "2.0", "id": 1, "method": method, "params": params,
    })
    assert response.status_code == 200, response.text
    assert response.headers["content-type"].startswith("application/json")
    assert "mcp-session-id" not in response.headers
    return response.json()["result"]


def call(client, name, auth=None, **args):
    result = rpc(client, "tools/call", {"name": name, "arguments": args}, auth)
    assert not result["isError"], result
    text = result["content"][0]["text"]
    assert result["structuredContent"] == {"result": text}
    return text


def test_handshake_and_contract(client):
    hello = rpc(client, "initialize", {
        "protocolVersion": VERSION, "capabilities": {}, "clientInfo": {"name": "test", "version": "1"},
    })
    assert hello["serverInfo"]["name"] == "contextfirewall"
    assert hello["instructions"] == server.INSTRUCTIONS
    tools = rpc(client, "tools/list", {})["tools"]
    expected = {
        "get_trusted_context": {"task": None, "top_k": 12},
        "audit_context": {"task": None, "top_k": 12},
        "remember": {"text": None, "subject": "", "kind": "fact"},
        "forget_memory": {"memory_id": None, "reason": "rejected via MCP"},
        "improve_rules": {},
        "list_coding_rules": {"query": QUESTION},
    }
    assert sorted(t["name"] for t in tools) == sorted(expected)
    for tool in tools:
        schema = tool["inputSchema"]
        args = expected[tool["name"]]
        assert set(schema["properties"]) == set(args)  # no ctx or auth argument
        assert schema.get("required", []) == [k for k, v in args.items() if v is None]
        for name, default in args.items():
            prop = schema["properties"][name]
            assert prop["type"] == ("integer" if name == "top_k" else "string")
            assert prop.get("default") == default
        assert tool["outputSchema"]["properties"]["result"]["type"] == "string"


@pytest.fixture
def core(monkeypatch):
    monkeypatch.setenv("CF_WRITE_TOKEN", "test-admin")
    monkeypatch.setattr(identity, "_namespace_for_key", AsyncMock(return_value="tenant"))
    for attr, result in {
        "_build_pack": {"pack_markdown": "trusted"}, "_audit_memories": {},
        "_remember_fact": {"memory_id": "m1"}, "_forget_memory": {"status": "forgotten"},
        "_improve": {"message": "ok"}, "_recall_rules": "rule",
    }.items():
        monkeypatch.setattr(server, attr, AsyncMock(return_value=result))


def test_private_tools_and_next_anonymous_request(client, core):
    assert "trusted" in call(client, "get_trusted_context", KEY, task="deploy")
    identity._namespace_for_key.assert_awaited_once_with("cf_live_test")
    server._build_pack.assert_awaited_once_with("deploy", top_k=12, namespaces={"tenant"}, use_llm=True)
    assert "BLOCKED:" in call(client, "audit_context", KEY, task="deploy", top_k=3)
    server._audit_memories.assert_awaited_once_with("deploy", top_k=3, namespaces={"tenant"}, use_llm=True)
    assert "m1" in call(client, "remember", KEY, text="example")
    server._remember_fact.assert_awaited_once_with("example", subject=None, kind="fact", namespace="tenant")
    assert "forgotten" in call(client, "forget_memory", KEY, memory_id="m1")
    server._forget_memory.assert_awaited_once_with(
        "m1", reason="rejected via MCP", allowed_namespaces={"tenant"}, allow_demo=False
    )
    assert "rule" in call(client, "improve_rules", KEY)
    server._improve.assert_awaited_once_with({"tenant"}, rules_namespace="tenant")
    assert call(client, "list_coding_rules", KEY) == "rule"
    server._recall_rules.assert_awaited_with(QUESTION, namespaces={"tenant"})
    call(client, "get_trusted_context", task="public")
    server._build_pack.assert_awaited_with("public", top_k=12, namespaces={"demo"}, use_llm=False)


def test_anonymous_writes_are_read_only(client, core):
    for name, args in [("remember", {"text": "x"}), ("forget_memory", {"memory_id": "m"}), ("improve_rules", {})]:
        assert "read-only" in call(client, name, **args)
    server._remember_fact.assert_not_awaited()
    server._forget_memory.assert_not_awaited()
    server._improve.assert_not_awaited()


def test_admin_rules_scope(client, core):
    call(client, "improve_rules", "Bearer test-admin")
    server._improve.assert_awaited_once_with({"public", "demo"}, rules_namespace="demo")


@pytest.mark.parametrize("auth", ["Bearer cf_live_revoked", "Basic bad-format", "Bearer cf_live_outage"])
def test_no_demo_fallback_on_bad_credentials_or_outage(client, core, auth):
    if auth.endswith("outage"):
        identity._namespace_for_key.side_effect = HTTPException(503, "key store unavailable")
    else:
        identity._namespace_for_key.return_value = None
    result = rpc(client, "tools/call", {"name": "audit_context", "arguments": {"task": "t"}}, auth)
    assert result["isError"]
    expected_status = "503" if auth.endswith("outage") else "401"
    assert expected_status in result["content"][0]["text"]
    assert auth.split()[-1] not in str(result)
    server._audit_memories.assert_not_awaited()
