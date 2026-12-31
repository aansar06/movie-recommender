"""The committed local Auth settings match the plan (plan Section 21, A46).

Reads supabase/config.toml directly, so a changed setting fails here with a
clear message even without a running stack. tests/integration/test_auth_settings.py
checks that the running Auth service enforces them.
"""

import tomllib
from pathlib import Path
from typing import Any

CONFIG = Path(__file__).resolve().parents[2] / "supabase" / "config.toml"


def auth_config() -> dict[str, Any]:
    auth: dict[str, Any] = tomllib.loads(CONFIG.read_text(encoding="utf-8"))["auth"]
    return auth


def test_site_url_is_the_vite_dev_server() -> None:
    assert auth_config()["site_url"] == "http://localhost:5173"


def test_only_the_auth_callback_is_added_as_a_redirect() -> None:
    assert auth_config()["additional_redirect_urls"] == [
        "http://localhost:5173/auth/callback",
        "http://127.0.0.1:5173/auth/callback",
    ]


def test_email_confirmation_is_required() -> None:
    assert auth_config()["email"]["enable_confirmations"] is True


def test_passwords_need_eight_characters_and_nothing_else() -> None:
    auth = auth_config()

    assert auth["minimum_password_length"] == 8
    assert auth["password_requirements"] == ""


def test_public_email_signup_hook_is_on() -> None:
    # tests/integration/test_signup.py proves the running service applies it.
    hook = auth_config()["hook"]["before_user_created"]

    assert hook["enabled"] is True
    assert hook["uri"] == "pg-functions://postgres/private/before_user_created"
    migrations = CONFIG.parent / "migrations"
    assert any("private.before_user_created" in f.read_text() for f in migrations.glob("*.sql"))


def test_every_auth_email_says_it_can_be_ignored() -> None:
    templates = auth_config()["email"]["template"]

    assert set(templates) == {"magic_link", "recovery", "confirmation", "email_change"}
    for name, template in templates.items():
        html = (CONFIG.parents[1] / template["content_path"]).read_text(encoding="utf-8")
        assert "If this wasn't you, you can ignore this email." in html, name
        assert "{{ .ConfirmationURL }}" in html, name


def test_password_changes_need_the_current_password() -> None:
    # Except for sessions from an emailed link (plan Section 21, A53).
    assert auth_config()["email"]["require_current_password"] is True


def test_google_sign_in_is_on_and_its_client_comes_from_the_environment() -> None:
    # The local client's ID and secret live in the repo-root .env, never in
    # this committed file (plan Sections 13 and 17, A54).
    google = auth_config()["external"]["google"]

    assert google["enabled"] is True
    assert google["client_id"] == "env(SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID)"
    assert google["secret"] == "env(SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET)"
    # The nonce check guards ID-token sign-in; the app uses the redirect flow.
    assert google["skip_nonce_check"] is False
    assert google["email_optional"] is False
