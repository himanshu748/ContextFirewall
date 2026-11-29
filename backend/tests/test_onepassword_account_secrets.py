"""Synthetic security regression tests for 1Password account Secret Key."""
from app.firewall.secrets import find_secrets, has_secret, label_for_kind, redact_text, redacted_kinds

TOKENS = ["A3-" + "A" * 6 + "-" + "B" * 11 + "-" + "C" * 5 + "-" + "D" * 5 + "-" + "E" * 5, "A3-" + "A" * 6 + "-" + "B" * 6 + "-" + "C" * 5 + "-" + "D" * 5 + "-" + "E" * 5 + "-" + "F" * 5]
KIND = "onepassword_account_secret_key"


def test_onepassword_account_tokens_are_redacted():
    assert label_for_kind(KIND) == "1Password account Secret Key"
    for token in TOKENS:
        assert [finding.kind for finding in find_secrets(token)] == [KIND]
        redacted = redact_text(token)
        assert redacted == "«REDACTED:" + KIND + "»"
        assert not has_secret(redacted)
        assert redacted_kinds(redacted) == [KIND]


def test_onepassword_account_rejects_partial_and_embedded_matches():
    for token in TOKENS:
        for text in (token[:-1], "z" + token, token + "_suffix"):
            assert all(finding.kind != KIND for finding in find_secrets(text))
