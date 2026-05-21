import { MigrationInterface, QueryRunner } from 'typeorm';

export class PreventBookingOverlap1760000000000 implements MigrationInterface {
  name = 'PreventBookingOverlap1760000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('CREATE EXTENSION IF NOT EXISTS btree_gist');
    await queryRunner.query(`
      ALTER TABLE booking_items
      ADD CONSTRAINT "EX_booking_item_no_active_overlap"
      EXCLUDE USING gist (
        court_id WITH =,
        tsrange(
          (booking_date + start_time),
          (booking_date + end_time),
          '[)'
        ) WITH &&
      )
      WHERE (cancelled_at IS NULL)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE booking_items
      DROP CONSTRAINT IF EXISTS "EX_booking_item_no_active_overlap"
    `);
  }
}
