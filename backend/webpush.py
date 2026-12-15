"""Payload-free Web Push. Only browser push services may receive requests."""

import base64
import hashlib
import hmac
import json
import re
import time
from datetime import timedelta
from urllib.parse import urlsplit

import httpx
from ecdsa import NIST256p, SigningKey

from backend.config import get_settings, utc_now
from backend.database import SessionLocal
from backend.models import BaristaProfile, CommunityAlert, PushDevice


def origin(endpoint):
    if not re.fullmatch(r"https://[a-z0-9.-]+/[A-Za-z0-9_~.:/?=%&+-]+", endpoint):
        return None
    host = urlsplit(endpoint).netloc
    if host in {
        "fcm.googleapis.com",
        "updates.push.services.mozilla.com",
        "web.push.apple.com",
    } or re.fullmatch(r"[a-z0-9-]+\.notify\.windows\.com", host):
        return "https://" + host


def encode(raw):
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def signing_key():
    digest = hmac.digest(get_settings().secret_key.encode(), b"coffee-lab/web-push/v1", "sha256")
    return SigningKey.from_secret_exponent(
        int.from_bytes(digest, "big") % (NIST256p.order - 1) + 1, curve=NIST256p
    )


def public_key():
    return encode(b"\x04" + signing_key().verifying_key.to_string())


def authorization(audience):
    claims = dict(aud=audience, exp=int(time.time()) + 3600, sub=get_settings().public_base_url)
    token = encode(b'{"typ":"JWT","alg":"ES256"}') + "." + encode(json.dumps(claims).encode())
    signature = signing_key().sign_deterministic(token.encode(), hashfunc=hashlib.sha256)
    return f"vapid t={token}.{encode(signature)}, k={public_key()}"


def deliver(uid, kind):
    delivered = False
    with SessionLocal() as db:
        flag = PushDevice.followers if kind == "follow" else PushDevice.interactions
        devices = (
            db.query(PushDevice).filter(PushDevice.owner == uid, True if kind == "cold" else flag.is_(True)).limit(5).all()
        )
        for device in devices:
            now = utc_now()
            audience = origin(device.endpoint)
            if not audience or (kind != 'cold' and device.last_sent and device.last_sent > now - timedelta(minutes=2)):
                continue
            device.last_sent = now
            db.commit()
            try:
                res = httpx.post(
                    device.endpoint,
                    content=b"",
                    headers={"TTL": "300", "Authorization": authorization(audience)},
                    timeout=5,
                    follow_redirects=False,
                )
                delivered |= res.is_success
                if res.status_code in (404, 410):
                    db.delete(device)
                    db.commit()
            except (httpx.HTTPError, httpx.InvalidURL):
                continue

    return delivered


def alert(db, tasks, actor, owner, kind, entry=None):
    if actor == owner:
        return
    if not db.query(BaristaProfile.visible).filter_by(user_id=actor).scalar():
        return
    db.add(CommunityAlert(actor=actor, owner=owner, kind=kind, entry=entry))
    tasks.add_task(deliver, owner, kind)
