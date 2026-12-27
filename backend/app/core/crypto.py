from functools import lru_cache
from cryptography.fernet import Fernet, InvalidToken
from app.core.config import settings


class CredentialsNotConfiguredError(Exception):
    pass


@lru_cache(maxsize=1)
def _fernet() -> Fernet:
    key = settings.EMAIL_CREDENTIALS_SECRET_KEY
    if not key:
        raise CredentialsNotConfiguredError(
            "EMAIL_CREDENTIALS_SECRET_KEY não configurada no servidor."
        )
    return Fernet(key.encode() if isinstance(key, str) else key)


def encrypt(value: str) -> str:
    return _fernet().encrypt(value.encode()).decode()


def decrypt(token: str) -> str:
    try:
        return _fernet().decrypt(token.encode()).decode()
    except InvalidToken as exc:
        raise ValueError("Credencial de e-mail corrompida ou chave de criptografia alterada.") from exc
