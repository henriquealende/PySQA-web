"""The API of the accounts: paths, bodies, responses and error codes (#378). This module registers no route: #380 (sign-in
and /api/me, `routers/auth.py` and `routers/me.py`), #382 (tools that need an account) and #384 (saved items) implement it,
and #381 builds the screens against it. Change it here first when an implementation needs something else.

General rules
    JSON in and out, snake_case, times in ISO 8601 UTC. Session = cookie `__Host-pysqa_session` (`pysqa_session` on this
    machine over plain http; random token of 32 bytes; HttpOnly, Secure, SameSite=Lax, Path=/, no Domain); the database keeps only its SHA-256 (`auth_sessions.token_hash`). A
    session lasts 30 days from the sign-in. Every POST, PUT, PATCH and DELETE below must carry an `Origin` equal to the
    site's (the host the request is addressed to, over https; on this machine also the Vite servers), else 403
    `bad_origin`. Account answers are `Cache-Control: no-store`. Every query of
    personal data filters by the signed-in user. Errors are `ApiError`: `{"detail": <text in X-Lang>, "code": <ErrorCode>}`
    (a 422 of body validation keeps FastAPI's own shape).

    Without DATABASE_URL only `GET /api/auth/providers` answers normally (`enabled: false`); every other path below is
    503 `accounts_unavailable`, as when the database is down. The interface then shows nothing about accounts.
    An unknown GET /api/... is a JSON 404 (`detail` only).

Sign-in (#380)
    A provider is offered only on the addresses it is registered for (Google: PYSQA_CANONICAL_HOST, default pysqa.com,
    and this machine). On any other address of the server, `providers` says `enabled: false`, login and callback answer
    `provider_unknown` and the tools are open.
    GET  /api/auth/providers                      -> 200 ProvidersResponse (never needs the database)
    GET  /api/auth/{provider}/login               ?return_to=/path&policy_version=v&language=pt|en
         A page navigation: 302 to the provider (OpenID Connect, code + PKCE, `state` and `nonce`, kept for a few minutes
         in an HttpOnly cookie: `__Host-pysqa_login`, Path=/; `pysqa_login`, Path=/api/auth, on this machine). `return_to` must be a path of this site (starts with one "/", no "//", no "\\",
         printable ASCII, at most 512 characters). A navigation started by another site is refused (`login_failed`).
    GET  /api/auth/{provider}/callback            ?code&state  (or ?error)
         302 to `return_to` with the session cookie set. A new (provider, subject) creates a user; the accepted
         `policy_version` is written to `consents`. An existing user is never found by e-mail.
    Both fail by redirecting to `return_to` (or "/") with `?login_error=<ErrorCode>`: login_failed, login_cancelled,
    provider_unknown, bad_return_to, policy_required, rate_limited, accounts_unavailable.
    POST /api/auth/logout                         -> 204, deletes the session and the cookie (also when already out);
         503 with the database away, and the cookie is deleted all the same

Account (#380)
    GET    /api/me                                -> 200 Me                          401 auth_required
    PATCH  /api/me              ProfileUpdate     -> 200 Me                          401
    PUT    /api/me/consent      ConsentRequest    -> 200 Me  (a newer policy)        401, 400 policy_required
    GET    /api/me/export                         -> 200 AccountExport (attachment)  401
    DELETE /api/me                                -> 204, deletes the user; identities, sessions, consents and items go
                                                     with it (ON DELETE CASCADE)     401

Saved items (#384); an item of another user is `item_not_found`, never 403
    GET    /api/me/items        ?kind=            -> 200 ItemList (without payloads) 401
    POST   /api/me/items        ItemCreate        -> 201 Item    409 item_exists (same kind and name), 409 item_limit,
                                                                 413 item_too_large
    GET    /api/me/items/{id}                     -> 200 Item    404 item_not_found
    PATCH  /api/me/items/{id}   ItemUpdate        -> 200 Item    404, 409 item_conflict (`revision` is not the current
                                                                 one: ask, do not overwrite), 409 item_exists, 413
    DELETE /api/me/items/{id}                     -> 204         404
    MAX_ITEMS is checked with the user's row locked (SELECT ... FOR UPDATE), so two requests cannot both pass it.
    `preferences` and `sensors` (#401, the sensor library) are one item each, named "default"; `targets` (#402) is one item
    per target set, under its name. Sensors and target sets are checked by the server (accounts/sensors.py and targets.py,
    422); otherwise the browser validates a payload with its own parsers (parseFlow, the
    batch models'); the server treats it as data and only limits its size (MAX_PAYLOAD_BYTES as compact JSON; a request
    body over twice that is refused with `item_too_large` before it is read to the end) and its depth. A body that is not
    JSON, a name that is empty, or a payload the database could not give back (NaN, NUL, too deep) is a 422.
    A kind is kept in the format of `frontend/src/utils/accountItems.ts`: `pysqa-batch-model`, `pysqa-batch-flow` (the
    file of *Save flow*), `pysqa-preferences` (theme, language, start page), `pysqa-sensors` (`utils/sensors.ts`) and
    `pysqa-targets` (the `.pysqa-metas` file, `utils/targetSets.ts`).

Tools that need a free account (#382; the list and the check are accounts/gating.py)
    POST /api/flow/run; POST /api/frf/{session}/modal, /modal/fit and /export/uff with `modal.poles` (mode shapes);
    GET /api/audio/{session}/{audio}/orders/vk; POST /api/processing/order-filter and /order-split.
    401 {"detail": <text in X-Lang>, "code": "account_required"}, `Cache-Control: no-store`, before anything is computed.
    It is not `auth_required` (an account route without a session): here the site goes on working, and the browser offers to
    sign in or to use an example, then sends the same request again (nothing was created or changed by the refused one).
    Refused only when a provider is offered on the address of the request and answers, the database answers and the request
    has no live session. Without DATABASE_URL or a provider, on another address, with the database down, slow or failing,
    or while the provider is known not to answer, everything is open.
    The site's example files need no account, recognised by content (utils/example_content.py), and neither do the files
    made from them by processing or Audio Preparation; a file made with anything else (another of the person's files, an
    uploaded room, HRTF or headphone response) does. Rebuilding a session (recovery, project) repeats the requests, so the
    same rules apply to it: a Vold-Kalman file of one's own gets this 401 while signed out, and the files made from it are
    not rebuilt either.
"""
from __future__ import annotations

