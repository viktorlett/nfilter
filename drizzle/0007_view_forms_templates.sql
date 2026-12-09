CREATE TABLE `nf_email_templates` (
	`id` int unsigned AUTO_INCREMENT NOT NULL,
	`workspace_id` int unsigned NOT NULL,
	`view_id` int unsigned,
	`name` varchar(191) NOT NULL,
	`channel` enum('email','sms','whatsapp') NOT NULL DEFAULT 'email',
	`subject` varchar(500),
	`body` text NOT NULL,
	`created_by` int unsigned,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `nf_email_templates_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `nf_view_forms` (
	`id` int unsigned AUTO_INCREMENT NOT NULL,
	`view_id` int unsigned NOT NULL,
	`name` varchar(191) NOT NULL,
	`key` varchar(64) NOT NULL,
	`provider` enum('google','microsoft','other') NOT NULL,
	`form_url` varchar(2000) NOT NULL,
	`identifier_key` varchar(64) NOT NULL,
	`prefill` json NOT NULL,
	`token_hash` varchar(64) NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `nf_view_forms_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_view_form_key` UNIQUE(`view_id`,`key`),
	CONSTRAINT `uq_view_form_token` UNIQUE(`token_hash`)
);
--> statement-breakpoint
ALTER TABLE `nf_email_templates` ADD CONSTRAINT `nf_email_templates_workspace_id_workspaces_id_fk` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `nf_email_templates` ADD CONSTRAINT `nf_email_templates_view_id_nf_views_id_fk` FOREIGN KEY (`view_id`) REFERENCES `nf_views`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `nf_email_templates` ADD CONSTRAINT `nf_email_templates_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `nf_view_forms` ADD CONSTRAINT `nf_view_forms_view_id_nf_views_id_fk` FOREIGN KEY (`view_id`) REFERENCES `nf_views`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `idx_templates_ws` ON `nf_email_templates` (`workspace_id`,`view_id`);