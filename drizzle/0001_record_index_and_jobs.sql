-- Hand edit: nf_record_index.str is utf8mb4_bin on purpose (drizzle-kit can't express collations). See src/db/schema.ts.
CREATE TABLE `nf_jobs` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`type` varchar(64) NOT NULL,
	`payload` json NOT NULL,
	`status` enum('queued','running','completed','failed') NOT NULL DEFAULT 'queued',
	`attempts` int NOT NULL DEFAULT 0,
	`max_attempts` int NOT NULL DEFAULT 3,
	`error` varchar(1000),
	`run_at` timestamp NOT NULL DEFAULT (now()),
	`locked_at` timestamp,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`finished_at` timestamp,
	CONSTRAINT `nf_jobs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `nf_record_index` (
	`record_id` bigint unsigned NOT NULL,
	`column_id` int unsigned NOT NULL,
	`num` decimal(30,10),
	`str` varchar(255) COLLATE utf8mb4_bin,
	`trunc` boolean NOT NULL DEFAULT false,
	CONSTRAINT `nf_record_index_record_id_column_id_pk` PRIMARY KEY(`record_id`,`column_id`)
);
--> statement-breakpoint
ALTER TABLE `nf_columns` ADD `index_status` enum('none','building','ready','failed') DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE `nf_columns` ADD `index_error` varchar(500);--> statement-breakpoint
ALTER TABLE `nf_record_index` ADD CONSTRAINT `nf_record_index_record_id_nf_records_id_fk` FOREIGN KEY (`record_id`) REFERENCES `nf_records`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `nf_record_index` ADD CONSTRAINT `nf_record_index_column_id_nf_columns_id_fk` FOREIGN KEY (`column_id`) REFERENCES `nf_columns`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `idx_jobs_poll` ON `nf_jobs` (`status`,`run_at`,`id`);--> statement-breakpoint
CREATE INDEX `idx_ri_num` ON `nf_record_index` (`column_id`,`num`,`record_id`);--> statement-breakpoint
CREATE INDEX `idx_ri_str` ON `nf_record_index` (`column_id`,`str`,`record_id`);--> statement-breakpoint
CREATE INDEX `idx_ri_trunc` ON `nf_record_index` (`column_id`,`trunc`,`record_id`);