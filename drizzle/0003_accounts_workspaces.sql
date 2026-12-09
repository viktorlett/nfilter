CREATE TABLE `nf_sessions` (
	`token_hash` varchar(64) NOT NULL,
	`user_id` int unsigned NOT NULL,
	`workspace_id` int unsigned,
	`expires_at` timestamp NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `nf_sessions_token_hash` PRIMARY KEY(`token_hash`)
);
--> statement-breakpoint
CREATE TABLE `nf_users` (
	`id` int unsigned AUTO_INCREMENT NOT NULL,
	`email` varchar(191) NOT NULL,
	`name` varchar(191) NOT NULL,
	`password_hash` varchar(255) NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `nf_users_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_users_email` UNIQUE(`email`)
);
--> statement-breakpoint
CREATE TABLE `nf_workspace_members` (
	`workspace_id` int unsigned NOT NULL,
	`user_id` int unsigned NOT NULL,
	`role` enum('owner','member') NOT NULL DEFAULT 'member',
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `nf_workspace_members_workspace_id_user_id_pk` PRIMARY KEY(`workspace_id`,`user_id`)
);
--> statement-breakpoint
CREATE TABLE `nf_workspaces` (
	`id` int unsigned AUTO_INCREMENT NOT NULL,
	`name` varchar(191) NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `nf_workspaces_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
-- Hand edit: existing databases and runs move into one "My workspace". The first account that signs up
-- becomes its owner (src/lib/auth.ts, claimUnownedWorkspaces). drizzle-kit would add NOT NULL columns
-- straight away, which fails on existing rows, so they are added nullable, backfilled, then made NOT NULL.
ALTER TABLE `nf_action_runs` ADD `workspace_id` int unsigned;--> statement-breakpoint
ALTER TABLE `nf_action_runs` ADD `user_id` int unsigned;--> statement-breakpoint
ALTER TABLE `nf_databases` ADD `workspace_id` int unsigned;--> statement-breakpoint
INSERT INTO `nf_workspaces` (`name`) SELECT 'My workspace' FROM DUAL WHERE EXISTS (SELECT 1 FROM `nf_databases`);--> statement-breakpoint
UPDATE `nf_databases` SET `workspace_id` = (SELECT MIN(`id`) FROM `nf_workspaces`);--> statement-breakpoint
UPDATE `nf_action_runs` r JOIN `nf_databases` d ON d.`id` = r.`database_id` SET r.`workspace_id` = d.`workspace_id`;--> statement-breakpoint
ALTER TABLE `nf_action_runs` MODIFY `workspace_id` int unsigned NOT NULL;--> statement-breakpoint
ALTER TABLE `nf_databases` MODIFY `workspace_id` int unsigned NOT NULL;--> statement-breakpoint
ALTER TABLE `nf_sessions` ADD CONSTRAINT `nf_sessions_user_id_nf_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `nf_users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `nf_sessions` ADD CONSTRAINT `nf_sessions_workspace_id_nf_workspaces_id_fk` FOREIGN KEY (`workspace_id`) REFERENCES `nf_workspaces`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `nf_workspace_members` ADD CONSTRAINT `nf_workspace_members_workspace_id_nf_workspaces_id_fk` FOREIGN KEY (`workspace_id`) REFERENCES `nf_workspaces`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `nf_workspace_members` ADD CONSTRAINT `nf_workspace_members_user_id_nf_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `nf_users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `idx_sessions_user` ON `nf_sessions` (`user_id`);--> statement-breakpoint
CREATE INDEX `idx_members_user` ON `nf_workspace_members` (`user_id`);--> statement-breakpoint
ALTER TABLE `nf_action_runs` ADD CONSTRAINT `nf_action_runs_workspace_id_nf_workspaces_id_fk` FOREIGN KEY (`workspace_id`) REFERENCES `nf_workspaces`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `nf_action_runs` ADD CONSTRAINT `nf_action_runs_user_id_nf_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `nf_users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `nf_databases` ADD CONSTRAINT `nf_databases_workspace_id_nf_workspaces_id_fk` FOREIGN KEY (`workspace_id`) REFERENCES `nf_workspaces`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `idx_runs_ws` ON `nf_action_runs` (`workspace_id`,`id`);--> statement-breakpoint
CREATE INDEX `idx_databases_ws` ON `nf_databases` (`workspace_id`,`updated_at`);