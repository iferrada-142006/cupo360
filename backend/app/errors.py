class DomainError(Exception):
    """Error de regla de negocio. `code` es estable para clientes y pruebas."""
    status = 422

    def __init__(self, code: str, message: str, status: int | None = None, **extra):
        super().__init__(message)
        self.code, self.message, self.extra = code, message, extra
        if status:
            self.status = status


class NotFound(DomainError):
    status = 404

    def __init__(self, what: str, id):
        super().__init__("no_encontrado", f"{what} '{id}' no existe.")


class Conflict(DomainError):
    status = 409
