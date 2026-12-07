"""Progreso del atleta: fuerza (e1RM), volumen por semana y series por musculo."""

from __future__ import annotations

import uuid
from datetime import date

import pytest
import pytest_asyncio
from httpx import AsyncClient

from app.domain.alerts import estimate_e1rm
from app.services.progress import DoneSet, build_progress
from tests.test_api_auth import auth, link, login, register
from tests.test_api_carga_opcional import _accesorio, _crear_meso, _sesion

HOY = date(2026, 12, 4)  # viernes
BANCA = uuid.uuid4()
CURL = uuid.uuid4()


def _set(day: date, weight: float | None, reps: int, rir: int = 2, **kw) -> DoneSet:
    base = {
        "session_id": uuid.uuid5(uuid.NAMESPACE_DNS, day.isoformat()),
        "day": day,
        "exercise_id": BANCA,
        "exercise_name": "Press banca 2ct",
        "muscle": "BASICOS",
        "weight_kg": weight,
        "reps": reps,
        "rir": rir,
    }
    base.update(kw)
    return DoneSet(**base)


def test_la_fuerza_es_el_mejor_e1rm_de_cada_sesion() -> None:
    sets = [
        _set(date(2026, 11, 20), 80, 8),
        _set(date(2026, 11, 20), 85, 6),
        _set(date(2026, 11, 27), 90, 5),
    ]
    banca = build_progress(sets, HOY)["exercises"][0]
    assert [p["day"] for p in banca["points"]] == [date(2026, 11, 20), date(2026, 11, 27)]
    mejor_dia_1 = max(estimate_e1rm(80, 8, 2), estimate_e1rm(85, 6, 2))
    assert banca["points"][0]["e1rm_kg"] == round(mejor_dia_1, 1)
    assert banca["best_e1rm_kg"] == round(estimate_e1rm(90, 5, 2), 1)


def test_el_e1rm_sigue_la_tabla_rpe() -> None:
    # Un single al fallo ES el 1RM, no un 3 % mas como con Epley.
    assert estimate_e1rm(150, 1, 0) == 150
    assert estimate_e1rm(100, 5, 0) == pytest.approx(100 / 0.863)
    # RPE 8.5 (RIR 1.5) cae entre las dos filas de la tabla.
    assert estimate_e1rm(100, 4, 1.5) == pytest.approx(100 / 0.85)


def test_la_variante_usa_su_curva_y_da_su_equivalente_en_competicion() -> None:
    larsen = {"variant_of": "Press banca competicion", "variant_ratio": 0.9}
    p = build_progress([_set(date(2026, 12, 1), 90, 5, rep_curve=1.2, **larsen)], HOY)
    ex = p["exercises"][0]
    e1rm = estimate_e1rm(90, 5, 2, 1.2)
    assert e1rm > estimate_e1rm(90, 5, 2)  # cada rep de la variante cuesta mas
    assert ex["points"][0]["e1rm_kg"] == round(e1rm, 1)
    assert ex["points"][0]["competition_e1rm_kg"] == round(e1rm / 0.9, 1)
    assert ex["variant_of"] == "Press banca competicion"

    # Sin ratio no hay traduccion que valga.
    p = build_progress(
        [_set(date(2026, 12, 1), 90, 5, variant_of="Press banca competicion")], HOY
    )
    assert p["exercises"][0]["points"][0]["competition_e1rm_kg"] is None
    assert p["exercises"][0]["variant_of"] is None


def test_sin_peso_no_hay_fuerza_pero_si_volumen() -> None:
    p = build_progress([_set(date(2026, 12, 1), None, 10)], HOY)
    assert p["exercises"] == []
    assert p["weeks"][-1]["hard_sets"] == 1
    assert p["weeks"][-1]["tonnage_kg"] == 0


def test_las_semanas_sin_entrenar_salen_en_cero() -> None:
    sets = [_set(date(2026, 11, 17), 100, 5), _set(date(2026, 12, 2), 100, 3)]
    weeks = build_progress(sets, HOY)["weeks"]
    assert [w["week_start"] for w in weeks] == [
        date(2026, 11, 16),
        date(2026, 11, 23),
        date(2026, 11, 30),
    ]
    assert [w["hard_sets"] for w in weeks] == [1, 0, 1]
    assert [w["tonnage_kg"] for w in weeks] == [500, 0, 300]


def test_series_por_musculo_sin_basicos_y_solo_las_ultimas_4_semanas() -> None:
    curl = {"exercise_id": CURL, "exercise_name": "Curl", "muscle": "BICEPS"}
    sets = [
        _set(date(2026, 12, 1), 100, 5),
        _set(date(2026, 12, 1), 20, 10, **curl),
        _set(date(2026, 12, 2), 20, 10, **curl),
        _set(date(2026, 10, 1), 20, 10, **curl),  # fuera de la ventana
    ]
    assert build_progress(sets, HOY)["muscles"] == [{"muscle": "BICEPS", "sets": 2}]


