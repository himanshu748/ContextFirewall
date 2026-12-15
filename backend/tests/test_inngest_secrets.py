"""Regression coverage for Inngest signing key; synthetic credentials only."""
from app.firewall.secrets import find_secrets, has_secret, label_for_kind, redact_text, redacted_kinds


TOKENS = ["signkey-prod-" + "a" * 64, "signkey-test-" + "b" * 64, "signkey-dev-" + "c" * 64]
KIND = "inngest_signing_key"


def test_inngest_keys_are_classified_and_redacted():
    assert label_for_kind(KIND) == "Inngest signing key"
    for token in TOKENS:
        matches = find_secrets(token)
        assert [item.kind for item in matches] == [KIND]
        safe = redact_text(token)
        assert safe == "«REDACTED:" + KIND + "»"
        assert not has_secret(safe)
        assert redacted_kinds(safe) == [KIND]


def test_inngest_does_not_mask_partial_or_embedded_keys():
    for token in TOKENS:
        for value in (token[:-1], "prefix_" + token, token + "_suffix"):
            assert all(item.kind != KIND for item in find_secrets(value))
