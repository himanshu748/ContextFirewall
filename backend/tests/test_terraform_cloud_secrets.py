"""Synthetic Terraform Cloud API token detector tests."""
from app.firewall.secrets import find_secrets, has_secret, label_for_kind, redact_text, redacted_kinds

TOKENS = ["A" * 14 + ".atlasv1." + "B" * 60]
KIND = "terraform_cloud_api_token"


def test_terraform_cloud_redacts_complete_credentials():
    assert label_for_kind(KIND) == "Terraform Cloud API token"
    for token in TOKENS:
        assert [f.kind for f in find_secrets(token)] == [KIND]
        safe = redact_text(token)
        assert safe == "«REDACTED:" + KIND + "»"
        assert not has_secret(safe)
        assert redacted_kinds(safe) == [KIND]


def test_terraform_cloud_rejects_partial_and_embedded_values():
    for text in [("A" * 14 + ".atlasv1." + "B" * 58), ("A" * 14 + ".atlasv1." + "B" * 80), "prefix_" + TOKENS[0]]:
        assert all(f.kind != KIND for f in find_secrets(text))
