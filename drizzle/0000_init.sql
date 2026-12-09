CREATE TABLE `nf_action_messages` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`run_id` int unsigned NOT NULL,
	`record_id` bigint unsigned,
	`recipient` varchar(255),
	`subject` varchar(500),
	`body` text,
	`status` enum('sent','failed','skipped') NOT NULL,
	`provider_message_id` varchar(191),
	`error` varchar(1000),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `nf_action_messages_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `nf_action_runs` (
	`id` int unsigned AUTO_INCREMENT NOT NULL,
	`view_id` int unsigned,
	`database_id` int unsigned NOT NULL,
	`channel` enum('email','sms','whatsapp') NOT NULL,
	`provider` varchar(64) NOT NULL,
	`status` enum('running','completed','failed') NOT NULL DEFAULT 'running',
	`config` json NOT NULL,
	`total` int NOT NULL DEFAULT 0,
	`sent` int NOT NULL DEFAULT 0,
	`failed` int NOT NULL DEFAULT 0,
	`skipped` int NOT NULL DEFAULT 0,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`finished_at` timestamp,
	CONSTRAINT `nf_action_runs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `nf_columns` (
	`id` int unsigned AUTO_INCREMENT NOT NULL,
	`database_id` int unsigned NOT NULL,
	`name` varchar(191) NOT NULL,
	`key` varchar(64) NOT NULL,
	`type` enum('text','number','email','phone','date','boolean','select') NOT NULL,
	`required` boolean NOT NULL DEFAULT false,
	`options` json,
	`position` int NOT NULL DEFAULT 0,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `nf_columns_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_column_key` UNIQUE(`database_id`,`key`)
);
--> statement-breakpoint
CREATE TABLE `nf_databases` (
	`id` int unsigned AUTO_INCREMENT NOT NULL,
	`name` varchar(191) NOT NULL,
	`description` text,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `nf_databases_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `nf_records` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`database_id` int unsigned NOT NULL,
	`data` json NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `nf_records_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `nf_views` (
	`id` int unsigned AUTO_INCREMENT NOT NULL,
	`database_id` int unsigned NOT NULL,
	`name` varchar(191) NOT NULL,
	`filter` json NOT NULL,
	`sorts` json NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `nf_views_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `nf_action_messages` ADD CONSTRAINT `nf_action_messages_run_id_nf_action_runs_id_fk` FOREIGN KEY (`run_id`) REFERENCES `nf_action_runs`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `nf_action_runs` ADD CONSTRAINT `nf_action_runs_view_id_nf_views_id_fk` FOREIGN KEY (`view_id`) REFERENCES `nf_views`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `nf_action_runs` ADD CONSTRAINT `nf_action_runs_database_id_nf_databases_id_fk` FOREIGN KEY (`database_id`) REFERENCES `nf_databases`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `nf_columns` ADD CONSTRAINT `nf_columns_database_id_nf_databases_id_fk` FOREIGN KEY (`database_id`) REFERENCES `nf_databases`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `nf_records` ADD CONSTRAINT `nf_records_database_id_nf_databases_id_fk` FOREIGN KEY (`database_id`) REFERENCES `nf_databases`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `nf_views` ADD CONSTRAINT `nf_views_database_id_nf_databases_id_fk` FOREIGN KEY (`database_id`) REFERENCES `nf_databases`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `idx_messages_run` ON `nf_action_messages` (`run_id`);--> statement-breakpoint
CREATE INDEX `idx_runs_view` ON `nf_action_runs` (`view_id`);--> statement-breakpoint
CREATE INDEX `idx_records_db` ON `nf_records` (`database_id`,`id`);