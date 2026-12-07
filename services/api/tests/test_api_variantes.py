"""Variantes de los basicos: curva de reps, "variante de" y ratio en el catalogo."""

from __future__ import annotations

import pytest
from httpx import AsyncClient

from tests.test_api_auth import auth, login, register


async def _ejercicio(client: AsyncClient, ca: dict, name: str) -> str:
    r = await client.post(
        "/api/v1/exercises",
        headers=ca,
        json={
            "name": name,
            "muscle": "BASICOS",
            "equipment": "Barra",
            "repLo": 1,
            "repHi": 5,
            "targetRir": 2,
            "loadIncrementKg": 2.5,
        },
    )
    assert r.status_code == 201
    body = r.json()
    # Un ejercicio nuevo se comporta como la competicion hasta que se diga otra cosa.
    assert (body["repCurve"], body["variantOfId"], body["variantRatio"]) == (1.0, None, None)
    return body["id"]


@pytest.mark.asyncio
async def test_el_coach_enlaza_una_variante_con_su_curva_y_su_ratio(
    client: AsyncClient, admin: dict
) -> None:
    coach_mail, _ = await register(client, admin, "coach")
    ca = auth(await login(client, coach_mail))
    banca = await _ejercicio(client, ca, "Banca comp")
    larsen = await _ejercicio(client, ca, "Banca larsen")

    r = await client.put(
        f"/api/v1/exercises/{larsen}/variant",
        headers=ca,
        json={"repCurve": 1.15, "variantOfId": banca, "variantRatio": 0.92},
    )
    assert r.status_code == 200, r.text
    assert (r.json()["repCurve"], r.json()["variantOfId"], r.json()["variantRatio"]) == (
        1.15,
        banca,
        0.92,
    )

    listado = {e["id"]: e for e in (await client.get("/api/v1/exercises", headers=ca)).json()}
    assert listado[larsen]["variantOfId"] == banca

    # Un solo nivel: nada cuelga de una variante, y la competicion no se vuelve variante.
    otra = await _ejercicio(client, ca, "Banca spoto")
    r = await client.put(
        f"/api/v1/exercises/{otra}/variant", headers=ca, json={"variantOfId": larsen}
    )
    assert r.status_code == 400
    r = await client.put(
        f"/api/v1/exercises/{banca}/variant", headers=ca, json={"variantOfId": otra}
    )
    assert r.status_code == 400
    r = await client.put(
        f"/api/v1/exercises/{otra}/variant", headers=ca, json={"variantOfId": otra}
    )
    assert r.status_code == 400

    # Fuera de rango lo para la validacion, no la base.
    r = await client.put(
        f"/api/v1/exercises/{larsen}/variant", headers=ca, json={"repCurve": 3}
    )
    assert r.status_code == 422

    # Mandarlo vacio lo devuelve a "como la competicion".
    r = await client.put(f"/api/v1/exercises/{larsen}/variant", headers=ca, json={})
    assert (r.json()["repCurve"], r.json()["variantOfId"], r.json()["variantRatio"]) == (
        1.0,
        None,
        None,
    )


@pytest.mark.asyncio
async def test_ni_el_atleta_ni_otro_coach_tocan_el_ejercicio(
    client: AsyncClient, admin: dict
) -> None:
    coach_mail, _ = await register(client, admin, "coach")
    ca = auth(await login(client, coach_mail))
    larsen = await _ejercicio(client, ca, "Banca larsen")

    otro_mail, _ = await register(client, admin, "coach")
    otro = auth(await login(client, otro_mail))
    r = await client.put(f"/api/v1/exercises/{larsen}/variant", headers=otro, json={})
    assert r.status_code == 404

    atleta_mail, _ = await register(client, admin, "athlete")
    atleta = auth(await login(client, atleta_mail))
    r = await client.put(f"/api/v1/exercises/{larsen}/variant", headers=atleta, json={})
    assert r.status_code == 403