from datetime import datetime
from typing import Any, Literal, get_args
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from utils.lang import msg

SESSION_COOKIE = "__Host-pysqa_session"      # __Host-: a subdomain cannot plant it
LOCAL_SESSION_COOKIE = "pysqa_session"       # on this machine over plain http
MAX_NAME = 120
PREFERENCES_NAME = "default"
MAX_USE = 500
MAX_ITEMS = 200                     # saved items per user
MAX_PAYLOAD_BYTES = 256 * 1024      # UTF-8 bytes of the payload as compact JSON

Provider = Literal["google", "microsoft"]
Language = Literal["pt", "en"]
ItemKind = Literal["batch_model", "batch_flow", "preferences", "sensors", "targets"]


# ── errors ────────────────────────────────────────────────────────────────
ErrorCode = Literal[
    "accounts_unavailable", "auth_required", "account_required", "bad_origin", "rate_limited", "provider_unknown",
    "bad_return_to", "login_failed", "login_cancelled", "policy_required", "item_not_found", "item_exists",
    "item_conflict", "item_limit", "item_too_large",
]

# code -> (HTTP status, Portuguese, English): each text names the problem and the next step (#117)
ERRORS: dict[str, tuple[int, str, str]] = {
    "accounts_unavailable": (503, "As contas estão fora do ar. As análises funcionam normalmente; tente entrar mais tarde.",
                             "Accounts are unavailable. The analyses work as usual; try signing in later."),
    "auth_required": (401, "Sua sessão não está ativa. Entre de novo.", "You are not signed in. Sign in again."),
    "account_required": (401, "Esta ferramenta pede uma conta gratuita para calcular com o seu arquivo. Entre, ou use um exemplo.",
                         "This tool needs a free account to compute on your file. Sign in, or use an example."),
    "bad_origin": (403, "Pedido recusado porque veio de outro endereço. Recarregue a página e tente de novo.",
                   "Request refused because it came from another address. Reload the page and try again."),
    "rate_limited": (429, "Muitas tentativas. Espere alguns minutos e tente de novo.",
                     "Too many attempts. Wait a few minutes and try again."),
    "provider_unknown": (404, "Este provedor de login não está disponível. Escolha outro.",
                         "This sign-in provider is not available. Choose another one."),
    "bad_return_to": (400, "Endereço de retorno inválido. Entre a partir do próprio site.",
                      "Invalid return address. Sign in from the site itself."),
    "login_failed": (400, "Não foi possível entrar. Tente de novo.", "Sign-in failed. Try again."),
    "login_cancelled": (400, "O login foi cancelado. Entre de novo quando quiser.",
                        "Sign-in was cancelled. Sign in again whenever you like."),
    "policy_required": (400, "Aceite a política de privacidade atual para continuar.",
                        "Accept the current privacy policy to continue."),
    "item_not_found": (404, "Item não encontrado na sua conta. Atualize a lista.",
                       "Item not found in your account. Refresh the list."),
    "item_exists": (409, "Já existe um item com esse nome. Escolha outro nome ou substitua o existente.",
                    "An item with that name already exists. Choose another name or replace it."),
    "item_conflict": (409, "Este item mudou em outro lugar. Atualize e escolha qual versão manter.",
                      "This item changed elsewhere. Refresh and choose which version to keep."),
    "item_limit": (409, f"A conta chegou a {MAX_ITEMS} itens. Exclua algum para salvar outro.",
                   f"The account reached {MAX_ITEMS} items. Delete one to save another."),
    "item_too_large": (413, f"O item passa de {MAX_PAYLOAD_BYTES // 1024} KB. Reduza-o (por exemplo, máscaras muito longas).",
                       f"The item is larger than {MAX_PAYLOAD_BYTES // 1024} KB. Make it smaller (very long masks, for instance)."),
}
assert set(ERRORS) == set(get_args(ErrorCode))


