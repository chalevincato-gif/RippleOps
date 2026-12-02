"""store retail imports and daily sales"""

from alembic import op
import sqlalchemy as sa


revision = '0002'
down_revision = '0001'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table('import_runs',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('source_url', sa.String(length=255), nullable=False),
        sa.Column('sha256', sa.String(length=64), nullable=False),
        sa.Column('status', sa.String(length=16), nullable=False),
        sa.Column('started_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('finished_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('quality', sa.JSON(), nullable=True),
        sa.Column('error', sa.Text(), nullable=True),
        sa.CheckConstraint("status IN ('running', 'completed', 'failed')", name='ck_import_status'),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index('uq_import_current', 'import_runs', ['source_url'], unique=True, postgresql_where=sa.text("status IN ('running', 'completed')"), sqlite_where=sa.text("status IN ('running', 'completed')"))
    op.create_table('products',
        sa.Column('stock_code', sa.String(length=64), nullable=False),
        sa.Column('description', sa.Text(), nullable=True),
        sa.PrimaryKeyConstraint('stock_code')
    )
    op.create_table('daily_product_sales',
        sa.Column('product_code', sa.String(length=64), nullable=False),
        sa.Column('day', sa.Date(), nullable=False),
        sa.Column('gross_units', sa.BigInteger(), nullable=False),
        sa.Column('returned_units', sa.BigInteger(), nullable=False),
        sa.Column('gross_revenue', sa.Numeric(precision=24, scale=4), nullable=False),
        sa.Column('returned_value', sa.Numeric(precision=24, scale=4), nullable=False),
        sa.Column('sale_lines', sa.Integer(), nullable=False),
        sa.Column('return_lines', sa.Integer(), nullable=False),
        sa.Column('cancelled_lines', sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(['product_code'], ['products.stock_code'], ),
        sa.PrimaryKeyConstraint('product_code', 'day')
    )
    op.create_index('ix_daily_product_sales_day', 'daily_product_sales', ['day'], unique=False)
    op.create_table('sales_transactions',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('import_run_id', sa.Integer(), nullable=False),
        sa.Column('sheet', sa.String(length=64), nullable=False),
        sa.Column('row_number', sa.Integer(), nullable=False),
        sa.Column('invoice', sa.Text(), nullable=True),
        sa.Column('product_code', sa.String(length=64), nullable=True),
        sa.Column('description', sa.Text(), nullable=True),
        sa.Column('invoice_date', sa.DateTime(), nullable=True),
        sa.Column('quantity', sa.Integer(), nullable=True),
        sa.Column('unit_price', sa.Numeric(precision=18, scale=4), nullable=True),
        sa.Column('kind', sa.String(length=16), nullable=False),
        sa.Column('is_duplicate', sa.Boolean(), nullable=False),
        sa.Column('issues', sa.JSON(), nullable=False),
        sa.CheckConstraint("kind IN ('sale', 'return', 'cancelled', 'invalid')", name='ck_transaction_kind'),
        sa.ForeignKeyConstraint(['import_run_id'], ['import_runs.id'], ),
        sa.ForeignKeyConstraint(['product_code'], ['products.stock_code'], ),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('import_run_id', 'sheet', 'row_number', name='uq_transaction_source_row')
    )
    op.create_index('ix_transaction_date_invoice', 'sales_transactions', ['invoice_date', 'invoice'], unique=False)
    op.create_index('ix_transaction_product_date', 'sales_transactions', ['product_code', 'invoice_date'], unique=False)


def downgrade() -> None:
    op.drop_index('ix_transaction_product_date', table_name='sales_transactions')
    op.drop_index('ix_transaction_date_invoice', table_name='sales_transactions')
    op.drop_table('sales_transactions')
    op.drop_index('ix_daily_product_sales_day', table_name='daily_product_sales')
    op.drop_table('daily_product_sales')
    op.drop_table('products')
    op.drop_index('uq_import_current', table_name='import_runs', postgresql_where=sa.text("status IN ('running', 'completed')"), sqlite_where=sa.text("status IN ('running', 'completed')"))
    op.drop_table('import_runs')
