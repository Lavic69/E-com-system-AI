import {MigrationInterface, QueryRunner} from "typeorm";

/** Candidate migration S21b (generated on the G1 schema, then immutability triggers added); the integrator orders it. */
export class SiteEntries1795982392540 implements MigrationInterface {

   public async up(queryRunner: QueryRunner): Promise<any> {
        await queryRunner.query(`CREATE TABLE "site_entry" ("createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), "kind" character varying NOT NULL, "handle" character varying NOT NULL, "title" character varying NOT NULL, "revision" integer NOT NULL DEFAULT '1', "headVersion" integer NOT NULL DEFAULT '1', "fencingToken" integer NOT NULL DEFAULT '0', "leaseHolder" character varying, "acquiredAt" TIMESTAMP WITH TIME ZONE, "expiresAt" TIMESTAMP WITH TIME ZONE, "id" SERIAL NOT NULL, "channelId" integer NOT NULL, CONSTRAINT "site_entry_channelId_kind_handle_key" UNIQUE ("channelId", "kind", "handle"), CONSTRAINT "site_entry_fencingToken_check" CHECK ("fencingToken" >= 0), CONSTRAINT "site_entry_headVersion_check" CHECK ("headVersion" > 0), CONSTRAINT "site_entry_revision_check" CHECK ("revision" > 0), CONSTRAINT "site_entry_kind_check" CHECK ("kind" IN ('navigation','article','media','theme')), CONSTRAINT "PK_1d38275be8d18a73e46f61b5b75" PRIMARY KEY ("id"))`, undefined);
        await queryRunner.query(`CREATE TABLE "site_entry_version" ("createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), "version" integer NOT NULL, "parentVersion" integer, "state" character varying NOT NULL, "document" jsonb NOT NULL, "contentDigest" character varying NOT NULL, "schema" character varying NOT NULL, "validatedAt" TIMESTAMP WITH TIME ZONE, "warnings" jsonb NOT NULL, "authorId" character varying NOT NULL, "id" SERIAL NOT NULL, "entryId" integer NOT NULL, CONSTRAINT "site_entry_version_entryId_version_key" UNIQUE ("entryId", "version"), CONSTRAINT "site_entry_version_validated_check" CHECK (("state" = 'draft' AND "validatedAt" IS NULL) OR ("state" = 'validated' AND "validatedAt" IS NOT NULL)), CONSTRAINT "site_entry_version_parent_check" CHECK (("version" = 1 AND "parentVersion" IS NULL) OR ("version" > 1 AND "parentVersion" = "version" - 1)), CONSTRAINT "site_entry_version_state_check" CHECK ("state" IN ('draft','validated')), CONSTRAINT "site_entry_version_version_check" CHECK ("version" > 0), CONSTRAINT "PK_6fb4a7da69823b2ed76322940f8" PRIMARY KEY ("id"))`, undefined);
        await queryRunner.query(`CREATE TABLE "site_lease_event" ("createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), "kind" character varying NOT NULL, "fencingToken" integer NOT NULL, "actorId" character varying NOT NULL, "id" SERIAL NOT NULL, "entryId" integer NOT NULL, CONSTRAINT "PK_5cbeaa5763e7c851459fa5a234b" PRIMARY KEY ("id"))`, undefined);
        await queryRunner.query(`ALTER TABLE "site_entry" ADD CONSTRAINT "FK_02107c3a6a6cd1f28c5090cf6dd" FOREIGN KEY ("channelId") REFERENCES "channel"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`, undefined);
        await queryRunner.query(`ALTER TABLE "site_entry_version" ADD CONSTRAINT "FK_c41722d48629d95324f20392675" FOREIGN KEY ("entryId") REFERENCES "site_entry"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`, undefined);
        await queryRunner.query(`ALTER TABLE "site_entry_version" ADD CONSTRAINT "site_entry_version_parent_fkey" FOREIGN KEY ("entryId", "parentVersion") REFERENCES "site_entry_version"("entryId","version") ON DELETE NO ACTION ON UPDATE NO ACTION`, undefined);
        await queryRunner.query(`ALTER TABLE "site_lease_event" ADD CONSTRAINT "FK_d3b9fad167c4ba7be0379fa64cb" FOREIGN KEY ("entryId") REFERENCES "site_entry"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`, undefined);
        await queryRunner.query(`CREATE FUNCTION site_reject_version_change() RETURNS trigger AS $$
          BEGIN RAISE EXCEPTION 'Site versions and lease events are immutable'; END; $$ LANGUAGE plpgsql`, undefined);
        await queryRunner.query(`CREATE TRIGGER site_entry_version_immutable BEFORE UPDATE OR DELETE ON "site_entry_version" FOR EACH ROW EXECUTE FUNCTION site_reject_version_change()`, undefined);
        await queryRunner.query(`CREATE TRIGGER site_lease_event_immutable BEFORE UPDATE OR DELETE ON "site_lease_event" FOR EACH ROW EXECUTE FUNCTION site_reject_version_change()`, undefined);
   }

   public async down(queryRunner: QueryRunner): Promise<any> {
        await queryRunner.query(`DROP TRIGGER "site_lease_event_immutable" ON "site_lease_event"`, undefined);
        await queryRunner.query(`DROP TRIGGER "site_entry_version_immutable" ON "site_entry_version"`, undefined);
        await queryRunner.query(`ALTER TABLE "site_lease_event" DROP CONSTRAINT "FK_d3b9fad167c4ba7be0379fa64cb"`, undefined);
        await queryRunner.query(`ALTER TABLE "site_entry_version" DROP CONSTRAINT "site_entry_version_parent_fkey"`, undefined);
        await queryRunner.query(`ALTER TABLE "site_entry_version" DROP CONSTRAINT "FK_c41722d48629d95324f20392675"`, undefined);
        await queryRunner.query(`ALTER TABLE "site_entry" DROP CONSTRAINT "FK_02107c3a6a6cd1f28c5090cf6dd"`, undefined);
        await queryRunner.query(`DROP TABLE "site_lease_event"`, undefined);
        await queryRunner.query(`DROP TABLE "site_entry_version"`, undefined);
        await queryRunner.query(`DROP TABLE "site_entry"`, undefined);
        await queryRunner.query(`DROP FUNCTION site_reject_version_change()`, undefined);
   }

}
