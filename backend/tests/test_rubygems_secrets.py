"""Synthetic regression cases for RubyGems API key."""
from app.firewall.secrets import find_secrets, has_secret, label_for_kind, redact_text, redacted_kinds

TOKENS = ["rubygems_" + "a" * 48]
KIND = "rubygems_api_key"


def test_rubygems_tokens_are_classified_and_redacted():
    assert label_for_kind(KIND) == "RubyGems API key"
    for token in TOKENS:
        assert [f.kind for f in find_secrets(token)] == [KIND]
        redacted = redact_text(token)
        assert redacted == "«REDACTED:" + KIND + "»"
        assert not has_secret(redacted)
        assert redacted_kinds(redacted) == [KIND]


def test_rubygems_rejects_short_embedded_and_extended_tokens():
    for token in TOKENS:
        for value in (token[:-1], "z" + token, token + "_suffix"):
            assert all(f.kind != KIND for f in find_secrets(value))
