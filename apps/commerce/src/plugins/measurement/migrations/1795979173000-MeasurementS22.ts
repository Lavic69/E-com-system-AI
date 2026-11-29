import { MigrationInterface, QueryRunner } from 'typeorm';

// Migration candidate S22. Elle ne dépend que du journal S12 (lecture de s12_inbox et s12_outbox).
export class MeasurementS221795979173000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE s22_order_fact (
        shop_id text NOT NULL, order_id text NOT NULL, channel_id text NOT NULL, market_id text NOT NULL,
        currency text NOT NULL CHECK(currency IN ('EUR', 'USD')),
        placed_at timestamptz NOT NULL, total_minor bigint NOT NULL CHECK(total_minor >= 0),
        source_module text NOT NULL, fixture boolean NOT NULL, event_id text NOT NULL,
        projected_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY(shop_id, order_id)
      );
      CREATE INDEX s22_order_fact_period ON s22_order_fact(shop_id, channel_id, placed_at);
      CREATE TABLE s22_payment_fact (
        shop_id text NOT NULL, payment_id text NOT NULL, order_id text NOT NULL,
        rank smallint NOT NULL CHECK(rank IN (1, 2)),
        amount_minor bigint NOT NULL CHECK(amount_minor >= 0),
        currency text NOT NULL CHECK(currency IN ('EUR', 'USD')),
        source_module text NOT NULL, fixture boolean NOT NULL, event_id text NOT NULL,
        projected_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY(shop_id, payment_id),
        FOREIGN KEY(shop_id, order_id) REFERENCES s22_order_fact(shop_id, order_id) ON DELETE CASCADE
      );
      CREATE INDEX s22_payment_fact_order ON s22_payment_fact(shop_id, order_id);
      CREATE TABLE s22_nav_hit (
        shop_id text NOT NULL, channel_id text NOT NULL, event_key text NOT NULL,
        digest text NOT NULL, market_id text NOT NULL, day date NOT NULL,
        step text NOT NULL CHECK(step IN ('page_view', 'product_view', 'cart_add', 'checkout_start')),
        unit text NOT NULL, received_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY(shop_id, channel_id, event_key)
      );
      CREATE INDEX s22_nav_hit_unit ON s22_nav_hit(shop_id, channel_id, day, unit);
      CREATE TABLE s22_funnel_unit (
        shop_id text NOT NULL, channel_id text NOT NULL, market_id text NOT NULL, day date NOT NULL,
        step text NOT NULL CHECK(step IN ('session', 'product_view', 'cart_add', 'checkout_start')),
        unit text NOT NULL,
        PRIMARY KEY(shop_id, channel_id, day, step, unit)
      );
      CREATE TABLE s22_source_state (
        shop_id text NOT NULL, channel_id text NOT NULL,
        source text NOT NULL CHECK(source IN ('navigation', 'commerce')),
        first_seen_at timestamptz NOT NULL DEFAULT now(), last_seen_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY(shop_id, channel_id, source)
      );
      CREATE TABLE s22_anomaly (
        id bigserial PRIMARY KEY, shop_id text NOT NULL, channel_id text,
        source text NOT NULL CHECK(source IN ('navigation', 'commerce')),
        kind text NOT NULL, ref text NOT NULL, day date, detail jsonb NOT NULL DEFAULT '{}',
        detected_at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz,
        UNIQUE(shop_id, kind, ref)
      );
      CREATE INDEX s22_anomaly_open ON s22_anomaly(shop_id, source) WHERE resolved_at IS NULL;
    `);
  }
  async down(q: QueryRunner): Promise<void> {
    await q.query(
      'DROP TABLE s22_anomaly, s22_source_state, s22_funnel_unit, s22_nav_hit, s22_payment_fact, s22_order_fact',
    );
  }
}
