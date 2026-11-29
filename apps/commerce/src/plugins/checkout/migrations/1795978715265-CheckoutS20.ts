import {MigrationInterface, QueryRunner} from "typeorm";

export class CheckoutS201795978715265 implements MigrationInterface {

   public async up(queryRunner: QueryRunner): Promise<any> {
        await queryRunner.query(`CREATE TABLE "checkout_reservation" ("createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), "channelId" character varying(64) NOT NULL, "orderId" character varying(64) NOT NULL, "orderCode" character varying(64) NOT NULL, "state" character varying(16) NOT NULL, "fingerprint" character varying(71) NOT NULL, "currencyCode" character varying(3) NOT NULL, "totalMinor" integer NOT NULL, "lines" text NOT NULL, "expiresAt" TIMESTAMP WITH TIME ZONE NOT NULL, "resolvedAt" TIMESTAMP WITH TIME ZONE, "resolution" character varying(32), "id" SERIAL NOT NULL, CONSTRAINT "PK_c90b544ae815bf1ba9b4b22f296" PRIMARY KEY ("id"))`, undefined);
        await queryRunner.query(`CREATE INDEX "IDX_checkout_reservation_due" ON "checkout_reservation" ("state", "expiresAt") `, undefined);
        await queryRunner.query(`CREATE UNIQUE INDEX "UQ_checkout_reservation_held_order" ON "checkout_reservation" ("orderId") WHERE "state" = 'held'`, undefined);
   }

   public async down(queryRunner: QueryRunner): Promise<any> {
        await queryRunner.query(`DROP INDEX "public"."UQ_checkout_reservation_held_order"`, undefined);
        await queryRunner.query(`DROP INDEX "public"."IDX_checkout_reservation_due"`, undefined);
        await queryRunner.query(`DROP TABLE "checkout_reservation"`, undefined);
   }

}
