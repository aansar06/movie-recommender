"""The caller's address, for per-IP rate limits (A17, A52)."""

from fastapi import Request


def client_ip(request: Request) -> str:
    """The address the request came from.

    Behind Cloud Run's load balancer this is the proxy, not the visitor; using
    the forwarding header safely is an open question for Milestone 9 (A52).
    """
    return request.client.host if request.client else "unknown"
