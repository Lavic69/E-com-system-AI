import {MigrationInterface, QueryRunner} from "typeorm";

/** Candidate migration S21e (generated on the G1 + S21 schema, then immutability triggers added); the integrator orders it. */
export class ThemeCode1795989360855 implements MigrationInterface {

   public async up(queryRunner: QueryRunner): Promise<any> {
        await queryRunner.query(`CREATE TABLE "theme_code_proposal" ("createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), "title" character varying NOT NULL, "revision" integer NOT NULL DEFAULT '1', "headVersion" integer NOT NULL DEFAULT '1', "createdBy" character varying NOT NULL, "id" SERIAL NOT NULL, "channelId" integer NOT NULL, CONSTRAINT "theme_code_proposal_headVersion_check" CHECK ("headVersion" > 0), CONSTRAINT "theme_code_proposal_revision_check" CHECK ("revision" > 0), CONSTRAINT "PK_bd4000906350fe58215d1633c61" PRIMARY KEY ("id"))`, undefined);
        await queryRunner.query(`CREATE TABLE "theme_code_version" ("createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), "version" integer NOT NULL, "files" jsonb NOT NULL, "sourceDigest" character varying NOT NULL, "authorId" character varying NOT NULL, "id" SERIAL NOT NULL, "proposalId" integer NOT NULL, CONSTRAINT "theme_code_version_proposalId_version_key" UNIQUE ("proposalId", "version"), CONSTRAINT "theme_code_version_version_check" CHECK ("version" > 0), CONSTRAINT "PK_de020fca6e8cc3aac2ac9c3cbb2" PRIMARY KEY ("id"))`, undefined);
        await queryRunner.query(`CREATE TABLE "theme_code_build" ("createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), "version" integer NOT NULL, "sourceDigest" character varying NOT NULL, "status" character varying NOT NULL, "message" text NOT NULL, "bundle" text, "bundleDigest" character varying, "report" jsonb NOT NULL, "builtBy" character varying NOT NULL, "id" SERIAL NOT NULL, "channelId" integer NOT NULL, "proposalId" integer NOT NULL, CONSTRAINT "theme_code_build_bundle_check" CHECK (("status" = 'built' AND "bundle" IS NOT NULL AND "bundleDigest" IS NOT NULL) OR ("status" <> 'built' AND "bundle" IS NULL AND "bundleDigest" IS NULL)), CONSTRAINT "PK_97db18377bf6f8875d938b5661d" PRIMARY KEY ("id"))`, undefined);
        await queryRunner.query(`CREATE TABLE "theme_code_decision" ("createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), "kind" character varying NOT NULL, "sourceDigest" character varying, "bundleDigest" character varying, "actorId" character varying NOT NULL, "id" SERIAL NOT NULL, "channelId" integer NOT NULL, "buildId" integer, CONSTRAINT "theme_code_decision_kind_check" CHECK (("kind" = 'approved' AND "buildId" IS NOT NULL) OR ("kind" = 'withdrawn' AND "buildId" IS NULL)), CONSTRAINT "PK_aef11646fe02e3f0b73f2f28eed" PRIMARY KEY ("id"))`, undefined);
        await queryRunner.query(`ALTER TABLE "theme_code_proposal" ADD CONSTRAINT "FK_b1d303dd0851885445ca2e27e32" FOREIGN KEY ("channelId") REFERENCES "channel"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`, undefined);
        await queryRunner.query(`ALTER TABLE "theme_code_version" ADD CONSTRAINT "FK_50efc2ddb1016cf3efcab2a971c" FOREIGN KEY ("proposalId") REFERENCES "theme_code_proposal"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`, undefined);
        await queryRunner.query(`ALTER TABLE "theme_code_build" ADD CONSTRAINT "FK_5b699f5492f7bf52ee5bcf5bb35" FOREIGN KEY ("channelId") REFERENCES "channel"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`, undefined);
        await queryRunner.query(`ALTER TABLE "theme_code_build" ADD CONSTRAINT "FK_9a5bfce247a3cdeaefb3fa4b1d9" FOREIGN KEY ("proposalId") REFERENCES "theme_code_proposal"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`, undefined);
        await queryRunner.query(`ALTER TABLE "theme_code_decision" ADD CONSTRAINT "FK_3af8027f5b80769800bf896e112" FOREIGN KEY ("channelId") REFERENCES "channel"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`, undefined);
        await queryRunner.query(`ALTER TABLE "theme_code_decision" ADD CONSTRAINT "FK_42c88fd66fc184cc7f603822507" FOREIGN KEY ("buildId") REFERENCES "theme_code_build"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`, undefined);
        await queryRunner.query(`CREATE FUNCTION theme_code_reject_change() RETURNS trigger AS $$
          BEGIN RAISE EXCEPTION 'Theme code versions, builds and decisions are immutable'; END; $$ LANGUAGE plpgsql`, undefined);
        await queryRunner.query(`CREATE TRIGGER theme_code_version_immutable BEFORE UPDATE OR DELETE ON "theme_code_version" FOR EACH ROW EXECUTE FUNCTION theme_code_reject_change()`, undefined);
        await queryRunner.query(`CREATE TRIGGER theme_code_build_immutable BEFORE UPDATE OR DELETE ON "theme_code_build" FOR EACH ROW EXECUTE FUNCTION theme_code_reject_change()`, undefined);
        await queryRunner.query(`CREATE TRIGGER theme_code_decision_immutable BEFORE UPDATE OR DELETE ON "theme_code_decision" FOR EACH ROW EXECUTE FUNCTION theme_code_reject_change()`, undefined);
   }

   public async down(queryRunner: QueryRunner): Promise<any> {
        await queryRunner.query(`DROP TRIGGER "theme_code_decision_immutable" ON "theme_code_decision"`, undefined);
        await queryRunner.query(`DROP TRIGGER "theme_code_build_immutable" ON "theme_code_build"`, undefined);
        await queryRunner.query(`DROP TRIGGER "theme_code_version_immutable" ON "theme_code_version"`, undefined);
        await queryRunner.query(`ALTER TABLE "theme_code_decision" DROP CONSTRAINT "FK_42c88fd66fc184cc7f603822507"`, undefined);
        await queryRunner.query(`ALTER TABLE "theme_code_decision" DROP CONSTRAINT "FK_3af8027f5b80769800bf896e112"`, undefined);
        await queryRunner.query(`ALTER TABLE "theme_code_build" DROP CONSTRAINT "FK_9a5bfce247a3cdeaefb3fa4b1d9"`, undefined);
        await queryRunner.query(`ALTER TABLE "theme_code_build" DROP CONSTRAINT "FK_5b699f5492f7bf52ee5bcf5bb35"`, undefined);
        await queryRunner.query(`ALTER TABLE "theme_code_version" DROP CONSTRAINT "FK_50efc2ddb1016cf3efcab2a971c"`, undefined);
        await queryRunner.query(`ALTER TABLE "theme_code_proposal" DROP CONSTRAINT "FK_b1d303dd0851885445ca2e27e32"`, undefined);
        await queryRunner.query(`DROP TABLE "theme_code_decision"`, undefined);
        await queryRunner.query(`DROP TABLE "theme_code_build"`, undefined);
        await queryRunner.query(`DROP TABLE "theme_code_version"`, undefined);
        await queryRunner.query(`DROP TABLE "theme_code_proposal"`, undefined);
        await queryRunner.query(`DROP FUNCTION theme_code_reject_change()`, undefined);
   }

}
