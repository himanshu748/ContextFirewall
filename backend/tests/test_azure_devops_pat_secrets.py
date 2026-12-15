"""Regression coverage for Azure DevOps personal access token; synthetic credentials only."""
from app.firewall.secrets import find_secrets, has_secret, label_for_kind, redact_text, redacted_kinds


TOKENS = ["A" * 75 + "AZDO" + "B" * 5]
KIND = "azure_devops_pat"


def test_azure_devops_pat_keys_are_classified_and_redacted():
    assert label_for_kind(KIND) == "Azure DevOps personal access token"
    for token in TOKENS:
        matches = find_secrets(token)
        assert [item.kind for item in matches] == [KIND]
        safe = redact_text(token)
        assert safe == "«REDACTED:" + KIND + "»"
        assert not has_secret(safe)
        assert redacted_kinds(safe) == [KIND]


def test_azure_devops_pat_does_not_mask_partial_or_embedded_keys():
    for token in TOKENS:
        for value in (token[:-1], "prefix_" + token, token + "_suffix"):
            assert all(item.kind != KIND for item in find_secrets(value))
