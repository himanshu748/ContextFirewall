# Firewall checks

Every candidate memory is evaluated by four checks in `backend/app/firewall/checks.py`. The order in `audit_cluster` is secret, staleness, contradiction, evidence. A memory enters the trusted pack only if all four pass. Severity `block` fails the memory; `info` passes.

Constants (exact values from the source):

- `MIN_TRUST = 0.40`
- `VERY_LOW_TRUST = 0.30`

Authority ranking used by staleness and contradiction (`_authority`):

```
(round(trust_score, 3), len(evidence_event_ids), created_at)
```

Higher trust, then more evidence, then more recent wins.

## 1. Secret

**Inputs:** memory `text` and `subject`.

**Rule:** Pure deterministic scan via `find_secrets` and `redacted_kinds` in `secrets.py`. Any detected credential pattern, or a redaction marker left from ingest, blocks the memory. Secrets are also stripped before any write, so they never persist; this check is defense in depth on the read path.

**Outcome:**
- Block: "Leaked credential blocked: ..."
- Pass: "No credentials detected."

## 2. Staleness

**Inputs:** the candidate and the full recalled cluster of same-subject peers.

**Rule:**
- If `peer_group_incomplete` is set, block (audit limit exceeded; cannot prove currency).
- Otherwise collect same-subject peers that are strictly newer, themselves pass secret and evidence checks, and have authority ≥ the candidate.
- If any such peer exists, the candidate is stale.

**Outcome:**
- Block: "Stale: superseded by a newer value for “{subject}”: ..."
- Pass: "Current: no newer value on this subject."

## 3. Contradiction

**Inputs:** candidate + same-subject peers that are not strictly newer.

**Rule:**
- Only stronger peers (higher authority) can contradict. The stronger side always wins; the weaker side is the one that can be blocked.
- When `use_llm=True` (default), an LLM call (`_llm_contradiction`) adjudicates whether a stronger peer is logically incompatible. Invalid or unavailable responses fall through.
- Deterministic fallback: a stronger peer whose text differs and whose trust is at least 0.15 higher, while the candidate's own trust is below 0.6.

**Known limitations:** LLM path can be unavailable; the deterministic fallback is intentionally conservative. Related open issues: #38, #39, #40.

**Outcome:**
- Block: "Contradiction: ..." or "Contradicted by a better-supported memory: ..."
- Pass: "No more-authoritative conflicting memory." / "No contradiction with established memories." / "No contradiction (LLM-adjudicated)."

## 4. Evidence / trust

**Inputs:** `trust_score` and presence of `evidence_event_ids`.

**Rule** (`evidence_check`, default `min_trust=MIN_TRUST`):
- trust < 0.30 → block (very low trust).
- trust < 0.40 and no evidence linked → block.
- otherwise pass.

Trust scores themselves are computed at ingest by `compute_trust` in `backend/app/cognee_runtime/ingest.py`:

- If an explicit `trust_score` is already present, clamp it to [0, 1].
- Otherwise start at 0.5, then:
  - +0.2 if any evidence events exist
  - +min(0.2, 0.07 * (reinforcement_count - 1))
  - +0.15 if verified
  - -0.4 if unsupported
  - -0.3 if deprecated
- Final value is rounded to three decimal places and clamped.

**Outcome:**
- Block: "Unsupported: trust X.XX is below 0.30..." or "Unsupported: trust X.XX < 0.40 and no evidence..."
- Pass: "Supported (trust X.XX[, evidence linked])."

## Worked example (demo session)

The bundled sample session contains both a leaked credential (blocked by the secret check) and a superseded deploy target (blocked by staleness). After `POST /demo/seed`, a call to `POST /audit` or `POST /pack` with a query about deployment shows the older memory blocked and the newer one (higher authority) allowed, provided it has adequate trust or evidence.

All thresholds and ranking rules above match the current `main` branch source.
