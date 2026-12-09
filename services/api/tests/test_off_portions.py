"""Las porciones de un producto de Open Food Facts: que digan la unidad de
verdad (rebanada, galleta, taza), no solo "1 porción"."""

from __future__ import annotations

from app.services.off import portions_for


def test_la_unidad_que_dice_la_etiqueta() -> None:
    assert portions_for({"serving_size": "2 slices (28 g)"}, "Pan") == [
        ("1 rebanada", 14.0),
        ("2 rebanadas", 28.0),
    ]
    assert portions_for({"serving_size": "3 galletas 27 g"}, "Marías") == [
        ("1 galleta", 9.0),
        ("3 galletas", 27.0),
    ]
    assert portions_for({"serving_size": "0.25 cup (30 g)"}, "Avena") == [("1 taza", 120.0)]
    assert portions_for({"serving_size": "1 tbsp (15 ml)"}, "Salsa") == [("1 cucharada", 15.0)]


def test_el_jamon_va_por_rebanada_aunque_la_etiqueta_diga_100_g() -> None:
    jamon = {
        "serving_size": "100 g",
        "serving_quantity": 100,
        "product_quantity": 250,
        "product_quantity_unit": "g",
    }
    assert portions_for(jamon, "Jamón de Pechuga de Pavo") == [
        ("1 rebanada", 20.0),
        ("1 paquete (250 g)", 250.0),
    ]


def test_bebida_por_envase_y_generica_solo_si_no_hay_otra() -> None:
    soda = {
        "serving_size": "1 serving (250 ml)",
        "serving_quantity": 250,
        "product_quantity": 600,
        "product_quantity_unit": "ml",
    }
    assert portions_for(soda, "Refresco de uva") == [("1 envase (600 ml)", 600.0)]
    assert portions_for(
        {"serving_size": "1 portion (45 g)", "serving_quantity": 45}, "Barra"
    ) == [("1 porción", 45.0)]
    assert portions_for({}, "Nada") == []


def test_una_fraccion_del_paquete_no_es_una_unidad() -> None:
    p = {"serving_size": "1/5 package (100 g)", "serving_quantity": 100}
    assert portions_for(p, "Lasaña") == [("1 porción", 100.0)]
