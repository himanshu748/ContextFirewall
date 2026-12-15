"""Synthetic OpenShift user token detector tests."""
from app.firewall.secrets import find_secrets, has_secret, label_for_kind, redact_text, redacted_kinds

TOKENS = ["sha256~" + "A" * 43]
KIND = "openshift_user_token"


def test_openshift_redacts_complete_credentials():
    assert label_for_kind(KIND) == "OpenShift user token"
    for token in TOKENS:
        assert [f.kind for f in find_secrets(token)] == [KIND]
        safe = redact_text(token)
        assert safe == "«REDACTED:" + KIND + "»"
        assert not has_secret(safe)
        assert redacted_kinds(safe) == [KIND]


def test_openshift_rejects_partial_and_embedded_values():
    for text in ["z" + token for token in TOKENS] + [token[:-1] for token in TOKENS] + [token + "_suffix" for token in TOKENS]:
        assert all(f.kind != KIND for f in find_secrets(text))
