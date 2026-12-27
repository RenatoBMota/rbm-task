"""email smtp encryption mode

Revision ID: e1a2b3c4d5f6
Revises: d4f8b1c6e9a3
Create Date: 2026-12-27 04:00:00.000000

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "e1a2b3c4d5f6"
down_revision: Union[str, None] = "d4f8b1c6e9a3"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "email_accounts",
        sa.Column("smtp_encryption", sa.String(length=16), nullable=False, server_default="starttls"),
    )
    op.execute(
        "UPDATE email_accounts SET smtp_encryption = CASE WHEN smtp_use_tls THEN 'starttls' ELSE 'none' END"
    )
    op.drop_column("email_accounts", "smtp_use_tls")


def downgrade() -> None:
    op.add_column(
        "email_accounts",
        sa.Column("smtp_use_tls", sa.Boolean(), nullable=False, server_default=sa.true()),
    )
    op.execute("UPDATE email_accounts SET smtp_use_tls = (smtp_encryption != 'none')")
    op.drop_column("email_accounts", "smtp_encryption")
