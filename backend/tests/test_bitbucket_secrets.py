"""Synthetic regression cases for Bitbucket API token."""
from app.firewall.secrets import find_secrets, has_secret, label_for_kind, redact_text, redacted_kinds

TOKENS = ["ATATT3xFfGF0" + "A" * 171 + "=" + "B" * 8]
KIND = "bitbucket_api_token"


def test_bitbucket_tokens_are_classified_and_redacted():
    assert label_for_kind(KIND) == "Bitbucket API token"
    for token in TOKENS:
        assert [f.kind for f in find_secrets(token)] == [KIND]
        redacted = redact_text(token)
        assert redacted == "«REDACTED:" + KIND + "»"
        assert not has_secret(redacted)
        assert redacted_kinds(redacted) == [KIND]


def test_bitbucket_rejects_short_embedded_and_extended_tokens():
    for token in TOKENS:
        for value in (token[:-1], "z" + token, token + "_suffix"):
            assert all(f.kind != KIND for f in find_secrets(value))
