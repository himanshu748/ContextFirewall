"""Synthetic tests for Stripe test secret or restricted key."""
from app.firewall.secrets import find_secrets, has_secret, label_for_kind, redact_text, redacted_kinds

TOKENS = ["sk_test_" + "A" * 16, "rk_test_" + "B" * 16]
KIND = "stripe_test_secret_key"


def test_stripe_test_redacts_named_tokens():
    assert label_for_kind(KIND) == "Stripe test secret or restricted key"
    for token in TOKENS:
        assert [finding.kind for finding in find_secrets(token)] == [KIND]
        safe = redact_text(token)
        assert safe == "«REDACTED:" + KIND + "»"
        assert not has_secret(safe)
        assert redacted_kinds(safe) == [KIND]


def test_stripe_test_rejects_partial_and_embedded_tokens():
    for token in TOKENS:
        for text in (token[:-1], "z" + token, token + "_suffix"):
            assert all(finding.kind != KIND for finding in find_secrets(text))
