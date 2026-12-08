# Architecture

ContextFirewall sits between an MCP or REST client and Cognee. Every recall is filtered by four deterministic (or LLM-assisted with fallback) checks before any memory is returned as trusted context.

```mermaid
flowchart TD
    Client[MCP client or REST caller] --> Identity[identity.py: API key → namespace]
    Identity --> Recall[recall_memory_candidates]
    Recall --> Cluster[candidate cluster of Memory nodes]
    Cluster --> Checks[audit_cluster: secret → staleness → contradiction → evidence]
    Checks --> Pack[trusted pack of memories that passed all four]
    Pack --> Client
    Checks -.->|blocked| Drop[never returned]
```

## Request flow

1. An MCP tool or REST endpoint receives a query (or a `remember` write).
2. `app/identity.py` resolves the caller's API key to a namespace. Unauthenticated callers get `namespace="public"` with `can_write=False` and read access only to the `demo` namespace. Authenticated API keys map to a private namespace. Namespaces are isolated: a caller never sees another account's memories.
3. For recall paths, `app/cognee_runtime/recall.py` fetches candidate `Memory` nodes (vector search joined with graph properties) scoped to the caller's read namespaces.
4. `app/firewall/audit.py` runs `audit_cluster`, which applies the four checks in fixed order. A memory must pass every check to enter the trusted pack.
5. The pack (or the full per-memory verdicts) is returned. Blocked memories are omitted from the pack; their reasons are available via the audit endpoint.

Writes (`remember`, session ingest) go through the same identity layer, redact secrets before any storage write, then insert typed nodes and optionally cognify the transcript. Unauthenticated callers cannot write.

## Cognee data model

Typed nodes (defined in `app/cognee_runtime/schema.py`) form a deterministic graph the firewall audits:

```
Repo → AgentSession → SessionEvent
                 → Memory  (may supersedes another Memory)
```

- `Repo`, `AgentSession`, `SessionEvent`, `Memory` are inserted directly via `add_data_points`.
- A second path (`cognee.add` + `cognify`) builds a richer entity graph from the session transcript for GRAPH_COMPLETION and the visual graph.
- Distilled coding rules live as `Rule` nodes in a separate node set, retrieved via `SearchType.CODING_RULES`.

`Memory` nodes carry `trust_score`, `evidence_event_ids`, `created_at`, `subject`, and optional `supersedes` edges.

## Namespaces and isolation

- Each authenticated API key maps to one private namespace; reads and writes are filtered to that namespace.
- Unauthenticated callers cannot write (`can_write=False`). They read only the `demo` namespace.
- `public` and `demo` are distinct namespaces in `app/identity.py`. The bundled sample session lives in `demo` and is read-only for ordinary callers.
- Supabase RLS (when Postgres is configured) enforces the same isolation at the table level.

## Storage profiles

Switched in `app/cognee_runtime/bootstrap.py` by environment variables:

| Profile | Graph | Vector | Relational | When |
|---------|-------|--------|------------|------|
| Dev (default) | Kuzu / local | LanceDB | SQLite | Local development, no credentials beyond an optional HF token |
| Prod | Neo4j Aura | Supabase pgvector | Supabase Postgres | Hosted Hugging Face Space / Vercel console |

The same application code runs in both profiles. Model and embedding endpoints are also env-configurable, so a fully local deployment (Ollama or any OpenAI-compatible server) is possible.

See also the high-level diagram in the root README and the detailed check reference in [CHECKS.md](CHECKS.md).
