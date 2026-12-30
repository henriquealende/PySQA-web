"""A local stand-in for Google's token and key endpoints, **for tests only** (#380).

It signs ID tokens with RSA keys made when it starts and listens on 127.0.0.1. The server code cannot reach it: only a
`GoogleProvider` built by a test with `endpoints=fake.endpoints` talks to it.
"""
import base64
import hashlib
import json
import secrets
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

import jwt
from cryptography.hazmat.primitives.asymmetric import rsa

from accounts.google import Endpoints

CLIENT_ID = "test-client.apps.example"
CLIENT_SECRET = "test-SECRET-value"


def make_key():
    return rsa.generate_private_key(public_exponent=65537, key_size=2048)


class FakeGoogle:
    def __init__(self):
        self.keys = {"k1": make_key()}
        self.kid = "k1"                 # the one new tokens are signed with
        self.codes = {}
        self.person = {"sub": "g-100", "email": "ana@example.org", "email_verified": True, "name": "Ana Teste"}
        self.defect = {}                # claims to change (None removes one)
        self.forge = None               # f(claims) -> token, instead of the normal signature
        self.token_answer = None        # (status, body bytes, headers) instead of the normal answer
        self.certs_status = 200
        self.delay = 0.0
        self.hits = {"token": 0, "certs": 0}
        self.last_form = {}
        fake = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def _send(self, status, body, headers=()):
                try:
                    self.send_response(status)
                    for name, value in headers:
                        self.send_header(name, value)
                    self.send_header("Content-Length", str(len(body)))
                    self.end_headers()
                    self.wfile.write(body)
                except OSError:
                    pass                # the client gave up

            def do_GET(self):
                fake.hits["certs"] += 1
                time.sleep(fake.delay)
                self._send(fake.certs_status, json.dumps({"keys": fake.jwks()}).encode())

            def do_POST(self):
                fake.hits["token"] += 1
                form = {k: v[0] for k, v in parse_qs(self.rfile.read(int(self.headers["Content-Length"])).decode()).items()}
                fake.last_form = form
                time.sleep(fake.delay)
                if fake.token_answer:
                    return self._send(*fake.token_answer)
                self._send(*fake.answer(form))

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.server.daemon_threads = True
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        base = f"http://127.0.0.1:{self.server.server_address[1]}"
        self.endpoints = Endpoints(authorization=f"{base}/auth", token=f"{base}/token", jwks=f"{base}/certs")

    def close(self):
        self.server.shutdown()
        self.server.server_close()

    def jwks(self):
        keys = []
        for kid, key in self.keys.items():
            jwk = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(key.public_key()))
            keys.append({**jwk, "kid": kid, "use": "sig", "alg": "RS256"})
        return keys

    def authorize(self, url):
        """What Google's page does when the person agrees: (code, state) for the callback address."""
        q = {k: v[0] for k, v in parse_qs(urlsplit(url).query).items()}
        code = "CODE-" + secrets.token_urlsafe(16)
        self.codes[code] = q
        return code, q["state"]

    def claims(self, nonce):
        now = int(time.time())
        claims = {"iss": "https://accounts.google.com", "aud": CLIENT_ID, "azp": CLIENT_ID, "iat": now, "exp": now + 3600,
                  "nonce": nonce, **self.person, **self.defect}
        return {k: v for k, v in claims.items() if v is not None}

    def sign(self, claims, key=None, kid=None, alg="RS256"):
        return jwt.encode(claims, key or self.keys[self.kid], algorithm=alg, headers={"kid": kid or self.kid})

    def answer(self, form):
        asked = self.codes.pop(form.get("code"), None)
        if asked is None:
            return 400, b'{"error": "invalid_grant"}'
        challenge = base64.urlsafe_b64encode(hashlib.sha256(form["code_verifier"].encode()).digest()).rstrip(b"=").decode()
        if (form.get("client_id"), form.get("client_secret")) != (CLIENT_ID, CLIENT_SECRET):
            return 401, b'{"error": "invalid_client"}'
        if (form.get("grant_type"), form.get("redirect_uri"), challenge) != (
                "authorization_code", asked["redirect_uri"], asked["code_challenge"]):
            return 400, b'{"error": "invalid_grant"}'
        claims = self.claims(asked["nonce"])
        token = self.forge(claims) if self.forge else self.sign(claims)
        return 200, json.dumps({"id_token": token, "access_token": "ACCESS-TOKEN", "token_type": "Bearer"}).encode()
