class ServiceError(Exception):
    """Expected business failure with a message safe to show to the caller."""

    def __init__(self, status_code: int, detail: str):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail
