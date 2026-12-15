"""Bounded smoke/load check. The only target is the disposable loopback app in CI."""
from concurrent.futures import ThreadPoolExecutor
from statistics import quantiles
from time import perf_counter
import os
import httpx


def exercise():
    with httpx.Client(base_url="http://127.0.0.1:8101", timeout=10, trust_env=False) as client:
        login = {"email": "stage@example.com", "password":"StageDemo41!"}
        user = client.post("/api/auth/register", json={"name":"Stage", **login}).raise_for_status().json()
        verification = user["dev_verification_url"].split("token=")[1]
        client.post("/api/auth/verify-email",json={"token": verification}).raise_for_status()
        token = client.post("/api/auth/login",json=login).raise_for_status().json()["access_token"]
        client.headers.update(Authorization="Bearer " + token)
        coffee = client.post("/api/coffees",json={"name":"Colina","roastery":"Lab","origin":"BR"}).raise_for_status().json()
        for _ in range(5):
            client.post("/api/extractions",json={"coffee_id":coffee["id"],"total_time":120}).raise_for_status()
        def measure(path):
            started = perf_counter()
            response = client.get("/api/v1/"+path).raise_for_status()
            assert response.headers.get("X-Request-ID")
            return (perf_counter()-started)*1000
        paths = ["dashboard","history","stats","stock"]*20
        with ThreadPoolExecutor(max_workers=8) as workers:
            times = list(workers.map(measure, paths))
        p95 = quantiles(times, n=100, method="inclusive")[94]
        print(f"Staging: {len(times)} responses, 8 workers, p95={p95:.1f} ms")
        assert p95 < 3000
        assert client.get("/api/ops/metrics").status_code == 404
        metrics = client.get("/api/ops/metrics",headers={"X-Ops-Token":os.environ["OPS_METRICS_TOKEN"]}).raise_for_status().json()
        assert metrics["samples"] >= len(paths) and not metrics["recent_errors"]
        assert len(client.get("/api/auth/export").raise_for_status().json()["extractions"]) == 5
        client.request("DELETE","/api/auth/account",json={"confirm":"EXCLUIR","password":login["password"]}).raise_for_status()
        assert client.get("/api/auth/me").status_code == 401


if __name__ == "__main__":
    exercise()