class ApiError(BaseModel):
    detail: str
    code: ErrorCode


def error_status(code: ErrorCode) -> int:
    return ERRORS[code][0]


def error_body(code: ErrorCode) -> dict:
    """The body of an error, in the language of the request."""
    _, pt, en = ERRORS[code]
    return ApiError(detail=msg(pt, en), code=code).model_dump()


# ── request bodies refuse unknown fields ──────────────────────────────────
class _Body(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class ProviderInfo(BaseModel):
    id: Provider
    label: str                       # "Google", "Microsoft"


class ProvidersResponse(BaseModel):
    enabled: bool                    # false: no database, database down or no provider with keys
    providers: list[ProviderInfo]    # only the configured ones
    policy_version: str | None       # to accept on sign-in; None when not enabled


class Consent(BaseModel):
    policy_version: str
    accepted_at: datetime


class Identity(BaseModel):
    provider: Provider
    email: str | None                # as the provider told it, possibly unverified: for display only
    created_at: datetime


class Profile(BaseModel):
    display_name: str
    language: Language
    company: str                     # "" = not said
    sector: str
    intended_use: str
    created_at: datetime


class Me(Profile):
    identities: list[Identity]
    consent: Consent | None          # the latest one accepted
    policy_version: str              # the current one; differs from consent -> ask to accept


class ProfileUpdate(_Body):
    """Only the fields sent are changed; "" empties an optional one."""
    display_name: str | None = Field(default=None, max_length=MAX_NAME)
    language: Language | None = None
    company: str | None = Field(default=None, max_length=MAX_NAME)
    sector: str | None = Field(default=None, max_length=MAX_NAME)
    intended_use: str | None = Field(default=None, max_length=MAX_USE)


class ConsentRequest(_Body):
    policy_version: str = Field(min_length=1, max_length=32)


class ItemSummary(BaseModel):
    id: UUID
    kind: ItemKind
    name: str
    revision: int                    # goes up by one at every change
    created_at: datetime
    updated_at: datetime


class Item(ItemSummary):
    payload: dict[str, Any]


class ItemList(BaseModel):
    items: list[ItemSummary]
    max_items: int = MAX_ITEMS
    max_payload_bytes: int = MAX_PAYLOAD_BYTES


class ItemCreate(_Body):
    kind: ItemKind
    name: str = Field(min_length=1, max_length=MAX_NAME)
    payload: dict[str, Any]          # size: 413 item_too_large (checked by the route, not by this model)


class ItemUpdate(_Body):
    revision: int = Field(ge=1)      # the revision the change was made from
    name: str | None = Field(default=None, min_length=1, max_length=MAX_NAME)
    payload: dict[str, Any] | None = None


class AccountExport(BaseModel):
    """Everything the account holds (session hashes left out: they are not data about the person)."""
    format: Literal["pysqa-account"] = "pysqa-account"
    version: Literal[1] = 1
    exported_at: datetime
    profile: Profile
    identities: list[Identity]
    consents: list[Consent]
    items: list[Item]
