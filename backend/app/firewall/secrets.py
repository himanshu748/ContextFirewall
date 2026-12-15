"""Secret / sensitivity detection for ContextFirewall.

Pure-Python, no cognee, no network, so it is fast, deterministic, and trivially
unit-testable. The firewall's *secret check* uses this: any candidate memory whose
text contains a credential is BLOCKED before it can reach the trusted context pack,
and the reason it surfaces is always redacted so the secret is never re-leaked into
logs, the UI, or the pack itself.

Detection is two-layer:
  1. High-precision named patterns (HF tokens, OpenAI keys, AWS keys, JWTs,
     private-key blocks, DB connection URIs with inline passwords, `secret=...`
     assignments, ...).
  2. A conservative high-entropy fallback for long mixed-class tokens that don't
     match a named pattern, tuned to avoid flagging git SHAs / UUIDs.
"""
from __future__ import annotations

import base64
import binascii
import math
import os
import re
from dataclasses import dataclass
from typing import List

__all__ = ["SecretFinding", "find_secrets", "redact_text", "has_secret", "redacted_kinds", "label_for_kind"]


@dataclass(frozen=True)
class SecretFinding:
    kind: str          # machine label, e.g. "huggingface_token"
    label: str         # human label, e.g. "Hugging Face token"
    redacted: str      # safe-to-display redacted form of the matched secret
    start: int
    end: int


def _is_discord_bot_token(candidate: str) -> bool:
    """Check that the first segment is a canonical encoded Discord snowflake."""
    encoded_id = candidate.split(".", 1)[0]
    try:
        raw = base64.urlsafe_b64decode(encoded_id + "=" * (-len(encoded_id) % 4))
        decoded_id = raw.decode("ascii")
    except (binascii.Error, ValueError, UnicodeError):
        return False
    return (
        17 <= len(decoded_id) <= 20
        and decoded_id.isascii()
        and decoded_id.isdecimal()
        and base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=") == encoded_id
    )


