CREATE TABLE `view_cell_values` (
	`column_id` int unsigned NOT NULL,
	`record_id` bigint unsigned NOT NULL,
	`value` json NOT NULL,
	CONSTRAINT `view_cell_values_column_id_record_id_pk` PRIMARY KEY(`column_id`,`record_id`)
);
--> statement-breakpoint
CREATE TABLE `view_columns` (
	`id` int unsigned AUTO_INCREMENT NOT NULL,
	`view_id` int unsigned NOT NULL,
	`name` varchar(191) NOT NULL,
	`key` varchar(64) NOT NULL,
	`type` enum('text','number','email','phone','date','boolean','select') NOT NULL,
	`options` json,
	`position` int NOT NULL DEFAULT 0,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `view_columns_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_view_column_key` UNIQUE(`view_id`,`key`)
);
--> statement-breakpoint
ALTER TABLE `view_cell_values` ADD CONSTRAINT `view_cell_values_column_id_view_columns_id_fk` FOREIGN KEY (`column_id`) REFERENCES `view_columns`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `view_cell_values` ADD CONSTRAINT `view_cell_values_record_id_records_id_fk` FOREIGN KEY (`record_id`) REFERENCES `records`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `view_columns` ADD CONSTRAINT `view_columns_view_id_views_id_fk` FOREIGN KEY (`view_id`) REFERENCES `views`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `idx_vcv_record` ON `view_cell_values` (`record_id`);