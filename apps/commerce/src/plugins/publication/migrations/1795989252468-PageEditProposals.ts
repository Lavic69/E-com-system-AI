import {MigrationInterface, QueryRunner} from "typeorm";

/** Candidate migration S21d (generated on the G1 + S21b + S21c schema, then the freeze trigger added); the integrator orders it. */
export class PageEditProposals1795989252468 implements MigrationInterface {

   public async up(queryRunner: QueryRunner): Promise<any> {
        await queryRunner.query(`CREATE TABLE "page_edit_proposal" ("createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), "sequence" integer NOT NULL, "languageCode" character varying NOT NULL, "instruction" text NOT NULL, "baseRevision" integer NOT NULL, "baseHeadVersion" integer NOT NULL, "baseDigest" character varying NOT NULL, "document" jsonb NOT NULL, "proposedDigest" character varying NOT NULL, "diff" jsonb NOT NULL, "explanation" jsonb NOT NULL, "unrecognized" jsonb NOT NULL, "provider" jsonb NOT NULL, "digest" character varying NOT NULL, "authorId" character varying NOT NULL, "state" character varying NOT NULL DEFAULT 'proposed', "actionId" character varying, "actionState" character varying, "approvalRef" character varying, "approvedBy" character varying, "approvedAt" TIMESTAMP WITH TIME ZONE, "leaseToken" integer, "leaseTaken" boolean NOT NULL DEFAULT false, "appliedVersion" integer, "evidenceRef" character varying, "errorCode" character varying, "settledAt" TIMESTAMP WITH TIME ZONE, "id" SERIAL NOT NULL, "channelId" integer NOT NULL, "pageId" integer NOT NULL, CONSTRAINT "page_edit_proposal_pageId_sequence_key" UNIQUE ("pageId", "sequence"), CONSTRAINT "page_edit_proposal_sequence_check" CHECK ("sequence" > 0), CONSTRAINT "page_edit_proposal_state_check" CHECK ("state" IN ('proposed','approved','applied','refused','superseded')), CONSTRAINT "PK_ec4ce128a898bf14fd5f2ceefe5" PRIMARY KEY ("id"))`, undefined);
        await queryRunner.query(`ALTER TABLE "page_edit_proposal" ADD CONSTRAINT "FK_f440a9c3ed39b2fbe972e42f4f7" FOREIGN KEY ("channelId") REFERENCES "channel"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`, undefined);
        await queryRunner.query(`ALTER TABLE "page_edit_proposal" ADD CONSTRAINT "FK_f0fba789313108e2b90d8cd8656" FOREIGN KEY ("pageId") REFERENCES "content_page"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`, undefined);
        await queryRunner.query(`CREATE FUNCTION page_edit_proposal_guard() RETURNS trigger AS $$
          BEGIN
            IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Page edit proposals are kept'; END IF;
            IF NEW."createdAt" IS DISTINCT FROM OLD."createdAt" OR NEW."channelId" IS DISTINCT FROM OLD."channelId" OR NEW."pageId" IS DISTINCT FROM OLD."pageId" OR NEW."sequence" IS DISTINCT FROM OLD."sequence" OR NEW."languageCode" IS DISTINCT FROM OLD."languageCode" OR NEW."instruction" IS DISTINCT FROM OLD."instruction" OR NEW."baseRevision" IS DISTINCT FROM OLD."baseRevision" OR NEW."baseHeadVersion" IS DISTINCT FROM OLD."baseHeadVersion" OR NEW."baseDigest" IS DISTINCT FROM OLD."baseDigest" OR NEW."document" IS DISTINCT FROM OLD."document" OR NEW."proposedDigest" IS DISTINCT FROM OLD."proposedDigest" OR NEW."diff" IS DISTINCT FROM OLD."diff" OR NEW."explanation" IS DISTINCT FROM OLD."explanation" OR NEW."unrecognized" IS DISTINCT FROM OLD."unrecognized" OR NEW."provider" IS DISTINCT FROM OLD."provider" OR NEW."digest" IS DISTINCT FROM OLD."digest" OR NEW."authorId" IS DISTINCT FROM OLD."authorId" THEN
              RAISE EXCEPTION 'A page edit proposal is frozen once proposed';
            END IF;
            IF OLD."state" IN ('applied','refused','superseded') AND NEW."state" IS DISTINCT FROM OLD."state" THEN
              RAISE EXCEPTION 'A settled page edit proposal cannot change state';
            END IF;
            RETURN NEW;
          END; $$ LANGUAGE plpgsql`, undefined);
        await queryRunner.query(`CREATE TRIGGER page_edit_proposal_frozen BEFORE UPDATE OR DELETE ON "page_edit_proposal" FOR EACH ROW EXECUTE FUNCTION page_edit_proposal_guard()`, undefined);
   }

   public async down(queryRunner: QueryRunner): Promise<any> {
        await queryRunner.query(`DROP TRIGGER "page_edit_proposal_frozen" ON "page_edit_proposal"`, undefined);
        await queryRunner.query(`ALTER TABLE "page_edit_proposal" DROP CONSTRAINT "FK_f0fba789313108e2b90d8cd8656"`, undefined);
        await queryRunner.query(`ALTER TABLE "page_edit_proposal" DROP CONSTRAINT "FK_f440a9c3ed39b2fbe972e42f4f7"`, undefined);
        await queryRunner.query(`DROP TABLE "page_edit_proposal"`, undefined);
        await queryRunner.query(`DROP FUNCTION page_edit_proposal_guard()`, undefined);
   }

}
