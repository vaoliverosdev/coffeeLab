import smtplib
import ssl
from email.message import EmailMessage

from backend.config import get_settings
from backend.models import User


def app_url(path_with_hash: str) -> str:
    base_url = get_settings().public_base_url.rstrip("/")
    return f"{base_url}/{path_with_hash.lstrip('/')}"


def smtp_is_configured() -> bool:
    settings = get_settings()
    return all(
        [
            settings.smtp_host,
            settings.smtp_username,
            settings.smtp_password,
            settings.smtp_from_email,
        ]
    )


def send_email(to_email: str, subject: str, text_body: str) -> bool:
    settings = get_settings()
    if not smtp_is_configured():
        print(f"[Auth] SMTP nao configurado. E-mail nao enviado para {to_email}.")
        return False

    message = EmailMessage()
    message["Subject"] = subject
    message["From"] = f"{settings.smtp_from_name} <{settings.smtp_from_email}>"
    message["To"] = to_email
    message.set_content(text_body)

    context = ssl.create_default_context()
    with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=15) as server:
        server.starttls(context=context)
        server.login(settings.smtp_username, settings.smtp_password)
        server.send_message(message)
    return True


def send_verification_email(user: User, token: str) -> bool:
    verify_url = app_url(f"#/verify-email?token={token}")
    return send_email(
        user.email,
        "Verifique seu e-mail no Coffee Lab",
        (
            f"Oi, {user.name}!\n\n"
            "Clique no link abaixo para verificar seu e-mail no Coffee Lab:\n"
            f"{verify_url}\n\n"
            "Este link expira em 24 horas."
        ),
    )


def send_password_reset_email(user: User, token: str) -> bool:
    reset_url = app_url(f"#/reset-password?token={token}")
    return send_email(
        user.email,
        "Recuperacao de senha do Coffee Lab",
        (
            f"Oi, {user.name}!\n\n"
            "Clique no link abaixo para criar uma nova senha:\n"
            f"{reset_url}\n\n"
            "Este link expira em 1 hora. Se voce nao pediu isso, ignore este e-mail."
        ),
    )
