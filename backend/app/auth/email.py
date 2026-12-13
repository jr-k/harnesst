import asyncio
import html
import smtplib
import ssl
from email.message import EmailMessage
from email.utils import formataddr
from urllib.parse import urlencode

from app.auth.settings import auth_settings
from app.i18n import translate


class PasswordResetMailer:
    @property
    def configured(self) -> bool:
        return auth_settings.smtp_configured

    async def send(self, recipient: str, token: str, language: str | None) -> None:
        frontend_url = auth_settings.FRONTEND_URL.rstrip("/")
        reset_url = f"{frontend_url}/reset-password?{urlencode({'token': token})}"
        message = self._build_message(recipient, reset_url, language)
        await asyncio.to_thread(self._send_sync, message)

    @staticmethod
    def _build_message(
        recipient: str, reset_url: str, language: str | None
    ) -> EmailMessage:
        sender_email = auth_settings.SMTP_FROM_EMAIL
        if sender_email is None:
            raise RuntimeError("SMTP is not configured")

        title = translate(language, "Reset your password")
        intro = translate(language, "We received a request to reset your password.")
        expiry = translate(
            language,
            "This link expires in {minutes} minutes.",
            minutes=auth_settings.PASSWORD_RESET_TOKEN_EXPIRE_MINUTES,
        )
        ignore = translate(
            language, "If you did not request this change, you can ignore this email."
        )
        button = translate(language, "Reset password")

        message = EmailMessage()
        message["Subject"] = title
        message["From"] = formataddr((auth_settings.SMTP_FROM_NAME, str(sender_email)))
        message["To"] = recipient
        if auth_settings.SMTP_REPLY_TO is not None:
            message["Reply-To"] = str(auth_settings.SMTP_REPLY_TO)

        message.set_content(f"{intro}\n\n{title}: {reset_url}\n\n{expiry} {ignore}")
        escaped_url = html.escape(reset_url, quote=True)
        message.add_alternative(
            "<!doctype html>"
            '<html><body style="font-family:Inter,Arial,sans-serif;color:#14130E;'
            'background:#FFFFFF;line-height:1.6;margin:0;padding:32px">'
            '<div style="max-width:560px;margin:0 auto">'
            f'<h1 style="font-size:24px;margin:0 0 16px">{html.escape(title)}</h1>'
            f"<p>{html.escape(intro)}</p>"
            f'<p style="margin:28px 0"><a href="{escaped_url}" '
            'style="background:#E8A755;color:#14130E;font-weight:600;'
            "text-decoration:none;padding:12px 18px;border-radius:6px;"
            'display:inline-block">'
            f"{html.escape(button)}</a></p>"
            f"<p>{html.escape(expiry)}</p>"
            f"<p>{html.escape(ignore)}</p>"
            "</div></body></html>",
            subtype="html",
        )
        return message

    @staticmethod
    def _send_sync(message: EmailMessage) -> None:
        host = auth_settings.SMTP_HOST
        if host is None:
            raise RuntimeError("SMTP is not configured")

        if auth_settings.SMTP_USE_SSL:
            with smtplib.SMTP_SSL(
                host,
                auth_settings.SMTP_PORT,
                timeout=auth_settings.SMTP_TIMEOUT_SECONDS,
                context=ssl.create_default_context(),
            ) as smtp:
                PasswordResetMailer._deliver(smtp, message)
            return

        with smtplib.SMTP(
            host,
            auth_settings.SMTP_PORT,
            timeout=auth_settings.SMTP_TIMEOUT_SECONDS,
        ) as smtp:
            if auth_settings.SMTP_USE_TLS:
                smtp.starttls(context=ssl.create_default_context())
            PasswordResetMailer._deliver(smtp, message)

    @staticmethod
    def _deliver(smtp: smtplib.SMTP, message: EmailMessage) -> None:
        if auth_settings.SMTP_USERNAME is not None:
            smtp.login(
                auth_settings.SMTP_USERNAME,
                auth_settings.SMTP_PASSWORD or "",
            )
        smtp.send_message(message)


password_reset_mailer = PasswordResetMailer()
