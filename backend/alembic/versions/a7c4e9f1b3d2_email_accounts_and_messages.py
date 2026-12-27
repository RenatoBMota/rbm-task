"""email accounts and messages

Revision ID: a7c4e9f1b3d2
Revises: f3a1c9b2d7e4
Create Date: 2026-12-27 00:30:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = 'a7c4e9f1b3d2'
down_revision: Union[str, None] = 'f3a1c9b2d7e4'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Pass the Enum straight into create_table (don't pre-create it) - the
    # table's own DDL creates the Postgres type itself; pre-creating it
    # separately makes create_table try to create it a second time in the
    # same transaction and fail with "type already exists".
    email_account_status = sa.Enum('disconnected', 'connected', 'error', name='emailaccountstatus')

    op.create_table(
        'email_accounts',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id'), nullable=False, unique=True),
        sa.Column('imap_host', sa.String(length=255), nullable=False),
        sa.Column('imap_port', sa.Integer(), nullable=False, server_default='993'),
        sa.Column('imap_use_ssl', sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column('smtp_host', sa.String(length=255), nullable=False),
        sa.Column('smtp_port', sa.Integer(), nullable=False, server_default='587'),
        sa.Column('smtp_use_tls', sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column('username', sa.String(length=255), nullable=False),
        sa.Column('password_encrypted', sa.Text(), nullable=False),
        sa.Column('display_name', sa.String(length=255), nullable=True),
        sa.Column('status', email_account_status, nullable=False, server_default='disconnected'),
        sa.Column('last_error', sa.Text(), nullable=True),
        sa.Column('last_synced_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('last_uid', sa.Integer(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
    )

    op.create_table(
        'email_messages',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('account_id', sa.Integer(), sa.ForeignKey('email_accounts.id', ondelete='CASCADE'), nullable=False),
        sa.Column('uid', sa.Integer(), nullable=False),
        sa.Column('from_name', sa.String(length=255), nullable=True),
        sa.Column('from_address', sa.String(length=255), nullable=False),
        sa.Column('subject', sa.String(length=998), nullable=False),
        sa.Column('snippet', sa.Text(), nullable=False),
        sa.Column('received_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('is_read', sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column('is_processed', sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint('account_id', 'uid', name='uq_email_messages_account_uid'),
    )
    op.create_index('ix_email_messages_account_id', 'email_messages', ['account_id'])


def downgrade() -> None:
    op.drop_index('ix_email_messages_account_id', table_name='email_messages')
    op.drop_table('email_messages')
    op.drop_table('email_accounts')
    sa.Enum(name='emailaccountstatus').drop(op.get_bind(), checkfirst=True)
