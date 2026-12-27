"""whatsapp message media

Revision ID: d4f8b1c6e9a3
Revises: a7c4e9f1b3d2
Create Date: 2026-12-27 02:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = 'd4f8b1c6e9a3'
down_revision: Union[str, None] = 'a7c4e9f1b3d2'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('whatsapp_messages', sa.Column('media_type', sa.String(length=16), nullable=True))
    op.add_column('whatsapp_messages', sa.Column('media_object_key', sa.String(length=255), nullable=True))
    op.add_column('whatsapp_messages', sa.Column('media_mime_type', sa.String(length=128), nullable=True))
    op.add_column('whatsapp_messages', sa.Column('media_filename', sa.String(length=255), nullable=True))


def downgrade() -> None:
    op.drop_column('whatsapp_messages', 'media_filename')
    op.drop_column('whatsapp_messages', 'media_mime_type')
    op.drop_column('whatsapp_messages', 'media_object_key')
    op.drop_column('whatsapp_messages', 'media_type')
