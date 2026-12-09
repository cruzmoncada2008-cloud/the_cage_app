"""Actividades fuera del gym y lo que gastan.

kcal = MET x kg x horas. Los MET son los del Compendio de Actividades Físicas
para adultos (Ainsworth y col.), redondeados: son datos publicados, no código
de nadie. La lista es corta a propósito: lo que de verdad hace un atleta de
fuerza en Nicaragua fuera de sus sesiones. Lo raro se apunta con la más
parecida.

El entreno del gym NO va aquí: ya se suma solo en los días con sets (ver
`app/domain/nutrition.py`).
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Activity:
    code: str
    name: str
    met: float


_LIST = [
    Activity("caminar", "Caminar (5 km/h)", 3.5),
    Activity("caminar_rapido", "Caminar rápido (6.5 km/h)", 5.0),
    Activity("senderismo", "Senderismo", 6.0),
    Activity("correr_8", "Correr (8 km/h)", 8.3),
    Activity("correr_10", "Correr (10 km/h)", 9.8),
    Activity("correr_12", "Correr (12 km/h)", 11.0),
    Activity("bici_paseo", "Bicicleta, paseo", 4.0),
    Activity("bici_moderada", "Bicicleta, moderada (20 km/h)", 8.0),
    Activity("bici_estatica", "Bicicleta estática, moderada", 6.8),
    Activity("eliptica", "Elíptica", 5.0),
    Activity("escaladora", "Escaladora", 9.0),
    Activity("remo_maquina", "Remo en máquina", 7.0),
    Activity("cuerda", "Saltar cuerda", 11.8),
    Activity("hiit", "HIIT / circuito intenso", 8.0),
    Activity("natacion", "Natación, ritmo suave", 5.8),
    Activity("natacion_intensa", "Natación, ritmo fuerte", 9.8),
    Activity("futbol", "Fútbol", 7.0),
    Activity("basquet", "Básquetbol", 6.5),
    Activity("beisbol", "Béisbol / softbol", 5.0),
    Activity("voleibol", "Voleibol", 4.0),
    Activity("boxeo", "Boxeo, saco", 5.5),
    Activity("artes_marciales", "Artes marciales", 10.3),
    Activity("baile", "Baile", 5.0),
    Activity("yoga", "Yoga / estiramientos", 2.5),
]

ACTIVITIES: dict[str, Activity] = {a.code: a for a in _LIST}


def activity_kcal(met: float, weight_kg: float, minutes: float) -> int:
    """MET x kg x horas, redondeado."""
    return round(met * weight_kg * minutes / 60)
