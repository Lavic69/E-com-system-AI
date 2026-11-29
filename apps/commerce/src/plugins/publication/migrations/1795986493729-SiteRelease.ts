import {MigrationInterface, QueryRunner} from "typeorm";

/** Candidate migration S21c (generated on the G1 + SiteEntries schema, then immutability triggers added); the integrator orders it. */
export class SiteRelease1795986493729 implements MigrationInterface {

   public async up(queryRunner: QueryRunner): Promise<any> {
        await queryRunner.query(`CREATE TABLE "site_artifact" ("createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), "digest" character varying NOT NULL, "selectionDigest" character varying NOT NULL, "themeVersion" character varying NOT NULL, "manifest" text NOT NULL, "routeCount" integer NOT NULL, "verificationRefs" jsonb NOT NULL, "builtBy" character varying NOT NULL, "id" SERIAL NOT NULL, "channelId" integer NOT NULL, CONSTRAINT "site_artifact_channelId_digest_key" UNIQUE ("channelId", "digest"), CONSTRAINT "PK_3c289c013f771837b3756c926b3" PRIMARY KEY ("id"))`, undefined);
        await queryRunner.query(`CREATE TABLE "site_publication" ("createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), "revision" integer NOT NULL, "kind" character varying NOT NULL, "previousPublicationId" integer, "restoresPublicationId" integer, "actorId" character varying NOT NULL, "publishedAt" TIMESTAMP WITH TIME ZONE NOT NULL, "document" jsonb NOT NULL, "evidence" jsonb NOT NULL, "id" SERIAL NOT NULL, "channelId" integer NOT NULL, "artifactId" integer NOT NULL, CONSTRAINT "site_publication_channelId_revision_key" UNIQUE ("channelId", "revision"), CONSTRAINT "site_publication_revision_check" CHECK ("revision" > 0), CONSTRAINT "site_publication_kind_check" CHECK ("kind" IN ('publish','rollback')), CONSTRAINT "PK_88a2d1e33c9d3f5058ea745ec9f" PRIMARY KEY ("id"))`, undefined);
        await queryRunner.query(`CREATE TABLE "site_publication_pointer" ("createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), "revision" integer NOT NULL DEFAULT '0', "fencingToken" integer NOT NULL DEFAULT '0', "leaseHolder" character varying, "acquiredAt" TIMESTAMP WITH TIME ZONE, "expiresAt" TIMESTAMP WITH TIME ZONE, "id" SERIAL NOT NULL, "channelId" integer NOT NULL, "publicationId" integer, CONSTRAINT "site_publication_pointer_channelId_key" UNIQUE ("channelId"), CONSTRAINT "site_publication_pointer_state_check" CHECK (("revision" = 0 AND "publicationId" IS NULL) OR ("revision" > 0 AND "publicationId" IS NOT NULL)), CONSTRAINT "site_publication_pointer_revision_check" CHECK ("revision" >= 0), CONSTRAINT "PK_aa5d8e5d214a8e1de4026c9c57b" PRIMARY KEY ("id"))`, undefined);
        await queryRunner.query(`CREATE TABLE "site_publication_lease_event" ("createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), "kind" character varying NOT NULL, "fencingToken" integer NOT NULL, "actorId" character varying NOT NULL, "id" SERIAL NOT NULL, "channelId" integer NOT NULL, CONSTRAINT "PK_8bc558d24b7398c948490bfd523" PRIMARY KEY ("id"))`, undefined);
        await queryRunner.query(`ALTER TABLE "site_artifact" ADD CONSTRAINT "FK_16771b6132df3550da8182ef21c" FOREIGN KEY ("channelId") REFERENCES "channel"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`, undefined);
        await queryRunner.query(`ALTER TABLE "site_publication" ADD CONSTRAINT "FK_1b977a371d980ec7877eb8db5a5" FOREIGN KEY ("channelId") REFERENCES "channel"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`, undefined);
        await queryRunner.query(`ALTER TABLE "site_publication" ADD CONSTRAINT "FK_926328d304a738f28a39be49d6b" FOREIGN KEY ("artifactId") REFERENCES "site_artifact"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`, undefined);
        await queryRunner.query(`ALTER TABLE "site_publication_pointer" ADD CONSTRAINT "FK_c697e8518e78fc8eea10d8a7380" FOREIGN KEY ("channelId") REFERENCES "channel"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`, undefined);
        await queryRunner.query(`ALTER TABLE "site_publication_pointer" ADD CONSTRAINT "FK_f3af77675ebd0d5e784c85de02a" FOREIGN KEY ("publicationId") REFERENCES "site_publication"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`, undefined);
        await queryRunner.query(`ALTER TABLE "site_publication_lease_event" ADD CONSTRAINT "FK_a6716f00c6d3590967061ca6c9e" FOREIGN KEY ("channelId") REFERENCES "channel"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`, undefined);
        await queryRunner.query(`CREATE FUNCTION site_release_reject_change() RETURNS trigger AS $$
          BEGIN RAISE EXCEPTION 'Site artifacts, publications and their lease events are immutable'; END; $$ LANGUAGE plpgsql`, undefined);
        await queryRunner.query(`CREATE TRIGGER site_artifact_immutable BEFORE UPDATE OR DELETE ON "site_artifact" FOR EACH ROW EXECUTE FUNCTION site_release_reject_change()`, undefined);
        await queryRunner.query(`CREATE TRIGGER site_publication_immutable BEFORE UPDATE OR DELETE ON "site_publication" FOR EACH ROW EXECUTE FUNCTION site_release_reject_change()`, undefined);
        await queryRunner.query(`CREATE TRIGGER site_publication_lease_event_immutable BEFORE UPDATE OR DELETE ON "site_publication_lease_event" FOR EACH ROW EXECUTE FUNCTION site_release_reject_change()`, undefined);
   }

