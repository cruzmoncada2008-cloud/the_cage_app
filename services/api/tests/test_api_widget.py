"""El token de los widgets: solo lee, se rota y se apaga."""

from __future__ import annotations

import pytest
from httpx import AsyncClient

from tests.test_api_permissions import mundo  # noqa: F401  (fixture)

URL = "/api/v1/widget"


def _bearer(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_widget_token(client: AsyncClient, mundo) -> None:  # noqa: F811
    assert (await client.get(URL)).status_code == 401
    assert (await client.get(URL, headers=_bearer("inventado"))).status_code == 401

    # Solo el atleta genera token.
    assert (await client.post(f"{URL}/token", headers=mundo.ca)).status_code == 403

    r = await client.post(f"{URL}/token", headers=mundo.aa)
    assert r.status_code == 201, r.text
    viejo = r.json()["token"]

    r = await client.get(URL, headers=_bearer(viejo))
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["training"]["mesocycle"] == "Push/Pull/Legs"
    assert body["training"]["weekNumber"] == 1
    assert body["training"]["inProgress"] is False
    assert body["totals"]["kcal"] == 0

    # No vale como access token de la app, ni sirve para escribir.
    assert (await client.get("/api/v1/auth/me", headers=_bearer(viejo))).status_code == 401

    # Generar otro invalida el anterior.
    nuevo = (await client.post(f"{URL}/token", headers=mundo.aa)).json()["token"]
    assert (await client.get(URL, headers=_bearer(viejo))).status_code == 401
    assert (await client.get(URL, headers=_bearer(nuevo))).status_code == 200

    # Borrarlo lo apaga.
    assert (await client.delete(f"{URL}/token", headers=mundo.aa)).status_code == 204
    assert (await client.get(URL, headers=_bearer(nuevo))).status_code == 401
