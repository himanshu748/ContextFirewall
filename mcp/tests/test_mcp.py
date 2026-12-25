"""Tests for the ContextFirewall MCP server (local stdio package).

Part A (write path) runs against a local mock HTTP server, so it never touches a real
graph. It proves remember / forget_memory build the right requests and parse responses.

Part B (read path + protocol) spawns the real MCP server over stdio via the official MCP
client SDK, lists tools, and calls get_trusted_context against a live API, proving
end-to-end MCP conformance. The target API is CF_API_BASE (default: the public Space);
set it to http://127.0.0.1:8000 to test against a local backend.

Run the offline regression tests with pytest after installing this package.
Run:  python -m tests.test_mcp   (from the mcp/ directory, with `mcp` installed)
"""
from __future__ import annotations

import asyncio
import json
import os
import sys
import sysconfig
import threading
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

MCP_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LIVE_BASE = os.environ.get("CF_API_BASE", "https://himanshukumarjha-contextfirewall.hf.space")
sys.path.insert(0, MCP_DIR)

EXPECTED_TOOLS = {
    "get_trusted_context",
    "audit_context",
    "remember",
    "forget_memory",
    "improve_rules",
    "list_coding_rules",
}


# ----------------------------- Part A: mock write path -----------------------------
class _Mock(BaseHTTPRequestHandler):
    @property
    def captured(self):
        return self.server.captured

    def log_message(self, *a):  # silence
        pass

    def _send(self, obj):
        data = json.dumps(obj).encode()
        self.send_response(200)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        self.captured.append((self.path, None, self.headers.get("Authorization")))
        if self.headers.get("Authorization") == "Bearer cf_live_revoked":
            self.send_error(401, "private upstream detail")
            return
        self._send({"rules": "test rule"})

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
        self.captured.append((self.path, body, self.headers.get("Authorization")))
        if self.path == "/remember":
            self._send({
                "memory_id": "mock:m1", "subject": body.get("subject"), "kind": body.get("kind"),
                "session_id": "mock", "cognified": False, "nodes_added": 3, "message": "ok (mock)",
            })
        elif self.path == "/forget":
            self._send({"memory_id": body["memory_id"], "status": "forgotten", "message": "removed (mock)"})
        elif self.path == "/pack":
            self._send({"pack_markdown": "test pack", "audit": {"passed_count": 1, "blocked_count": 0}})
        elif self.path == "/audit":
            self._send({"candidates": []})
        elif self.path == "/improve":
            self._send({"message": "improved", "rules_total": 1, "rules_added": 1})
        else:
            self.send_response(404)
            self.end_headers()


@contextmanager
def mock_api():
    with ThreadingHTTPServer(("127.0.0.1", 0), _Mock) as srv:
        srv.captured = []
        thread = threading.Thread(target=srv.serve_forever, daemon=True)
        thread.start()
        try:
            yield f"http://127.0.0.1:{srv.server_port}", srv.captured
        finally:
            srv.shutdown()
            thread.join()


def part_a_write_path() -> None:
    from unittest.mock import patch
    import contextfirewall_mcp as cf

    with mock_api() as (base, captured), patch.dict(os.environ, CF_API_BASE=base, CF_API_KEY=""):
        out = cf._impl_remember("Deploy with `make release`.", subject="deploy command", kind="command")
        assert "mock:m1" in out
        assert captured[-1] == ("/remember", {
            "text": "Deploy with `make release`.", "subject": "deploy command", "kind": "command",
        }, None)
        out = cf._impl_forget_memory("tf:m_demo", reason="qa")
        assert "forgotten" in out
        assert captured[-1] == ("/forget", {"memory_id": "tf:m_demo", "reason": "qa"}, None)
        print("PASS: remember and forget requests")


def installed_server(base, key):
    from mcp import StdioServerParameters

    executable = "contextfirewall-mcp.exe" if os.name == "nt" else "contextfirewall-mcp"
    command = Path(sysconfig.get_path("scripts")) / executable
    return StdioServerParameters(command=str(command), args=[], env={"CF_API_BASE": base, "CF_API_KEY": key})


def test_stdio_auth_failure():
    from mcp import Client

    async def check(base):
        async with Client(installed_server(base, "cf_live_revoked"), read_timeout_seconds=15) as client:
            result = await client.call_tool("list_coding_rules", {"query": "private-query"})
            assert result.is_error
            text = result.content[0].text
            assert "HTTP 401" in text
            assert "private" not in text and "cf_live_revoked" not in text

    with mock_api() as (base, captured):
        asyncio.run(check(base))
        assert len(captured) == 1  # never retry as anonymous


def test_installed_stdio():
    """Start the installed entry point with only the package dependencies and a loopback API."""
    from mcp import Client

    async def check(base, key, mode):
        params = installed_server(base, key)
        async with Client(params, mode=mode, read_timeout_seconds=15) as client:
            tools = (await client.list_tools()).tools
            assert sorted(t.name for t in tools) == sorted(EXPECTED_TOOLS)
            for name, args, expected in [
                ("get_trusted_context", {"task": "a"}, "test pack"),
                ("audit_context", {"task": "b"}, "BLOCKED:"),
                ("remember", {"text": "example"}, "mock:m1"),
                ("forget_memory", {"memory_id": "mock:m1"}, "forgotten"),
                ("improve_rules", {}, "improved"),
                ("list_coding_rules", {}, "test rule"),
            ]:
                result = await client.call_tool(name, args)
                assert not result.is_error
                assert expected in result.content[0].text
                assert result.structured_content == {"result": result.content[0].text}

    with mock_api() as (base, captured):
        for key, mode in [("cf_live_test", "auto"), ("", "legacy")]:
            captured.clear()
            asyncio.run(check(base, key, mode))
            assert [(path, body) for path, body, _ in captured] == [
                ("/pack", {"query": "a", "top_k": 12}),
                ("/audit", {"query": "b", "top_k": 12}),
                ("/remember", {"text": "example", "subject": None, "kind": "fact"}),
                ("/forget", {"memory_id": "mock:m1", "reason": "rejected via MCP"}),
                ("/improve", {}), ("/rules", None),
                ("/rules?query=What+coding+rules+apply+when+working+in+this+repo%3F", None),
            ]
            assert {header for _, _, header in captured} == ({f"Bearer {key}"} if key else {None})


# ------------------------- Part B: live read path + MCP protocol -------------------------
async def part_b_protocol() -> None:
    from mcp import Client, StdioServerParameters

    child_env = {**os.environ, "CF_API_BASE": LIVE_BASE, "PYTHONPATH": MCP_DIR}
    params = StdioServerParameters(command=sys.executable, args=["-m", "contextfirewall_mcp"], env=child_env)

    async with Client(params) as session:
        tools = sorted(t.name for t in (await session.list_tools()).tools)
        assert tools == sorted(EXPECTED_TOOLS), tools
        print(f"PASS B1: MCP handshake OK, tools exposed = {tools}")

        res = await session.call_tool("get_trusted_context", {"task": "How do I deploy taskflow-api safely?"})
        assert not res.is_error
        text = "".join(getattr(c, "text", "") for c in res.content)
        assert "approved" in text and "blocked" in text, text[:300]
        print("PASS B2: get_trusted_context returns a live governed pack over MCP")
        print("---- live pack (first 240 chars) ----")
        print(text[:240])


if __name__ == "__main__":
    part_a_write_path()
    asyncio.run(part_b_protocol())
    print("\nALL MCP TESTS PASSED")
