ALTER TABLE `action_runs` ADD `row_limit` int unsigned;--> statement-breakpoint
ALTER TABLE `action_runs` ADD `scope` json;--> statement-breakpoint
ALTER TABLE `nf_views` ADD `row_limit` int unsigned;--> statement-breakpoint
ALTER TABLE `nf_views` ADD `parent_scope` json;