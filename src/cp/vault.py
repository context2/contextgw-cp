# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Gateway secrets are kept encrypted at rest when CP_SECRET_KEY is set."""
from cryptography.fernet import Fernet, InvalidToken

PREFIX = "enc:"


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
            raise ValueError("a gateway secret is encrypted and CP_SECRET_KEY is not set")
        try:
            return self.fernet.decrypt(value[len(PREFIX):].encode()).decode()
        except InvalidToken:
            raise ValueError("CP_SECRET_KEY does not open this gateway secret") from None
