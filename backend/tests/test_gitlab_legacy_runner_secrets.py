"""Synthetic tests for GitLab legacy runner registration token."""
from app.firewall.secrets import find_secrets, has_secret, label_for_kind, redact_text, redacted_kinds

TOKENS = ["GR1348941" + "A" * 20]
KIND = "gitlab_legacy_runner_registration_token"


def test_gitlab_legacy_runner_redacts_named_tokens():
    assert label_for_kind(KIND) == "GitLab legacy runner registration token"
    for token in TOKENS:
        assert [finding.kind for finding in find_secrets(token)] == [KIND]
        safe = redact_text(token)
        assert safe == "«REDACTED:" + KIND + "»"
        assert not has_secret(safe)
        assert redacted_kinds(safe) == [KIND]


def test_gitlab_legacy_runner_rejects_partial_and_embedded_tokens():
    for token in TOKENS:
        for text in (token[:-1], "z" + token, token + "_suffix"):
            assert all(finding.kind != KIND for finding in find_secrets(text))
