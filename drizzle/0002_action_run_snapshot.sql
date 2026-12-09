ALTER TABLE `nf_action_runs` MODIFY COLUMN `status` enum('queued','running','completed','failed') NOT NULL DEFAULT 'queued';--> statement-breakpoint
ALTER TABLE `nf_action_runs` ADD `filter` json;--> statement-breakpoint
ALTER TABLE `nf_action_runs` ADD `sorts` json;--> statement-breakpoint
ALTER TABLE `nf_action_messages` ADD CONSTRAINT `uq_message_run_record` UNIQUE(`run_id`,`record_id`);