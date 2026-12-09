RENAME TABLE `nf_users` TO `users`, `nf_workspaces` TO `workspaces`, `nf_workspace_members` TO `workspace_members`, `nf_sessions` TO `sessions`, `nf_records` TO `records`, `nf_record_index` TO `record_index`, `nf_jobs` TO `jobs`, `nf_views` TO `views`, `nf_action_runs` TO `action_runs`, `nf_action_messages` TO `action_messages`;
--> statement-breakpoint
ALTER TABLE `action_messages` DROP FOREIGN KEY `nf_action_messages_run_id_nf_action_runs_id_fk`;
--> statement-breakpoint
ALTER TABLE `action_runs` DROP FOREIGN KEY `nf_action_runs_view_id_nf_views_id_fk`;
--> statement-breakpoint
ALTER TABLE `action_runs` DROP FOREIGN KEY `nf_action_runs_database_id_nf_databases_id_fk`;
--> statement-breakpoint
ALTER TABLE `action_runs` DROP FOREIGN KEY `nf_action_runs_workspace_id_nf_workspaces_id_fk`;
--> statement-breakpoint
ALTER TABLE `action_runs` DROP FOREIGN KEY `nf_action_runs_user_id_nf_users_id_fk`;
--> statement-breakpoint
ALTER TABLE `nf_databases` DROP FOREIGN KEY `nf_databases_workspace_id_nf_workspaces_id_fk`;
--> statement-breakpoint
ALTER TABLE `record_index` DROP FOREIGN KEY `nf_record_index_record_id_nf_records_id_fk`;
--> statement-breakpoint
ALTER TABLE `record_index` DROP FOREIGN KEY `nf_record_index_column_id_nf_columns_id_fk`;
--> statement-breakpoint
ALTER TABLE `records` DROP FOREIGN KEY `nf_records_database_id_nf_databases_id_fk`;
--> statement-breakpoint
ALTER TABLE `sessions` DROP FOREIGN KEY `nf_sessions_user_id_nf_users_id_fk`;
--> statement-breakpoint
ALTER TABLE `sessions` DROP FOREIGN KEY `nf_sessions_workspace_id_nf_workspaces_id_fk`;
--> statement-breakpoint
ALTER TABLE `views` DROP FOREIGN KEY `nf_views_database_id_nf_databases_id_fk`;
--> statement-breakpoint
ALTER TABLE `workspace_members` DROP FOREIGN KEY `nf_workspace_members_workspace_id_nf_workspaces_id_fk`;
--> statement-breakpoint
ALTER TABLE `workspace_members` DROP FOREIGN KEY `nf_workspace_members_user_id_nf_users_id_fk`;
--> statement-breakpoint
ALTER TABLE `action_messages` ADD CONSTRAINT `action_messages_run_id_action_runs_id_fk` FOREIGN KEY (`run_id`) REFERENCES `action_runs`(`id`) ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `action_runs` ADD CONSTRAINT `action_runs_view_id_views_id_fk` FOREIGN KEY (`view_id`) REFERENCES `views`(`id`) ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `action_runs` ADD CONSTRAINT `action_runs_database_id_nf_databases_id_fk` FOREIGN KEY (`database_id`) REFERENCES `nf_databases`(`id`) ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `action_runs` ADD CONSTRAINT `action_runs_workspace_id_workspaces_id_fk` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `action_runs` ADD CONSTRAINT `action_runs_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `nf_databases` ADD CONSTRAINT `nf_databases_workspace_id_workspaces_id_fk` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `record_index` ADD CONSTRAINT `record_index_record_id_records_id_fk` FOREIGN KEY (`record_id`) REFERENCES `records`(`id`) ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `record_index` ADD CONSTRAINT `record_index_column_id_nf_columns_id_fk` FOREIGN KEY (`column_id`) REFERENCES `nf_columns`(`id`) ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `records` ADD CONSTRAINT `records_database_id_nf_databases_id_fk` FOREIGN KEY (`database_id`) REFERENCES `nf_databases`(`id`) ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `sessions` ADD CONSTRAINT `sessions_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `sessions` ADD CONSTRAINT `sessions_workspace_id_workspaces_id_fk` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `views` ADD CONSTRAINT `views_database_id_nf_databases_id_fk` FOREIGN KEY (`database_id`) REFERENCES `nf_databases`(`id`) ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `workspace_members` ADD CONSTRAINT `workspace_members_workspace_id_workspaces_id_fk` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `workspace_members` ADD CONSTRAINT `workspace_members_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;