   public async down(queryRunner: QueryRunner): Promise<any> {
        await queryRunner.query(`DROP TRIGGER "site_publication_lease_event_immutable" ON "site_publication_lease_event"`, undefined);
        await queryRunner.query(`DROP TRIGGER "site_publication_immutable" ON "site_publication"`, undefined);
        await queryRunner.query(`DROP TRIGGER "site_artifact_immutable" ON "site_artifact"`, undefined);
        await queryRunner.query(`ALTER TABLE "site_publication_lease_event" DROP CONSTRAINT "FK_a6716f00c6d3590967061ca6c9e"`, undefined);
        await queryRunner.query(`ALTER TABLE "site_publication_pointer" DROP CONSTRAINT "FK_f3af77675ebd0d5e784c85de02a"`, undefined);
        await queryRunner.query(`ALTER TABLE "site_publication_pointer" DROP CONSTRAINT "FK_c697e8518e78fc8eea10d8a7380"`, undefined);
        await queryRunner.query(`ALTER TABLE "site_publication" DROP CONSTRAINT "FK_926328d304a738f28a39be49d6b"`, undefined);
        await queryRunner.query(`ALTER TABLE "site_publication" DROP CONSTRAINT "FK_1b977a371d980ec7877eb8db5a5"`, undefined);
        await queryRunner.query(`ALTER TABLE "site_artifact" DROP CONSTRAINT "FK_16771b6132df3550da8182ef21c"`, undefined);
        await queryRunner.query(`DROP TABLE "site_publication_lease_event"`, undefined);
        await queryRunner.query(`DROP TABLE "site_publication_pointer"`, undefined);
        await queryRunner.query(`DROP TABLE "site_publication"`, undefined);
        await queryRunner.query(`DROP TABLE "site_artifact"`, undefined);
        await queryRunner.query(`DROP FUNCTION site_release_reject_change()`, undefined);
   }

}
