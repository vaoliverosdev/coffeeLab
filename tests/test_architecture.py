"""Guard the dependency direction of extracted application services."""
import ast
from pathlib import Path


def test_services_are_independent_of_http_and_routes():
    for path in Path("backend/services").glob("*.py"):
        tree = ast.parse(path.read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                modules = [alias.name for alias in node.names]
            elif isinstance(node, ast.ImportFrom):
                modules = [f"{node.module}.{alias.name}" for alias in node.names]
            else:
                continue
            for module in modules:
                assert not module.startswith(("fastapi", "starlette", "backend.routers")), (path, module)
