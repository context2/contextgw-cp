# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Gateway secrets are kept encrypted at rest when CP_SECRET_KEY is set."""
from cryptography.fernet import Fernet, InvalidToken

from cp import messages

PREFIX = "enc:"


class Locked(ValueError):
    """A sealed secret this control plane cannot open: the code says why."""

    def __init__(self, code: str):
        super().__init__(messages.text(code, who="this gateway"))
        self.code = code


class Vault:
    def __init__(self, key: str | None):
        self.fernet = Fernet(key.encode()) if key else None

    def seal(self, value: str) -> str:
        return PREFIX + self.fernet.encrypt(value.encode()).decode() if self.fernet else value

    def unseal(self, value: str) -> str:
        """A value saved before a key was set stays readable; a sealed one needs the key."""
        if not value.startswith(PREFIX):
            return value
        if self.fernet is None:
            raise Locked("gateway_secret_locked")
        try:
            return self.fernet.decrypt(value[len(PREFIX):].encode()).decode()
        except InvalidToken:
            raise Locked("gateway_secret_mismatch") from None
