"""whatsapp delivery status

Revision ID: f3a1c9b2d7e4
Revises: 9d1b022b4dff
Create Date: 2026-12-27 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = 'f3a1c9b2d7e4'
down_revision: Union[str, None] = '9d1b022b4dff'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('whatsapp_messages', sa.Column('wa_message_id', sa.String(length=64), nullable=True))
    op.add_column('whatsapp_messages', sa.Column('delivery_status', sa.String(length=16), nullable=True))
    op.create_index(
        'ix_whatsapp_messages_connection_wa_message_id',
        'whatsapp_messages',
        ['connection_id', 'wa_message_id'],
    )
    op.execute("UPDATE whatsapp_messages SET delivery_status = 'sent' WHERE is_from_me = true")


def downgrade() -> None:
    op.drop_index('ix_whatsapp_messages_connection_wa_message_id', table_name='whatsapp_messages')
    op.drop_column('whatsapp_messages', 'delivery_status')
    op.drop_column('whatsapp_messages', 'wa_message_id')
