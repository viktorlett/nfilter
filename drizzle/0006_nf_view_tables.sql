RENAME TABLE `views` TO `nf_views`, `view_columns` TO `nf_view_columns`, `view_cell_values` TO `nf_view_cell_values`;
--> statement-breakpoint
ALTER TABLE `action_runs` DROP FOREIGN KEY `action_runs_view_id_views_id_fk`;
--> statement-breakpoint
ALTER TABLE `nf_view_cell_values` DROP FOREIGN KEY `view_cell_values_column_id_view_columns_id_fk`;
--> statement-breakpoint
ALTER TABLE `nf_view_cell_values` DROP FOREIGN KEY `view_cell_values_record_id_records_id_fk`;
--> statement-breakpoint
ALTER TABLE `nf_view_columns` DROP FOREIGN KEY `view_columns_view_id_views_id_fk`;
--> statement-breakpoint
ALTER TABLE `nf_views` DROP FOREIGN KEY `views_database_id_nf_databases_id_fk`;
--> statement-breakpoint
ALTER TABLE `action_runs` ADD CONSTRAINT `action_runs_view_id_nf_views_id_fk` FOREIGN KEY (`view_id`) REFERENCES `nf_views`(`id`) ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `nf_view_cell_values` ADD CONSTRAINT `nf_view_cell_values_column_id_nf_view_columns_id_fk` FOREIGN KEY (`column_id`) REFERENCES `nf_view_columns`(`id`) ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `nf_view_cell_values` ADD CONSTRAINT `nf_view_cell_values_record_id_records_id_fk` FOREIGN KEY (`record_id`) REFERENCES `records`(`id`) ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `nf_view_columns` ADD CONSTRAINT `nf_view_columns_view_id_nf_views_id_fk` FOREIGN KEY (`view_id`) REFERENCES `nf_views`(`id`) ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `nf_views` ADD CONSTRAINT `nf_views_database_id_nf_databases_id_fk` FOREIGN KEY (`database_id`) REFERENCES `nf_databases`(`id`) ON DELETE cascade ON UPDATE no action;
