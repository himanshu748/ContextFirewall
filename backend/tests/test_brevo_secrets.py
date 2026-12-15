"""Synthetic security regression tests for Brevo API key."""
from app.firewall.secrets import find_secrets, has_secret, label_for_kind, redact_text, redacted_kinds

TOKENS = ["xkeysib-" + "a" * 64 + "-" + "B" * 16]
KIND = "brevo_api_key"


def test_brevo_tokens_are_redacted():
    assert label_for_kind(KIND) == "Brevo API key"
    for token in TOKENS:
        assert [finding.kind for finding in find_secrets(token)] == [KIND]
        redacted = redact_text(token)
        assert redacted == "«REDACTED:" + KIND + "»"
        assert not has_secret(redacted)
        assert redacted_kinds(redacted) == [KIND]


def test_brevo_rejects_partial_and_embedded_matches():
    for token in TOKENS:
        for text in (token[:-1], "z" + token, token + "_suffix"):
            assert all(finding.kind != KIND for finding in find_secrets(text))
