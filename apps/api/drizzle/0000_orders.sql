CREATE TABLE "deliveries" (
	"id" uuid PRIMARY KEY NOT NULL,
	"order_id" uuid NOT NULL,
	"delivery_address" varchar(500),
	"shipping_cost_cents" integer,
	"payment_agreement" text,
	"delivered_at" timestamp (3) with time zone,
	"seq" integer GENERATED ALWAYS AS IDENTITY (sequence name "deliveries_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	CONSTRAINT "deliveries_id_order_id_unique" UNIQUE("id","order_id"),
	CONSTRAINT "deliveries_shipping_cost_check" CHECK ("deliveries"."shipping_cost_cents" between 0 and 100000000),
	CONSTRAINT "deliveries_payment_agreement_check" CHECK ("deliveries"."payment_agreement" in ('business_collects_all', 'courier_collects_shipping', 'courier_advances_products'))
);
--> statement-breakpoint
CREATE TABLE "delivery_items" (
	"delivery_id" uuid NOT NULL,
	"order_item_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"quantity" integer NOT NULL,
	CONSTRAINT "delivery_items_pkey" PRIMARY KEY("delivery_id","order_item_id"),
	CONSTRAINT "delivery_items_quantity_check" CHECK ("delivery_items"."quantity" between 1 and 10000)
);
--> statement-breakpoint
CREATE TABLE "order_items" (
	"id" uuid PRIMARY KEY NOT NULL,
	"order_id" uuid NOT NULL,
	"name" varchar(120) NOT NULL,
	"requested_quantity" integer NOT NULL,
	"pending_quantity" integer NOT NULL,
	"ordered_quantity" integer NOT NULL,
	"rejected_quantity" integer NOT NULL,
	"unit_price_cents" integer,
	"expected_arrival_date" date,
	"seq" integer GENERATED ALWAYS AS IDENTITY (sequence name "order_items_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	CONSTRAINT "order_items_id_order_id_unique" UNIQUE("id","order_id"),
	CONSTRAINT "order_items_name_check" CHECK (btrim("order_items"."name") <> ''),
	CONSTRAINT "order_items_requested_quantity_check" CHECK ("order_items"."requested_quantity" between 1 and 10000),
	CONSTRAINT "order_items_tracked_quantities_check" CHECK ("order_items"."pending_quantity" >= 0 and "order_items"."ordered_quantity" >= 0 and "order_items"."rejected_quantity" >= 0 and "order_items"."pending_quantity" + "order_items"."ordered_quantity" + "order_items"."rejected_quantity" <= "order_items"."requested_quantity"),
	CONSTRAINT "order_items_unit_price_check" CHECK ("order_items"."unit_price_cents" between 0 and 100000000)
);
--> statement-breakpoint
CREATE TABLE "orders" (
	"id" uuid PRIMARY KEY NOT NULL,
	"customer_name" varchar(120) NOT NULL,
	"customer_phone" text NOT NULL,
	"fulfillment_mode" text NOT NULL,
	"delivery_preference" text NOT NULL,
	"delivery_address" varchar(500),
	"notes" varchar(500),
	"status" text NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "orders_customer_name_check" CHECK (btrim("orders"."customer_name") <> ''),
	CONSTRAINT "orders_customer_phone_check" CHECK ("orders"."customer_phone" ~ '^[2-9][0-9]{9}$'),
	CONSTRAINT "orders_fulfillment_mode_check" CHECK ("orders"."fulfillment_mode" in ('store_pickup', 'local_delivery')),
	CONSTRAINT "orders_delivery_preference_check" CHECK ("orders"."delivery_preference" in ('complete', 'partial')),
	CONSTRAINT "orders_status_check" CHECK ("orders"."status" in ('pending', 'to_order', 'preparing', 'ready', 'out_for_delivery', 'partially_delivered', 'delivered', 'cancelled')),
	CONSTRAINT "orders_delivery_address_check" CHECK ("orders"."fulfillment_mode" <> 'local_delivery' or "orders"."delivery_address" is not null)
);
--> statement-breakpoint
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_items" ADD CONSTRAINT "delivery_items_delivery_fk" FOREIGN KEY ("delivery_id","order_id") REFERENCES "public"."deliveries"("id","order_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_items" ADD CONSTRAINT "delivery_items_order_item_fk" FOREIGN KEY ("order_item_id","order_id") REFERENCES "public"."order_items"("id","order_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "deliveries_order_id_index" ON "deliveries" USING btree ("order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "deliveries_one_prepared_per_order" ON "deliveries" USING btree ("order_id") WHERE "deliveries"."delivered_at" is null;--> statement-breakpoint
CREATE INDEX "delivery_items_order_id_order_item_id_index" ON "delivery_items" USING btree ("order_id","order_item_id");--> statement-breakpoint
CREATE INDEX "order_items_order_id_index" ON "order_items" USING btree ("order_id");