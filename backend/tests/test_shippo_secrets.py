"""Synthetic regression cases for Shippo API token."""
from app.firewall.secrets import find_secrets, has_secret, label_for_kind, redact_text, redacted_kinds

TOKENS = ["shippo_live_" + "a" * 40, "shippo_test_" + "b" * 40]
KIND = "shippo_api_token"


def test_shippo_tokens_are_classified_and_redacted():
    assert label_for_kind(KIND) == "Shippo API token"
    for token in TOKENS:
        assert [f.kind for f in find_secrets(token)] == [KIND]
        redacted = redact_text(token)
        assert redacted == "«REDACTED:" + KIND + "»"
        assert not has_secret(redacted)
        assert redacted_kinds(redacted) == [KIND]


def test_shippo_rejects_short_embedded_and_extended_tokens():
    for token in TOKENS:
        for value in (token[:-1], "z" + token, token + "_suffix"):
            assert all(f.kind != KIND for f in find_secrets(value))