# ── Endpoint ──────────────────────────────────────────────────────────────────


@pytest_asyncio.fixture
async def gente(client: AsyncClient, admin: dict) -> dict:
    coach_mail, _ = await register(client, admin, "coach")
    atleta_mail, atleta = await register(client, admin, "athlete")
    otro_mail, _ = await register(client, admin, "athlete")
    ca = auth(await login(client, coach_mail))
    await link(client, admin, ca, atleta_mail)
    cat = await client.post(
        "/api/v1/exercises",
        headers=ca,
        json={
            "name": "Curl biceps",
            "muscle": "BICEPS",
            "equipment": "Mancuerna",
            "repLo": 8,
            "repHi": 12,
            "targetRir": 2,
            "loadIncrementKg": 2.5,
        },
    )
    return {
        "ca": ca,
        "aa": auth(await login(client, atleta_mail)),
        "otro": auth(await login(client, otro_mail)),
        "athleteId": atleta["id"],
        "catalogId": cat.json()["id"],
    }


@pytest.mark.asyncio
async def test_el_progreso_sale_de_las_sesiones_cerradas(
    client: AsyncClient, gente: dict
) -> None:
    meso = (await _crear_meso(client, gente, [_accesorio(gente)])).json()
    s1 = (await _sesion(client, gente, meso["id"], semana=1)).json()
    se = s1["exercises"][0]["id"]

    def set_(i: int, **extra: object) -> dict:
        return {"clientId": str(uuid.uuid4()), "sessionExerciseId": se, "index": i, **extra}

    r = await client.post(
        f"/api/v1/sessions/{s1['id']}/sets",
        headers=gente["aa"],
        json={
            "sets": [
                set_(0, weightKg=20.0, reps="10", done=True),
                set_(1, weightKg=22.5, reps="8", done=True),
                set_(2, done=False, skipReason="Sin tiempo"),
            ]
        },
    )
    assert r.status_code == 200, r.text
    url = f"/api/v1/athletes/{gente['athleteId']}/progress"

    abierta = (await client.get(url, headers=gente["aa"])).json()
    assert abierta == {"exercises": [], "weeks": [], "muscles": []}

    await client.post(f"/api/v1/sessions/{s1['id']}/complete", headers=gente["aa"])
    p = (await client.get(url, headers=gente["aa"])).json()
    assert p["weeks"][-1]["hardSets"] == 2  # el "no se hizo" no cuenta
    assert p["weeks"][-1]["tonnageKg"] == round(20 * 10 + 22.5 * 8)
    assert p["muscles"] == [{"muscle": "BICEPS", "sets": 2}]
    assert p["exercises"][0]["name"] == "Curl biceps"
    assert len(p["exercises"][0]["points"]) == 1

    coach = await client.get(url, headers=gente["ca"])
    assert coach.status_code == 200 and coach.json() == p


@pytest.mark.asyncio
async def test_el_progreso_ajeno_es_404(client: AsyncClient, gente: dict) -> None:
    r = await client.get(
        f"/api/v1/athletes/{gente['athleteId']}/progress", headers=gente["otro"]
    )
    assert r.status_code == 404


def test_el_rpe_con_decimales_cuenta_y_sin_rpe_vale_el_rir_pautado() -> None:
    from app.services.progress import rir_from

    assert rir_from("7.5", 2) == 2.5
    assert rir_from("8,5", 2) == 1.5
    assert rir_from(None, 1) == 1
    assert rir_from("", 3) == 3
    assert rir_from("abc", 3) == 3
    assert rir_from("0", 3) == 3  # fuera de escala: no es un RPE


@pytest.mark.asyncio
async def test_sin_rpe_usa_el_rir_pautado_de_esa_semana(
    client: AsyncClient, gente: dict
) -> None:
    meso = (await _crear_meso(client, gente, [_accesorio(gente)], total_weeks=3)).json()
    mex_id = meso["exercises"][0]["id"]
    # S2 pautada a RIR 0; la base del ejercicio es RIR 2.
    r = await client.put(
        f"/api/v1/mesocycles/{meso['id']}/exercises/{mex_id}/prescription",
        headers=gente["ca"],
        json={"weekNumber": 2, "targetRir": 0},
    )
    assert r.status_code in (200, 204), r.text
    s2 = (await _sesion(client, gente, meso["id"], semana=2)).json()
    se = s2["exercises"][0]["id"]
    await client.post(
        f"/api/v1/sessions/{s2['id']}/sets",
        headers=gente["aa"],
        json={
            "sets": [
                {
                    "clientId": str(uuid.uuid4()),
                    "sessionExerciseId": se,
                    "index": 0,
                    "weightKg": 20.0,
                    "reps": "10",
                    "done": True,
                }
            ]
        },
    )
    await client.post(f"/api/v1/sessions/{s2['id']}/complete", headers=gente["aa"])
    p = (
        await client.get(f"/api/v1/athletes/{gente['athleteId']}/progress", headers=gente["aa"])
    ).json()
    assert p["exercises"][0]["points"][0]["e1rmKg"] == round(estimate_e1rm(20, 10, 0), 1)


