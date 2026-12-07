"""variantes de los basicos: curva de reps, "variante de" y ratio

El 1RM estimado deja Epley por la tabla RPE (POLICY_VERSION 2026.12), y cada
ejercicio del catalogo lleva su curva: una variante con pausa larga o tempo no
reparte las reps igual que el movimiento de competicion. Default 1: todo
ejercicio que ya existe sigue con la curva de competicion.

`variant_of_id` + `variant_ratio` traducen el e1RM de una variante a su
equivalente en competicion. Los dos NULL: nada cambia hasta que el coach los
rellene (o `scripts.seed_exercises` enlace las variantes del sistema).

Revision ID: e7c9a1b3d5f8
Revises: d3b5f7a9c2e6
Create Date: 2026-12-06
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "e7c9a1b3d5f8"
down_revision: str | None = "d3b5f7a9c2e6"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("exercise_catalog") as batch_op:
        batch_op.add_column(
            sa.Column("rep_curve", sa.Float(), nullable=False, server_default="1")
        )
        batch_op.add_column(sa.Column("variant_of_id", sa.Uuid(), nullable=True))
        batch_op.add_column(sa.Column("variant_ratio", sa.Float(), nullable=True))
        batch_op.create_foreign_key(
            "fk_exercise_catalog_variant_of_id_exercise_catalog",
            "exercise_catalog",
            ["variant_of_id"],
            ["id"],
            ondelete="SET NULL",
        )
        batch_op.create_check_constraint("curva_valida", "rep_curve >= 0.5 AND rep_curve <= 2")
        batch_op.create_check_constraint(
            "ratio_valido",
            "variant_ratio IS NULL OR (variant_ratio >= 0.5 AND variant_ratio <= 1.5)",
        )
        batch_op.create_check_constraint(
            "variante_de_otro", "variant_of_id IS NULL OR variant_of_id <> id"
        )


def downgrade() -> None:
    with op.batch_alter_table("exercise_catalog") as batch_op:
        batch_op.drop_constraint("variante_de_otro", type_="check")
        batch_op.drop_constraint("ratio_valido", type_="check")
        batch_op.drop_constraint("curva_valida", type_="check")
        batch_op.drop_constraint(
            "fk_exercise_catalog_variant_of_id_exercise_catalog", type_="foreignkey"
        )
        batch_op.drop_column("variant_ratio")
        batch_op.drop_column("variant_of_id")
        batch_op.drop_column("rep_curve")
