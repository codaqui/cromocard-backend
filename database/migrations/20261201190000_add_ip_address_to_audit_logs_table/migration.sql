-- CCD102 (R9): IP de quem fez a ação
ALTER TABLE "audit_logs" ADD COLUMN "ip_address" VARCHAR(45);

-- CreateIndex
CREATE INDEX "idx_audit_logs_ip_address" ON "audit_logs"("ip_address");
