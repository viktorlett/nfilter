ALTER TABLE `nf_views` ADD `parent_view_id` int unsigned;--> statement-breakpoint
ALTER TABLE `nf_views` ADD `parent_filter` json;--> statement-breakpoint
ALTER TABLE `nf_views` ADD CONSTRAINT `nf_views_parent_view_id_nf_views_id_fk` FOREIGN KEY (`parent_view_id`) REFERENCES `nf_views`(`id`) ON DELETE set null ON UPDATE no action;