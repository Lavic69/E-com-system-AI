import {MigrationInterface, QueryRunner} from "typeorm";

export class CheckoutPaymentS201795980577919 implements MigrationInterface {

   public async up(queryRunner: QueryRunner): Promise<any> {
        await queryRunner.query(`DROP INDEX "public"."UQ_checkout_reservation_held_order"`, undefined);
        await queryRunner.query(`CREATE TABLE "checkout_notification" ("createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), "channelId" character varying(64) NOT NULL, "orderId" character varying(64) NOT NULL, "orderCode" character varying(64) NOT NULL, "kind" character varying(32) NOT NULL, "connectionId" character varying(160) NOT NULL, "idempotencyKey" character varying(160) NOT NULL, "requestDigest" character varying(71) NOT NULL, "payload" text NOT NULL, "state" character varying(16) NOT NULL, "attempts" integer NOT NULL DEFAULT '0', "dispatchedAt" TIMESTAMP WITH TIME ZONE, "leaseToken" character varying(64), "leaseUntil" TIMESTAMP WITH TIME ZONE, "sentAt" TIMESTAMP WITH TIME ZONE, "providerRequestId" character varying(160), "evidenceRef" character varying(160), "errorCode" character varying(64), "id" SERIAL NOT NULL, CONSTRAINT "PK_4632831e1d58fa3a3957c6b4592" PRIMARY KEY ("id"))`, undefined);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_f4a9da9aeb7471b7918085d753" ON "checkout_notification" ("idempotencyKey") `, undefined);
        await queryRunner.query(`CREATE INDEX "IDX_checkout_notification_due" ON "checkout_notification" ("state", "leaseUntil") `, undefined);
        await queryRunner.query(`CREATE UNIQUE INDEX "UQ_checkout_notification_order_kind" ON "checkout_notification" ("orderId", "kind") `, undefined);
        await queryRunner.query(`CREATE TABLE "checkout_payment_attempt" ("createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), "channelId" character varying(64) NOT NULL, "languageCode" character varying(35) NOT NULL, "orderId" character varying(64) NOT NULL, "orderCode" character varying(64) NOT NULL, "reservationId" character varying(64) NOT NULL, "methodCode" character varying(128) NOT NULL, "connectionId" character varying(160) NOT NULL, "idempotencyKey" character varying(160) NOT NULL, "requestDigest" character varying(71) NOT NULL, "request" text NOT NULL, "amountMinor" integer NOT NULL, "currencyCode" character varying(3) NOT NULL, "state" character varying(16) NOT NULL, "revision" integer NOT NULL DEFAULT '0', "providerPaymentId" character varying(160), "providerSequence" integer NOT NULL DEFAULT '0', "vendurePaymentId" character varying(64), "incident" character varying(64), "errorCode" character varying(64), "submittedAt" TIMESTAMP WITH TIME ZONE, "leaseUntil" TIMESTAMP WITH TIME ZONE, "nextCheckAt" TIMESTAMP WITH TIME ZONE, "checks" integer NOT NULL DEFAULT '0', "observedAt" TIMESTAMP WITH TIME ZONE NOT NULL, "evidenceRefs" text NOT NULL, "id" SERIAL NOT NULL, CONSTRAINT "PK_0656492da1043a89d9183ded945" PRIMARY KEY ("id"))`, undefined);
        await queryRunner.query(`CREATE INDEX "IDX_3df5efb750e8418f8d3f380aee" ON "checkout_payment_attempt" ("orderId") `, undefined);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_01bc73c23d6f1d6029d05c405a" ON "checkout_payment_attempt" ("idempotencyKey") `, undefined);
        await queryRunner.query(`CREATE INDEX "IDX_checkout_payment_attempt_due" ON "checkout_payment_attempt" ("state", "nextCheckAt") `, undefined);
        await queryRunner.query(`CREATE UNIQUE INDEX "UQ_checkout_payment_attempt_open_order" ON "checkout_payment_attempt" ("orderId") WHERE "state" IN ('prepared', 'submitted', 'pending', 'cancel_pending', 'unknown')`, undefined);
        await queryRunner.query(`ALTER TABLE "checkout_reservation" ADD "paymentAttemptId" character varying(64)`, undefined);
        await queryRunner.query(`CREATE UNIQUE INDEX "UQ_checkout_reservation_active_order" ON "checkout_reservation" ("orderId") WHERE "state" IN ('held', 'payment_pending', 'uncertain')`, undefined);
   }

   public async down(queryRunner: QueryRunner): Promise<any> {
        await queryRunner.query(`DROP INDEX "public"."UQ_checkout_reservation_active_order"`, undefined);
        await queryRunner.query(`ALTER TABLE "checkout_reservation" DROP COLUMN "paymentAttemptId"`, undefined);
        await queryRunner.query(`DROP INDEX "public"."UQ_checkout_payment_attempt_open_order"`, undefined);
        await queryRunner.query(`DROP INDEX "public"."IDX_checkout_payment_attempt_due"`, undefined);
        await queryRunner.query(`DROP INDEX "public"."IDX_01bc73c23d6f1d6029d05c405a"`, undefined);
        await queryRunner.query(`DROP INDEX "public"."IDX_3df5efb750e8418f8d3f380aee"`, undefined);
        await queryRunner.query(`DROP TABLE "checkout_payment_attempt"`, undefined);
        await queryRunner.query(`DROP INDEX "public"."UQ_checkout_notification_order_kind"`, undefined);
        await queryRunner.query(`DROP INDEX "public"."IDX_checkout_notification_due"`, undefined);
        await queryRunner.query(`DROP INDEX "public"."IDX_f4a9da9aeb7471b7918085d753"`, undefined);
        await queryRunner.query(`DROP TABLE "checkout_notification"`, undefined);
        await queryRunner.query(`CREATE UNIQUE INDEX "UQ_checkout_reservation_held_order" ON "checkout_reservation" ("orderId") WHERE ((state)::text = 'held'::text)`, undefined);
   }

}
