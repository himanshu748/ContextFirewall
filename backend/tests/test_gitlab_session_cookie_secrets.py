"""Synthetic GitLab session-cookie leak regression cases."""
from app.firewall.secrets import find_secrets, has_secret, label_for_kind, redact_text, redacted_kinds

KIND = "gitlab_session_cookie"
TOKEN = "_gitlab_session=" + "A" * 20


def test_standalone_gitlab_session_cookie_is_redacted():
    assert label_for_kind(KIND) == "GitLab session cookie"
    assert [f.kind for f in find_secrets(TOKEN)] == [KIND]
    assert redact_text("session " + TOKEN) == "session «REDACTED:" + KIND + "»"
    safe = redact_text(TOKEN)
    assert safe == "«REDACTED:" + KIND + "»"
    assert not has_secret(safe)
    assert redacted_kinds(safe) == [KIND]


def test_unrelated_or_truncated_session_fields_are_not_classified():
    for value in ("_gitlab_session=" + "A" * 19, "prefix_" + TOKEN, "other_session=" + "A" * 20):
        assert all(f.kind != KIND for f in find_secrets(value))
