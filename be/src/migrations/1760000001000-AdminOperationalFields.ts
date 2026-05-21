import { MigrationInterface, QueryRunner } from 'typeorm';

export class AdminOperationalFields1760000001000 implements MigrationInterface {
  name = 'AdminOperationalFields1760000001000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE users
      ADD COLUMN IF NOT EXISTS blocked_at timestamp
    `);
    await queryRunner.query(`
      ALTER TABLE courts
      ADD COLUMN IF NOT EXISTS image_url varchar(500)
    `);
    await queryRunner.query(`
      ALTER TABLE courts
      ADD COLUMN IF NOT EXISTS opening_time time NOT NULL DEFAULT '06:00:00'
    `);
    await queryRunner.query(`
      ALTER TABLE courts
      ADD COLUMN IF NOT EXISTS closing_time time NOT NULL DEFAULT '22:30:00'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE courts DROP COLUMN IF EXISTS closing_time');
    await queryRunner.query('ALTER TABLE courts DROP COLUMN IF EXISTS opening_time');
    await queryRunner.query('ALTER TABLE courts DROP COLUMN IF EXISTS image_url');
    await queryRunner.query('ALTER TABLE users DROP COLUMN IF EXISTS blocked_at');
  }
}
