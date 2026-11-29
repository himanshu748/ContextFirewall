"""Age native identity keys must be blocked without relying on entropy."""
from app.firewall.secrets import find_secrets, has_secret, redact_text, redacted_kinds


def test_age_identity_key_is_redacted():
    key = "AGE-SECRET-KEY-1" + "Q" * 58
    findings = find_secrets("identity: " + key)
    assert [f.kind for f in findings] == ["age_identity_private_key"]
    redacted = redact_text("identity: " + key)
    assert redacted == "identity: «REDACTED:age_identity_private_key»"
    assert not has_secret(redacted)
    assert redacted_kinds(redacted) == ["age_identity_private_key"]


def test_age_identity_requires_full_token_and_valid_alphabet():
    key = "AGE-SECRET-KEY-1" + "Q" * 58
    for value in (key[:-1], key + "Q", "prefix_" + key, key + "_suffix", key[:-1] + "I"):
        assert all(f.kind != "age_identity_private_key" for f in find_secrets(value))