@pytest.mark.asyncio
async def test_la_variante_sale_con_su_curva_y_su_equivalente(
    client: AsyncClient, gente: dict
) -> None:
    """De punta a punta: el catalogo manda la curva y el ratio hasta Progreso."""
    comp = await client.post(
        "/api/v1/exercises",
        headers=gente["ca"],
        json={
            "name": "Curl competicion",
            "muscle": "BICEPS",
            "equipment": "Barra",
            "repLo": 1,
            "repHi": 5,
            "targetRir": 2,
            "loadIncrementKg": 2.5,
        },
    )
    r = await client.put(
        f"/api/v1/exercises/{gente['catalogId']}/variant",
        headers=gente["ca"],
        json={"repCurve": 1.1, "variantOfId": comp.json()["id"], "variantRatio": 0.8},
    )
    assert r.status_code == 200, r.text

    meso = (await _crear_meso(client, gente, [_accesorio(gente)], total_weeks=3)).json()
    s1 = (await _sesion(client, gente, meso["id"])).json()
    await client.post(
        f"/api/v1/sessions/{s1['id']}/sets",
        headers=gente["aa"],
        json={
            "sets": [
                {
                    "clientId": str(uuid.uuid4()),
                    "sessionExerciseId": s1["exercises"][0]["id"],
                    "index": 0,
                    "weightKg": 20.0,
                    "reps": "10",
                    "done": True,
                }
            ]
        },
    )
    await client.post(f"/api/v1/sessions/{s1['id']}/complete", headers=gente["aa"])
    p = (
        await client.get(f"/api/v1/athletes/{gente['athleteId']}/progress", headers=gente["aa"])
    ).json()
    ex = p["exercises"][0]
    e1rm = estimate_e1rm(20, 10, 2, 1.1)
    assert ex["variantOf"] == "Curl competicion"
    assert ex["points"][0]["e1rmKg"] == round(e1rm, 1)
    assert ex["points"][0]["competitionE1rmKg"] == round(e1rm / 0.8, 1)


@pytest.mark.asyncio
async def test_el_peso_se_puede_escribir_como_texto(client: AsyncClient, gente: dict) -> None:
    """Dominadas con banda: se apunta "banda verde", no un peso."""
    meso = (await _crear_meso(client, gente, [_accesorio(gente)], total_weeks=3)).json()
    s1 = (await _sesion(client, gente, meso["id"])).json()
    se = s1["exercises"][0]["id"]
    r = await client.post(
        f"/api/v1/sessions/{s1['id']}/sets",
        headers=gente["aa"],
        json={
            "sets": [
                {
                    "clientId": str(uuid.uuid4()),
                    "sessionExerciseId": se,
                    "index": 0,
                    # Con texto, el peso no cuenta aunque venga.
                    "weightKg": 20.0,
                    "loadNote": "  banda verde ",
                    "reps": "8",
                    "done": True,
                }
            ]
        },
    )
    assert r.status_code == 200, r.text

    hoy = (await client.get(f"/api/v1/sessions/{s1['id']}", headers=gente["aa"])).json()
    set0 = hoy["exercises"][0]["sets"][0]
    assert (set0["loggedLoadNote"], set0["loggedWeightKg"]) == ("banda verde", None)

    await client.post(f"/api/v1/sessions/{s1['id']}/complete", headers=gente["aa"])
    s2 = (await _sesion(client, gente, meso["id"], semana=2)).json()
    historial = (
        await client.get(
            f"/api/v1/sessions/{s2['id']}/exercises/{s2['exercises'][0]['id']}/history",
            headers=gente["aa"],
        )
    ).json()
    assert historial[0]["sets"][0]["loadNote"] == "banda verde"

    # Cuenta como serie hecha, pero sin peso no suma tonelaje ni fuerza.
    p = (
        await client.get(f"/api/v1/athletes/{gente['athleteId']}/progress", headers=gente["aa"])
    ).json()
    assert p["weeks"][-1]["hardSets"] >= 1
    assert p["exercises"] == []