# (kind, human label, regex). The optional last capture group, when present,
# isolates the secret value to redact (vs. the whole match).
_PATTERNS: list[tuple[str, str, re.Pattern[str]]] = [
    # Sentry's sntryu_-prefixed user authentication tokens; use bounded complete-token matches to avoid partial redaction.
    ("sentry_user_token", "Sentry user auth token", re.compile(
        r"(?<![A-Za-z0-9_-])sntryu_[0-9a-f]{64}(?![A-Za-z0-9_-])"
    )),
    # WakaTime's waka_-prefixed UUID credential; use bounded complete-token matches to avoid partial redaction.
    ("wakatime_api_key", "WakaTime API key", re.compile(
        r"(?<![A-Za-z0-9_-])waka_[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}(?![A-Za-z0-9_-])"
    )),
    # Honeycomb complete ingest keys (not the public hcaik_ identifiers); use bounded complete-token matches to avoid partial redaction.
    ("honeycomb_ingest_key", "Honeycomb ingest API key", re.compile(
        r"(?<![A-Za-z0-9_-])hc[a-z]i[kc]_[a-z0-9]{58}(?![A-Za-z0-9_-])"
    )),
    # New Relic user (NRAK-) and Insights insert (NRII-) credentials; use bounded complete-token matches to avoid partial redaction.
    ("newrelic_api_key", "New Relic API key", re.compile(
        r"(?<![A-Za-z0-9_-])(?:NRAK-[A-Za-z0-9]{27}|NRII-[A-Za-z0-9]{27,32})(?![A-Za-z0-9_-])"
    )),
    # Age identities are private Bech32 keys, not PEM. Match only complete identities.
    ("age_identity_private_key", "age identity private key", re.compile(
        r"(?<![A-Za-z0-9_.-])AGE-SECRET-KEY-1[QPZRY9X8GF2TVDW0S3JN54KHCE6MUA7L]{58}(?![A-Za-z0-9_.-])"
    )),
    # Postman PMAK credentials with two hexadecimal segments; use bounded complete-token matches to avoid partial redaction.
    ("postman_api_key", "Postman API key", re.compile(
        r"(?<![A-Za-z0-9_-])PMAK-[0-9a-fA-F]{24}-[0-9a-fA-F]{34}(?![A-Za-z0-9_-])"
    )),
    # Netlify's 2023 token formats use five nf*- families in a 40-character
    # envelope (four-character prefix and 36 opaque characters). Reject adjacent
    # identifier characters rather than masking a partial credential.
    ("netlify_access_token", "Netlify authentication token", re.compile(
        r"(?<![A-Za-z0-9_-])nf[pcoub]_[A-Za-z0-9_-]{36}(?![A-Za-z0-9_-])"
    )),
    ("huggingface_token", "Hugging Face token", re.compile(r"\bhf_[A-Za-z0-9]{16,}\b")),
    # Google OAuth 2.0 client secrets have a recognizable GOCSPX- prefix
    # and 28 opaque URL-safe characters. Match complete tokens only.
    ("google_oauth_client_secret", "Google OAuth client secret", re.compile(
        r"(?<![A-Za-z0-9_-])GOCSPX-[A-Za-z0-9_-]{28}(?![A-Za-z0-9_-])"
    )),

    # OpenRouter uses a distinct sk-or-v1- prefix and 64 hex digits. Classify
    # it before the broad OpenAI rule, which must not claim OpenRouter keys.
    ("openrouter_api_key", "OpenRouter API key", re.compile(
        r"(?<![A-Za-z0-9_-])sk-or-v1-[0-9a-fA-F]{64}(?![A-Za-z0-9_-])"
    )),
    ("openai_key", "OpenAI API key", re.compile(r"\bsk-(?!or-v1-)(?:proj-)?[A-Za-z0-9_\-]{20,}\b")),
    ("anthropic_key", "Anthropic API key", re.compile(r"\bsk-ant-[A-Za-z0-9_\-]{20,}\b")),
    # Pinecone project API keys have the pcsk_ prefix. The body length is a
    # conservative redaction heuristic, not a complete key-format validator.
    ("pinecone_api_key", "Pinecone API key", re.compile(
        r"(?<![A-Za-z0-9_-])pcsk_[A-Za-z0-9_-]{16,256}(?![A-Za-z0-9_-])"
    )),
    # LangSmith personal and service keys have distinct documented prefixes.
    # Match the full opaque body with boundaries; this is not a key validator.
    ("langsmith_key", "LangSmith API key", re.compile(
        r"(?<![A-Za-z0-9_-])lsv2_(?:pt|sk)_[A-Za-z0-9_-]{24,256}(?![A-Za-z0-9_-])"
    )),
    # Groq API keys have their own prefix; a bare key should not depend on
    # being labelled GROQ_API_KEY or passing the entropy fallback.
    ("groq_api_key", "Groq API key", re.compile(
        r"(?<![A-Za-z0-9_])gsk_[A-Za-z0-9]{30,}(?![A-Za-z0-9_])"
    )),
    # Firecrawl documents the fc- key prefix but not a fixed payload length.
    # The conservative bound is a detection heuristic, not key validation.
    ("firecrawl_api_key", "Firecrawl API key", re.compile(
        r"(?<![A-Za-z0-9_-])fc-[A-Za-z0-9_-]{24,256}(?![A-Za-z0-9_-])"
    )),
    # Tavily documents the tvly- prefix; the payload bound is a conservative
    # detection heuristic, not a validator of a fixed provider key length.
    ("tavily_api_key", "Tavily API key", re.compile(
        r"(?<![A-Za-z0-9_-])tvly-[A-Za-z0-9_-]{32,128}(?![A-Za-z0-9_-])"
    )),
    # xAI documents its xai- prefix but not a fixed key length; require
    # identifier boundaries and a bounded opaque payload.
    ("xai_api_key", "xAI API key", re.compile(
        r"(?<![A-Za-z0-9_-])xai-[A-Za-z0-9_-]{24,128}(?![A-Za-z0-9_-])"
    )),
    # Resend documents the re_ key prefix. Use a conservative payload length
    # because it does not document a fixed full-key length.
    ("resend_api_key", "Resend API key", re.compile(
        r"(?<![A-Za-z0-9_-])re_[A-Za-z0-9_-]{24,128}(?![A-Za-z0-9_-])"
    )),
    # Databricks documents dapi-prefixed PATs with a 32-digit hexadecimal body.
    ("databricks_pat", "Databricks personal access token", re.compile(
        r"(?<![A-Za-z0-9_-])dapi[0-9a-fA-F]{32}(?![A-Za-z0-9_-])"
    )),
    # Require complete token boundaries to avoid leaking partial dynatrace api token values.
    ("dynatrace_api_token", "Dynatrace API token", re.compile(
        r"(?<![A-Za-z0-9_.-])dt0[A-Za-z]\d{2}\.[A-Z0-9]{24}\.[A-Z0-9]{64}(?![A-Za-z0-9_.-])"
    )),
    # Doppler documents exact formats for CLI, personal, service, service
    # account, identity, SCIM and audit tokens. For service tokens, the
    # optional 2–35-character environment segment precedes the secret.
    ("doppler_auth_token", "Doppler authentication token", re.compile(
        r"(?<![A-Za-z0-9_.-])dp\.(?:(?:ct|pt|sa|said|scim|audit)\.|st\.(?:[a-z0-9_-]{2,35}\.)?)[A-Za-z0-9]{40,44}(?![A-Za-z0-9_.-])"
    )),
    # Match entire brevo api key values; avoid adjacent identifier characters.
    ("brevo_api_key", "Brevo API key", re.compile(
        r"(?<![A-Za-z0-9_-])xkeysib-[0-9a-fA-F]{64}-[A-Za-z0-9]{16}(?![A-Za-z0-9_-])"
    )),
    # Mailchimp Marketing API keys carry a data-center suffix (-usN) and
    # grant account access. A bare 32-character hex string is not sufficient.
    ("mailchimp_api_key", "Mailchimp Marketing API key", re.compile(
        r"(?<![A-Za-z0-9_-])[0-9a-fA-F]{32}-us[0-9]{1,3}(?![A-Za-z0-9_-])"
    )),
    ("aws_access_key", "AWS access key id", re.compile(r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b")),
    # SigV4 presigned URL query signatures confer temporary access to S3
    # objects. They are hex-only and evade the mixed-class entropy fallback.
    # Keep the query parameter name visible, masking the exact signature value.
    ("aws_presigned_signature", "AWS SigV4 presigned URL signature", re.compile(
        r"(?i)(?<=X-Amz-Signature=)[0-9a-f]{64}(?![A-Za-z0-9_%])"
    )),

    # Match complete azure devops personal access token values without consuming adjacent identifiers.
    ("azure_devops_pat", "Azure DevOps personal access token", re.compile(
        r"(?<![A-Za-z0-9_-])[A-Za-z0-9]{75}AZDO[A-Za-z0-9]{5}(?![A-Za-z0-9_-])"
    )),
    # Canonical database-client environment variables omit ordinary PASSWORD
    # suffix delimiters. Mask low-entropy and quoted values through line end.
    ("service_password_env", "service password environment variable", re.compile(
        r"(?im)(?<![A-Za-z0-9_])(?:PGPASSWORD|MYSQL_PWD|REDISCLI_AUTH)[ \t]*=[ \t]*"
        r"(?!\$\{)(?:\"((?:\\[^\r\n]|\\(?=\r?$)|[^\"\\\r\n])+)(?:\"|(?=\r?$))"
        r"|'((?:\\[^\r\n]|\\(?=\r?$)|[^'\\\r\n])+)(?:'|(?=\r?$))"
        r"|([^\s\"',;]+))"
    )),

    # Match complete inngest signing key values without consuming adjacent identifiers.
    ("inngest_signing_key", "Inngest signing key", re.compile(
        r"(?<![A-Za-z0-9_-])signkey-(?:prod|test|dev)-[a-fA-F0-9]{64}(?![A-Za-z0-9_-])"
    )),
    ("google_api_key", "Google API key", re.compile(r"\bAIza[0-9A-Za-z_\-]{35}\b")),
    # Cloud Storage V4 signed URLs grant bearer-like access through an
    # X-Goog-Signature query parameter. HMAC signatures are 64 hex chars;
    # RSA signatures are longer. Hex-only values evade the entropy fallback.
    ("gcs_signed_url_signature", "Google Cloud Storage signed URL signature", re.compile(
        r"(?i)(?<=X-Goog-Signature=)[0-9a-f]{64,1024}(?![A-Za-z0-9_%])"
    )),
    # Require complete token boundaries to avoid leaking partial bitbucket api token values.
    ("bitbucket_api_token", "Bitbucket API token", re.compile(
        r"(?<![A-Za-z0-9_-])ATATT3xFfGF0[A-Za-z0-9_-]{171}=[0-9A-F]{8}(?![A-Za-z0-9_=-])"
    )),
    # Includes classic/OAuth/App credentials and fine-grained personal access tokens.
    ("github_token", "GitHub token", re.compile(
        r"(?<![A-Za-z0-9_])(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,})(?![A-Za-z0-9_])"
    )),
    # Match complete jfrog artifactory credential values without consuming adjacent identifiers.
    ("jfrog_artifactory_credential", "JFrog Artifactory credential", re.compile(
        r"(?<![A-Za-z0-9_.-])(?:AKCp[A-Za-z0-9]{69}|cmVmd[A-Za-z0-9]{59})(?![A-Za-z0-9_.-])"
    )),
    ("gitlab_token", "GitLab access token", re.compile(r"\bglpat-[A-Za-z0-9_-]{20,}\b")),
    # Legacy GitLab CI job tokens use glcbt- without dots. JWT-format job
    # tokens are handled by the JWT rule below; do not mask just their prefix.
    ("gitlab_ci_job_token", "GitLab CI/CD job token", re.compile(
        r"(?<![A-Za-z0-9_-])glcbt-[A-Za-z0-9_-]{20,128}(?![A-Za-z0-9_.-])"
    )),
    # A standalone GitLab session cookie is a bearer credential outside Cookie headers.
    ("gitlab_session_cookie", "GitLab session cookie", re.compile(
        r"(?<![A-Za-z0-9_-])_gitlab_session=[A-Za-z0-9_%+./~=-]{20,4096}(?![A-Za-z0-9_%+./~=-])"
    )),
    # Detect complete gitlab legacy runner registration token values without partial matches.
    ("gitlab_legacy_runner_registration_token", "GitLab legacy runner registration token", re.compile(
        r"(?<![A-Za-z0-9_-])GR1348941[A-Za-z0-9_-]{20}(?![A-Za-z0-9_-])"
    )),
    # GitLab runner authentication tokens use glrt- (or glrtr- via legacy registration).
    # Devise.friendly_token produces URL-safe Base64: both "_" and "-" are valid.
    ("gitlab_runner_token", "GitLab runner authentication token", re.compile(
        r"(?<![A-Za-z0-9_-])glrtr?-[A-Za-z0-9_-]{20,128}(?![A-Za-z0-9_-])"
    )),
    # GitLab deploy tokens have a distinct prefix from access/runner/job tokens.
    # This conservative length bound is a detector, not a complete validator.
    ("gitlab_deploy_token", "GitLab deploy token", re.compile(
        r"(?<![A-Za-z0-9_-])gldt-[A-Za-z0-9_-]{16,128}(?![A-Za-z0-9_-])"
    )),
    # GitLab pipeline trigger tokens have a separate documented glptt- prefix.
    # Bound opaque content and enforce identifier boundaries to avoid partial matches.
    ("gitlab_trigger_token", "GitLab pipeline trigger token", re.compile(
        r"(?<![A-Za-z0-9_-])glptt-[A-Za-z0-9_-]{20,128}(?![A-Za-z0-9_-])"
    )),
    # Supabase's server-only API keys start with sb_secret_; sb_publishable_
    # is intentionally excluded. The body length is a conservative heuristic.
    ("supabase_secret_key", "Supabase secret API key", re.compile(
        r"(?<![A-Za-z0-9_-])sb_secret_[A-Za-z0-9_-]{24,128}(?![A-Za-z0-9_-])"
    )),

    # Match complete openshift user token values; do not mask adjacent identifiers.
    ("openshift_user_token", "OpenShift user token", re.compile(
        r"(?<![A-Za-z0-9_-])sha256~[A-Za-z0-9_-]{43}(?![A-Za-z0-9_-])"
    )),
    # Telegram bot IDs can require up to 52 bits (16 decimal digits).
    # Keep the /bot API path prefix outside the redacted credential.
    ("telegram_bot_token", "Telegram bot token", re.compile(
        r"(?:(?<![A-Za-z0-9_])|(?<=/bot))[0-9]{8,16}:[A-Za-z0-9_-]{35}(?![A-Za-z0-9_-])"
    )),
    # Shopify Admin API online and offline access tokens use the shpat_ prefix.
    # Exclude adjacent identifier characters to avoid redacting partial values.
    # Match entire shopify legacy app token values; avoid adjacent identifier characters.
    ("shopify_legacy_token", "Shopify legacy app token", re.compile(
        r"(?<![A-Za-z0-9_])(?:shpca|shpss)_[0-9a-fA-F]{32}(?![A-Za-z0-9_])"
    )),
    ("shopify_access_token", "Shopify Admin API access token", re.compile(
        r"(?<![A-Za-z0-9_])shpat_[A-Za-z0-9]{32}(?![A-Za-z0-9_])"
    )),
    # Require complete token boundaries to avoid leaking partial shippo api token values.
    ("shippo_api_token", "Shippo API token", re.compile(
        r"(?<![A-Za-z0-9_])shippo_(?:live|test)_[a-fA-F0-9]{40}(?![A-Za-z0-9_])"
    )),
    # The legacy three-segment bot format starts with a base64url snowflake.
    # Validate the decoded ID to avoid redacting unrelated dotted identifiers.
    ("discord_bot_token", "Discord bot token", re.compile(
        r"(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{23,28}\.[A-Za-z0-9_-]{6,7}\.[A-Za-z0-9_-]{27,38}(?![A-Za-z0-9_-])"
    )),
    # Incoming webhook URLs authenticate by webhook id and secret URL token;
    # leaking the URL permits posting messages without a separate bot key.
    ("discord_webhook_url", "Discord incoming webhook URL", re.compile(
        r"(?i)(?<![A-Za-z0-9._-])https://(?:discord\.com|discordapp\.com)/api(?:/v\d+)?/webhooks/"
        r"\d{17,20}/[A-Za-z0-9_-]{50,128}(?![A-Za-z0-9_-])"
    )),
    # Sentry org auth tokens contain a standard-Base64 payload (which may end
    # in = or ==) and an unpadded standard-Base64 secret, delimited by _.
    # Both segments can contain + and /; the boundary must consume them too.
    ("sentry_org_auth_token", "Sentry organization auth token", re.compile(
        r"(?<![A-Za-z0-9_])sntrys_[A-Za-z0-9+/]{10,}={0,2}_[A-Za-z0-9+/]{10,}(?![A-Za-z0-9+/=_-])"
    )),

    # CircleCI's documented token format is CCIPAT/CCIPRJ, a base58 UUID,
    # then a 40-hex-character secret. Use a narrow UUID-length range as a
    # detector heuristic while rejecting partial token matches.
    ("circleci_api_token", "CircleCI API token", re.compile(
        r"(?<![A-Za-z0-9_])CCI(?:PAT|PRJ)_[1-9A-HJ-NP-Za-km-z]{20,24}_[0-9a-fA-F]{40}(?![A-Za-z0-9_-])"
    )),

    # DigitalOcean personal, OAuth and refresh tokens share a 64-char hex body.
    ("digitalocean_token", "DigitalOcean API token", re.compile(
        r"(?<![A-Za-z0-9_])(?:dop|doo|dor)_v1_[0-9a-f]{64}(?![A-Za-z0-9_])"
    )),
    # Replicate documents a fixed 40-character token: r8_ plus 37 opaque characters.
    ("replicate_api_token", "Replicate API token", re.compile(
        r"(?<![A-Za-z0-9_-])r8_[A-Za-z0-9_-]{37}(?![A-Za-z0-9_-])"
    )),
    # Cloudflare's newer API key, user-token, and account-token formats use
    # 40 alphanumeric characters followed by an eight-character hex checksum.
    ("cloudflare_api_credential", "Cloudflare API credential", re.compile(
        r"(?<![A-Za-z0-9_-])(?:cfk|cfut|cfat)_[A-Za-z0-9]{40}[0-9a-fA-F]{8}(?![A-Za-z0-9_-])"
    )),
    # Match entire 1password account secret key values; avoid adjacent identifier characters.
    ("onepassword_account_secret_key", "1Password account Secret Key", re.compile(
        r"(?<![A-Za-z0-9_.-])A3-[A-Z0-9]{6}-(?:[A-Z0-9]{11}|[A-Z0-9]{6}-[A-Z0-9]{5})-[A-Z0-9]{5}-[A-Z0-9]{5}-[A-Z0-9]{5}(?![A-Za-z0-9_.-])"
    )),
    # 1Password service-account tokens are long, base64-encoded credentials;
    # the ops_eyJ prefix and 250-char minimum avoid broad false positives.
    ("onepassword_service_account_token", "1Password service account token", re.compile(
        r"(?<![A-Za-z0-9_])ops_eyJ[A-Za-z0-9+/]{250,}={0,3}(?![A-Za-z0-9_+/=])"
    )),
    # Grafana service-account credentials carry 32 alphanumerics and 8 hex checksum digits.
    ("grafana_service_account_token", "Grafana service account token", re.compile(
        r"(?<![A-Za-z0-9_-])glsa_[A-Za-z0-9]{32}_[0-9a-fA-F]{8}(?![A-Za-z0-9_-])"
    )),
    # Vault 1.10+ service, batch and recovery tokens use typed prefixes and
    # at least 24 random characters; legacy one-letter prefixes are ambiguous.
    ("hashicorp_vault_token", "HashiCorp Vault token", re.compile(
        r"(?<![A-Za-z0-9._-])hv[sbr]\.[A-Za-z0-9_-]{24,128}(?![A-Za-z0-9_-])"
    )),
    # Match complete terraform cloud api token values; do not mask adjacent identifiers.
    ("terraform_cloud_api_token", "Terraform Cloud API token", re.compile(
        r"(?<![A-Za-z0-9_-])[A-Za-z0-9]{14}\.atlasv1\.[A-Za-z0-9_-]{60,70}(?![A-Za-z0-9_-])"
    )),
    # Tailscale documents these five typed key prefixes. Match the modern
    # two-component key format to avoid mistaking prose for a credential.
    ("tailscale_token", "Tailscale API, auth, or integration key", re.compile(
        r"(?<![A-Za-z0-9_-])tskey-(?:api|auth|client|scim|webhook)-"
        r"[A-Za-z0-9]{8,32}-[A-Za-z0-9]{12,128}(?![A-Za-z0-9_-])"
    )),

    # Match complete pulumi cloud access token values; do not mask adjacent identifiers.
    ("pulumi_access_token", "Pulumi Cloud access token", re.compile(
        r"(?<![A-Za-z0-9_-])pul-[0-9a-f]{40}(?![A-Za-z0-9_-])"
    )),
    # PostHog's private/personal, secret, OAuth access, and refresh token
    # prefixes are sensitive. The phc_ project ingestion key is public.
    ("posthog_secret_token", "PostHog private API token", re.compile(
        r"(?<![A-Za-z0-9_-])(?:phx|phs|pha|phr)_[A-Za-z0-9_-]{20,128}(?![A-Za-z0-9_-])"
    )),

    # Azure Storage account keys are 512-bit values (86 base64 chars plus ==).
    # Require the connection-string field name to avoid flagging unrelated data.
    # Azure Storage SAS URLs convey delegated resource access via the sig query
    # parameter. Only match Azure Storage hosts; the capture is the signature
    # itself, so redaction can preserve the nonsecret URL/query context.
    ("azure_sas_signature", "Azure Storage SAS query signature", re.compile(
        r"(?i)(?<![A-Za-z0-9_.-])https://[A-Za-z0-9-]+\."
        r"(?:blob|dfs|file|queue|table)\.core\.windows\.net/"
        r"[^\s?#]*\?(?:[^\s#&]*&)*sig="
        r"(?P<secret>[A-Za-z0-9+/%=]{40,128})(?![A-Za-z0-9+/%=])"
    )),
    ("azure_storage_account_key", "Azure Storage account key", re.compile(
        r"(?i)(?<![A-Za-z0-9_])AccountKey\s*=\s*([A-Za-z0-9+/]{86}==)(?![A-Za-z0-9+/=])"
    )),
    # Match complete mapbox secret access token values; do not mask adjacent identifiers.
    ("mapbox_secret_token", "Mapbox secret access token", re.compile(
        r"(?<![A-Za-z0-9_.-])sk\.eyJ[A-Za-z0-9_-]{16,1024}\.[A-Za-z0-9_-]{20,256}(?![A-Za-z0-9_-])"
    )),
    # NVIDIA NGC API keys have a distinct nvapi- prefix. Bound the opaque
    # payload to prevent matching prose identifiers or oversized partial keys.
    ("nvidia_ngc_api_key", "NVIDIA NGC API key", re.compile(
        r"(?<![A-Za-z0-9_-])nvapi-[A-Za-z0-9_-]{24,256}(?![A-Za-z0-9_-])"
    )),
    # Match entire sonarqube api token values; avoid adjacent identifier characters.
    ("sonarqube_api_token", "SonarQube API token", re.compile(
        r"(?<![A-Za-z0-9_])sq[uap]_[0-9a-f]{40}(?![A-Za-z0-9_])"
    )),
    # SendGrid API keys contain two base64url segments of fixed lengths.
    ("sendgrid_api_key", "SendGrid API key", re.compile(r"(?<![A-Za-z0-9_-])SG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}(?![A-Za-z0-9_-])")),
    ("npm_token", "npm access token", re.compile(r"(?<![A-Za-z0-9_])npm_[A-Za-z0-9]{36}(?![A-Za-z0-9])")),
    # Cookie and Set-Cookie can carry session credentials too short for entropy
    # detection. Require a real name=value header, not ordinary cookie prose.
    ("http_cookie_header", "HTTP cookie header", re.compile(
        r"(?im)^[ \t]*(?:Cookie|Set-Cookie)[ \t]*:[ \t]*[^=;\r\n \t]+=[^\r\n]+"
    )),
    # npmrc is parsed as INI: values may be quoted, include whitespace and
    # punctuation, or escape inline # / ; comment delimiters. Consume the
    # complete value rather than masking just a credential-shaped prefix.
    # A missing closing quote is treated conservatively through end of line.
    ("npmrc_auth", "npm registry authentication credential", re.compile(
        r"(?im)(?<![A-Za-z0-9_])_(?:authToken|password)[ \t]*=[ \t]*"
        r"(?P<npmrc_value>(?:"
        r'"(?:\\[^\r\n]|\\(?=\r?$)|[^"\\\r\n])*(?:"|(?=\r?$))'
        r"|'(?:\\[^\r\n]|\\(?=\r?$)|[^'\\\r\n])*(?:'|(?=\r?$))"
        r"|(?:\\[^\r\n]|[^\\;#\r\n])+?"
        r"))(?=[ \t]*(?:[;#]|\r?$))"
    )),
    # An Authorization header is itself a credential-bearing context, even
    # if its opaque value is too short or predictable for entropy detection.
    ("http_authorization_header", "HTTP authorization header", re.compile(
        r"(?im)^[ \t]*(?:Proxy-)?Authorization[ \t]*:[ \t]*(?:Bearer|Basic|Token)[ \t]+(?P<authorization_value>\S[^\r\n]*)"
    )),
    # Require complete token boundaries to avoid leaking partial rubygems api key values.
    ("rubygems_api_key", "RubyGems API key", re.compile(
        r"(?<![A-Za-z0-9_])rubygems_[a-fA-F0-9]{48}(?![A-Za-z0-9_])"
    )),
    # Figma PATs are commonly emitted with a figd_ prefix. Figma does not
    # publish a fixed token shape, so treat the 40–200 character payload as a
    # conservative redaction heuristic, not a token validity check.
    ("figma_personal_access_token", "Figma personal access token", re.compile(
        r"(?<![A-Za-z0-9_-])figd_[A-Za-z0-9_-]{40,200}(?![A-Za-z0-9_-])"
    )),
    # Notion's current API tokens use ntn_ (legacy secret_ tokens still work).
    ("notion_token", "Notion integration token", re.compile(
        r"(?<![A-Za-z0-9_-])ntn_[A-Za-z0-9_-]{20,}(?![A-Za-z0-9_-])"
    )),
    # Legacy Notion integration tokens use secret_ plus 43 alphanumeric
    # characters. Keep a fixed length to avoid masking generic identifiers.
    ("notion_token", "Notion integration token", re.compile(
        r"(?<![A-Za-z0-9_-])secret_[A-Za-z0-9]{43}(?![A-Za-z0-9_-])"
    )),
    # Docker Hub's personal and organization credentials have distinct prefixes.
    ("docker_hub_token", "Docker Hub access token", re.compile(
        r"(?<![A-Za-z0-9_-])dckr_(?:pat|oat)_[A-Za-z0-9_-]{20,128}(?![A-Za-z0-9_-])"
    )),
    # Linear prefixes distinguish personal API keys and OAuth access tokens.
    # Treat the opaque payload conservatively; this is not a token validator.
    ("linear_token", "Linear API or OAuth token", re.compile(
        r"(?<![A-Za-z0-9_-])lin_(?:api|oauth)_[A-Za-z0-9_-]{20,}(?![A-Za-z0-9_-])"
    )),
    # PyPI's secret-reporting API documents at least 85 base64url characters after pypi-.
    ("pypi_token", "PyPI API token", re.compile(r"(?<![A-Za-z0-9_-])pypi-[A-Za-z0-9_-]{85,}(?![A-Za-z0-9_-])")),
    # Match complete heroku api key v2 values without consuming adjacent identifiers.
    ("heroku_api_key_v2", "Heroku API key v2", re.compile(
        r"(?<![A-Za-z0-9_-])HRKU-AA[A-Za-z0-9_-]{58}(?![A-Za-z0-9_-])"
    )),
    # Vercel's 2026 token formats have distinct typed prefixes. The bounded
    # opaque-body heuristic is not a validator for every possible key length.
    ("vercel_credential", "Vercel API credential", re.compile(
        r"(?<![A-Za-z0-9_-])vc[piark]_[A-Za-z0-9]{40,80}(?![A-Za-z0-9_-])"
    )),
    # Public pk_live_ keys are intentionally excluded; only live secret or
    # restricted keys should block a memory.
    # Match complete easypost api key values without consuming adjacent identifiers.
    ("easypost_api_key", "EasyPost API key", re.compile(
        r"(?<![A-Za-z0-9_.-])EZ(?:AK|TK)[A-Za-z0-9]{54}(?![A-Za-z0-9_.-])"
    )),
    ("stripe_live_key", "Stripe live secret or restricted key", re.compile(r"\b(?:sk|rk)_live_[A-Za-z0-9]{16,}\b")),
    # Webhook signing secrets authenticate inbound Stripe events and are
    # sensitive even in test mode; unlike pk_ keys they are not publishable.
    ("stripe_webhook_secret", "Stripe webhook signing secret", re.compile(
        r"(?<![A-Za-z0-9_-])whsec_[A-Za-z0-9]{24,128}(?![A-Za-z0-9_-])"
    )),
    ("slack_token", "Slack token", re.compile(r"\bxox[baprs]-[A-Za-z0-9-]{10,}\b")),
    # Slack app-level tokens, including their rotating xoxe.xapp- form.
    ("slack_app_level_token", "Slack app-level token", re.compile(
        r"(?<![A-Za-z0-9_-])(?:xoxe\.)?xapp-[A-Za-z0-9-]{20,256}(?![A-Za-z0-9_-])"
    )),
    # Incoming webhook URLs are bearer credentials: their final path segment
    # permits posting to a channel without a separate API token.
    ("slack_webhook_url", "Slack incoming webhook URL", re.compile(
        r"(?i)(?<![A-Za-z0-9._-])https://hooks\.(?:slack|slack-gov)\.com/services/"
        r"[TE][A-Z0-9]{8,}/B[A-Z0-9]{8,}/[A-Za-z0-9]{20,}(?![A-Za-z0-9])"
    )),
    ("jwt", "JSON Web Token", re.compile(r"\beyJ[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]{8,}\b")),
    (
        "private_key_block",
        "private key block",
        # Match the entire PEM block, not merely its BEGIN line. An incomplete
        # capture is masked through EOF rather than exposing private-key bytes.
        re.compile(
            r"-----BEGIN (?P<key_type>(?:RSA |EC |OPENSSH |DSA |PGP |ENCRYPTED )?PRIVATE KEY)-----"
            r"[\s\S]*?(?:-----END (?P=key_type)-----|\Z)"
        ),
    ),
    # HTTP(S) URL userinfo ends at the LAST @ before /, ? or #. The username
    # may be empty, and passwords may contain additional ':' or '@' separators.
    # Mask scheme and userinfo together, retaining the host, port and path.
    ("http_url_password", "HTTP URL containing embedded credentials", re.compile(
        r"(?i)(?<![A-Za-z0-9._-])https?://[^\s/:?#]*:[^\s/?#]+@"
    )),
    # Even a one-character password in a database URI is a credential.
    (
        "service_uri_password",
        "Redis or AMQP service URI with inline password",
        # Redis commonly omits the username, whereas AMQP requires one.
        # A TLS rediss:// URI is not covered by the existing redis:// rule.
        re.compile(
            r"\b(?:rediss://[^\s:@/]*|redis://|amqps?://[^\s:@/]+):([^\s:@/]+)@",
            re.IGNORECASE,
        ),
    ),
    (
        "connection_uri_password",
        "database connection URI with inline password",
        re.compile(
            # SQLAlchemy appends +driver to PostgreSQL, MySQL and SQL Server
            # schemes. Such URLs still carry inline passwords and must be redacted.
            r"\b(?:postgres(?:ql)?(?:\+[a-z][a-z0-9_]{0,31})?|mysql(?:\+[a-z][a-z0-9_]{0,31})?|mssql(?:\+[a-z][a-z0-9_]{0,31})?|mongodb(?:\+srv)?|redis|neo4j(?:\+s|\+ssc)?|bolt(?:\+s)?)"
            r"://[^\s:@/]+:([^\s:@/]{1,})@",
            re.IGNORECASE,
        ),
    ),
    (
        "secret_assignment",
        "inline secret assignment",
        re.compile(
            # Allow provider prefixes such as TWILIO_AUTH_TOKEN and DB_PASSWORD;
            # the sensitive suffix must still be a whole identifier component.
            r"(?i)(?<![A-Za-z0-9_])(?:[A-Za-z][A-Za-z0-9]*[_-])*"
            r"(?:password|passwd|pwd|secret[_-]?access[_-]?key|secret[_-]?key|signing[_-]?key|encryption[_-]?key|secret|api[_-]?(?:key|token)|access[_-]?token|auth[_-]?token|refresh[_-]?token|session[_-]?token|(?:github|gitlab|slack|hf|npm)[_-]token|client[_-]?secret)\b"
            # Quoted secrets may contain spaces or escaped quotes. Mask the
            # entire value, including truncated end-of-line captures; otherwise
            # only the first word is removed and later words remain exposed.
            # A dangling escape is also secret data, but line endings must survive.
            # Keep separators and values on the same line; \s also matches CR/LF.
            # Otherwise a blank assignment can redact ordinary text below it.
            r"[ \t]*[:=][ \t]*(?:\"((?:\\[^\r\n]|\\(?=\r?$)|[^\"\\\r\n])+)(?:\"|(?=\r?$))"
            r"|'((?:\\[^\r\n]|\\(?=\r?$)|[^'\\\r\n])+)(?:'|(?=\r?$))"
            r"|([^\s\"',;]{1,}))",
            re.MULTILINE,
        ),
    ),
]

# Typed redaction markers are inert when encountered on a later scan.
_MARKER_RE = re.compile(r"«REDACTED:([A-Za-z0-9_]+)»")

# npm expands whole environment references, with or without surrounding quotes.
# These are configuration indirections, not embedded credentials.
_NPMRC_ENV_REF_RE = re.compile(r"\$\{[^{}\r\n]+\}\Z")

# Long mixed-class token for the entropy fallback.
_TOKEN_RE = re.compile(r"[A-Za-z0-9+/_\-]{32,}")
# PostHog phc_ project ingestion keys are public. Only exempt the complete
# token shape from entropy fallback; named secret patterns still take priority.
_PUBLIC_POSTHOG_TOKEN_RE = re.compile(r"phc_[A-Za-z0-9_-]+")
# Publishable Supabase keys are intended for client-side use, not secrets.
# Restrict the exemption to the documented 22-random + '_' + 8-checksum
# shape. Other high-entropy text (including malformed or extended keys)
# still goes through the normal fallback detector.
_PUBLIC_SUPABASE_KEY_RE = re.compile(r"sb_publishable_[A-Za-z0-9_-]{22}_[A-Za-z0-9_-]{8}")


def _redact(secret: str) -> str:
    """Build a display-only preview; never expose fragments of short secrets.

    Invalid preview settings fail closed to a fully masked value. The mode only
    controls audit-reason previews, not the typed markers used by ``redact_text``.
    """
    secret = secret.strip()
    mode = os.getenv("CF_REDACTION_PREVIEW", "prefix+suffix").strip().lower()
    if len(secret) < 20 or mode not in ("prefix", "prefix+suffix"):
        return "***"
    if mode == "prefix":
        return f"{secret[:4]}… ({len(secret)} chars)"
    return f"{secret[:4]}…{secret[-3:]} ({len(secret)} chars)"


def _shannon_entropy(s: str) -> float:
    if not s:
        return 0.0
    counts: dict[str, int] = {}
    for ch in s:
        counts[ch] = counts.get(ch, 0) + 1
    n = len(s)
    return -sum((c / n) * math.log2(c / n) for c in counts.values())


def find_secrets(text: str, *, entropy_threshold: float = 4.2) -> List[SecretFinding]:
    """Return all secret findings in ``text`` (possibly empty)."""
    if not text:
        return []

    findings: list[SecretFinding] = []
    spans: list[tuple[int, int]] = []

    for kind, label, pat in _PATTERNS:
        # Named patterns are visited before the generic assignment rule.
        # Build a set once so exact-value precedence remains O(1) per match.
        if kind == "secret_assignment":
            named_value_spans = set(spans)
        for m in pat.finditer(text):
            if kind == "discord_bot_token" and not _is_discord_bot_token(m.group(0)):
                continue
            if kind == "telegram_bot_token" and int(m.group(0).split(":", 1)[0]) >= (1 << 52):
                continue
            if kind == "http_authorization_header":
                value = m.group("authorization_value")
                # A typed marker left after a precise token was redacted is inert;
                # marker plus any suffix remains sensitive.
                if _MARKER_RE.fullmatch(value):
                    continue
            elif kind == "npmrc_auth":
                value = m.group("npmrc_value")
                # npm permits bare, single-quoted and double-quoted references.
                if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
                    value = value[1:-1]
                if not value.strip() or _NPMRC_ENV_REF_RE.fullmatch(value):
                    continue
            else:
                # The secret_assignment pattern has separate capture groups for
                # quoted and unquoted values. Use whichever group matched.
                value = m.group(m.lastindex) if m.lastindex else m.group(0)
            # An existing typed marker is not a new secret, even when labelled.
            # Only skip a complete marker; marker plus a suffix stays sensitive.
            if kind == "secret_assignment":
                if _MARKER_RE.fullmatch(value):
                    continue
                # A complete named credential wins over a generic assignment.
                # Keep the broad match for partial overlaps to hide any suffix.
                if m.span(m.lastindex) in named_value_spans:
                    continue
            # A URL prefix inflates the apparent length of even a short password.
            # Never show its suffix in a diagnostic preview. The SAS URL is only
            # context: mask the captured signature value.
            preview = "***" if kind in {"http_url_password", "http_cookie_header", "http_authorization_header"} else _redact(value)
            span = m.span("secret") if kind == "azure_sas_signature" else m.span()
            findings.append(SecretFinding(kind, label, preview, *span))
            spans.append(span)

    # A precise credential inside an Authorization header wins over the broad
    # header rule. Otherwise one credential is reported as two overlapping
    # findings; the non-credential scheme/prefix left behind is not sensitive.
    if any(f.kind == "http_authorization_header" for f in findings):
        kept: list[SecretFinding] = []
        kept_spans: list[tuple[int, int]] = []
        precise = [f for f in findings if f.kind != "http_authorization_header"]
        for finding, span in zip(findings, spans):
            if finding.kind == "http_authorization_header" and any(
                finding.start <= other.start and other.end <= finding.end for other in precise
            ):
                continue
            kept.append(finding)
            kept_spans.append(span)
        findings = kept
        spans = kept_spans

    # The named patterns may overlap, and they are visited in pattern order
    # rather than text order. Sort once, then sweep in input order alongside
    # _TOKEN_RE instead of scanning every prior finding for each token.
    # _TOKEN_RE yields non-overlapping matches, so fallback findings need not
    # be added to this named-pattern exclusion set.
    named_spans = sorted(spans)
    span_index = 0

    # Entropy fallback: only long, mixed-class, high-entropy tokens not already
    # covered. Requires upper+lower+digit to avoid git SHAs (hex) and UUIDs.
    for m in _TOKEN_RE.finditer(text):
        while span_index < len(named_spans) and named_spans[span_index][1] <= m.start():
            span_index += 1
        if span_index < len(named_spans) and named_spans[span_index][0] < m.end():
            continue
        tok = m.group(0)
        if _PUBLIC_POSTHOG_TOKEN_RE.fullmatch(tok):
            continue
        if _PUBLIC_SUPABASE_KEY_RE.fullmatch(tok):
            continue
        has_upper = any(c.isupper() for c in tok)
        has_lower = any(c.islower() for c in tok)
        has_digit = any(c.isdigit() for c in tok)
        if has_upper and has_lower and has_digit and _shannon_entropy(tok) >= entropy_threshold:
            findings.append(
                SecretFinding("high_entropy_token", "high-entropy token", _redact(tok), m.start(), m.end())
            )
    findings.sort(key=lambda f: (f.start, f.end))
    return findings


def redact_text(text: str) -> str:
    """Return ``text`` with every detected secret replaced by a typed marker."""
    findings = find_secrets(text or "")
    if not findings:
        return text or ""
    out: list[str] = []
    last = 0
    for f in findings:
        if f.start < last:
            # A later finding may extend beyond the consumed text (for example,
            # a PEM block overlapping an earlier generic secret assignment).
            # Keep the already-emitted marker but consume the entire union.
            last = max(last, f.end)
            continue
        out.append(text[last:f.start])
        out.append(f"«REDACTED:{f.kind}»")
        last = f.end
    out.append(text[last:])
    return "".join(out)


def has_secret(text: str) -> bool:
    return bool(find_secrets(text or ""))


_KIND_LABEL = {kind: label for kind, label, _ in _PATTERNS}
_KIND_LABEL["high_entropy_token"] = "high-entropy token"


def redacted_kinds(text: str) -> List[str]:
    """Secret kinds already redacted in ``text`` (markers written at ingest time)."""
    return _MARKER_RE.findall(text or "")


def label_for_kind(kind: str) -> str:
    """Human label for a secret kind (e.g. aws_access_key -> AWS access key id)."""
    return _KIND_LABEL.get(kind, kind.replace("_", " "))
