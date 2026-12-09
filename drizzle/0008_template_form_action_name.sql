ALTER TABLE `action_runs` ADD `name` varchar(191) DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `action_runs` ADD `template_id` int unsigned;--> statement-breakpoint
ALTER TABLE `nf_email_templates` ADD `form_id` int unsigned;--> statement-breakpoint
ALTER TABLE `action_runs` ADD CONSTRAINT `action_runs_template_id_nf_email_templates_id_fk` FOREIGN KEY (`template_id`) REFERENCES `nf_email_templates`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `nf_email_templates` ADD CONSTRAINT `nf_email_templates_form_id_nf_view_forms_id_fk` FOREIGN KEY (`form_id`) REFERENCES `nf_view_forms`(`id`) ON DELETE set null ON UPDATE no action;