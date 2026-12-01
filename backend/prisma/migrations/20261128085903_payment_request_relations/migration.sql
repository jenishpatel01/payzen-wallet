-- AddForeignKey
ALTER TABLE "payment_requests" ADD CONSTRAINT "payment_requests_network_id_fkey" FOREIGN KEY ("network_id") REFERENCES "blockchain_networks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_requests" ADD CONSTRAINT "payment_requests_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "supported_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
