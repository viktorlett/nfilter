-- Integer ids become UUIDv7 stored as BINARY(16) (see src/lib/uuid.ts). Existing rows are kept:
--   1. every table with an id gets a `uid` column, filled with a v7 UUID that keeps the old id order;
--   2. every foreign key column gets a `<column>_uid` twin, filled by joining its parent on the old id;
--   3. ids stored in JSON (job payloads) are rewritten to the new UUID strings;
--   4. the record_index lookup rows are derived data: they are emptied and every indexed column is rebuilt
--      by a queued index.build job (filters read the JSON until it is ready);
--   5. old foreign keys, keys and integer columns are dropped and the uuid columns take their names.
-- Back up first (npm run db:backup) and try it on a copy: the swap can't be undone without the backup.
-- Rows of the outbox whose record was deleted before this migration keep record_id NULL.
-- 1. new primary keys
ALTER TABLE `users` ADD COLUMN `uid` binary(16) NULL FIRST;
--> statement-breakpoint
UPDATE `users` SET `uid` = UNHEX(CONCAT(LPAD(HEX(FLOOR(UNIX_TIMESTAMP(`created_at`) * 1000)), 12, '0'), '7', LPAD(HEX(`id` >> 30), 3, '0'), LPAD(HEX(9223372036854775808 | ((`id` & 1073741823) << 32) | FLOOR(RAND() * 4294967296)), 16, '0')));
--> statement-breakpoint
ALTER TABLE `workspaces` ADD COLUMN `uid` binary(16) NULL FIRST;
--> statement-breakpoint
UPDATE `workspaces` SET `uid` = UNHEX(CONCAT(LPAD(HEX(FLOOR(UNIX_TIMESTAMP(`created_at`) * 1000)), 12, '0'), '7', LPAD(HEX(`id` >> 30), 3, '0'), LPAD(HEX(9223372036854775808 | ((`id` & 1073741823) << 32) | FLOOR(RAND() * 4294967296)), 16, '0')));
--> statement-breakpoint
ALTER TABLE `nf_databases` ADD COLUMN `uid` binary(16) NULL FIRST;
--> statement-breakpoint
UPDATE `nf_databases` SET `uid` = UNHEX(CONCAT(LPAD(HEX(FLOOR(UNIX_TIMESTAMP(`created_at`) * 1000)), 12, '0'), '7', LPAD(HEX(`id` >> 30), 3, '0'), LPAD(HEX(9223372036854775808 | ((`id` & 1073741823) << 32) | FLOOR(RAND() * 4294967296)), 16, '0')));
--> statement-breakpoint
ALTER TABLE `nf_columns` ADD COLUMN `uid` binary(16) NULL FIRST;
--> statement-breakpoint
UPDATE `nf_columns` SET `uid` = UNHEX(CONCAT(LPAD(HEX(FLOOR(UNIX_TIMESTAMP(`created_at`) * 1000)), 12, '0'), '7', LPAD(HEX(`id` >> 30), 3, '0'), LPAD(HEX(9223372036854775808 | ((`id` & 1073741823) << 32) | FLOOR(RAND() * 4294967296)), 16, '0')));
--> statement-breakpoint
ALTER TABLE `records` ADD COLUMN `uid` binary(16) NULL FIRST;
--> statement-breakpoint
UPDATE `records` SET `uid` = UNHEX(CONCAT(LPAD(HEX(FLOOR(UNIX_TIMESTAMP(`created_at`) * 1000)), 12, '0'), '7', LPAD(HEX(`id` >> 30), 3, '0'), LPAD(HEX(9223372036854775808 | ((`id` & 1073741823) << 32) | FLOOR(RAND() * 4294967296)), 16, '0')));
--> statement-breakpoint
ALTER TABLE `jobs` ADD COLUMN `uid` binary(16) NULL FIRST;
--> statement-breakpoint
UPDATE `jobs` SET `uid` = UNHEX(CONCAT(LPAD(HEX(FLOOR(UNIX_TIMESTAMP(`created_at`) * 1000)), 12, '0'), '7', LPAD(HEX(`id` >> 30), 3, '0'), LPAD(HEX(9223372036854775808 | ((`id` & 1073741823) << 32) | FLOOR(RAND() * 4294967296)), 16, '0')));
--> statement-breakpoint
ALTER TABLE `nf_views` ADD COLUMN `uid` binary(16) NULL FIRST;
--> statement-breakpoint
UPDATE `nf_views` SET `uid` = UNHEX(CONCAT(LPAD(HEX(FLOOR(UNIX_TIMESTAMP(`created_at`) * 1000)), 12, '0'), '7', LPAD(HEX(`id` >> 30), 3, '0'), LPAD(HEX(9223372036854775808 | ((`id` & 1073741823) << 32) | FLOOR(RAND() * 4294967296)), 16, '0')));
--> statement-breakpoint
ALTER TABLE `nf_view_columns` ADD COLUMN `uid` binary(16) NULL FIRST;
--> statement-breakpoint
UPDATE `nf_view_columns` SET `uid` = UNHEX(CONCAT(LPAD(HEX(FLOOR(UNIX_TIMESTAMP(`created_at`) * 1000)), 12, '0'), '7', LPAD(HEX(`id` >> 30), 3, '0'), LPAD(HEX(9223372036854775808 | ((`id` & 1073741823) << 32) | FLOOR(RAND() * 4294967296)), 16, '0')));
--> statement-breakpoint
ALTER TABLE `nf_view_forms` ADD COLUMN `uid` binary(16) NULL FIRST;
--> statement-breakpoint
UPDATE `nf_view_forms` SET `uid` = UNHEX(CONCAT(LPAD(HEX(FLOOR(UNIX_TIMESTAMP(`created_at`) * 1000)), 12, '0'), '7', LPAD(HEX(`id` >> 30), 3, '0'), LPAD(HEX(9223372036854775808 | ((`id` & 1073741823) << 32) | FLOOR(RAND() * 4294967296)), 16, '0')));
--> statement-breakpoint
ALTER TABLE `nf_email_templates` ADD COLUMN `uid` binary(16) NULL FIRST;
--> statement-breakpoint
UPDATE `nf_email_templates` SET `uid` = UNHEX(CONCAT(LPAD(HEX(FLOOR(UNIX_TIMESTAMP(`created_at`) * 1000)), 12, '0'), '7', LPAD(HEX(`id` >> 30), 3, '0'), LPAD(HEX(9223372036854775808 | ((`id` & 1073741823) << 32) | FLOOR(RAND() * 4294967296)), 16, '0')));
--> statement-breakpoint
ALTER TABLE `action_runs` ADD COLUMN `uid` binary(16) NULL FIRST;
--> statement-breakpoint
UPDATE `action_runs` SET `uid` = UNHEX(CONCAT(LPAD(HEX(FLOOR(UNIX_TIMESTAMP(`created_at`) * 1000)), 12, '0'), '7', LPAD(HEX(`id` >> 30), 3, '0'), LPAD(HEX(9223372036854775808 | ((`id` & 1073741823) << 32) | FLOOR(RAND() * 4294967296)), 16, '0')));
--> statement-breakpoint
ALTER TABLE `action_messages` ADD COLUMN `uid` binary(16) NULL FIRST;
--> statement-breakpoint
UPDATE `action_messages` SET `uid` = UNHEX(CONCAT(LPAD(HEX(FLOOR(UNIX_TIMESTAMP(`created_at`) * 1000)), 12, '0'), '7', LPAD(HEX(`id` >> 30), 3, '0'), LPAD(HEX(9223372036854775808 | ((`id` & 1073741823) << 32) | FLOOR(RAND() * 4294967296)), 16, '0')));
--> statement-breakpoint
-- 2. foreign key columns, filled from the parent's new id
ALTER TABLE `workspace_members` ADD COLUMN `workspace_id_uid` binary(16) NULL AFTER `workspace_id`;
--> statement-breakpoint
UPDATE `workspace_members` c JOIN `workspaces` p ON p.`id` = c.`workspace_id` SET c.`workspace_id_uid` = p.`uid`;
--> statement-breakpoint
ALTER TABLE `workspace_members` ADD COLUMN `user_id_uid` binary(16) NULL AFTER `user_id`;
--> statement-breakpoint
UPDATE `workspace_members` c JOIN `users` p ON p.`id` = c.`user_id` SET c.`user_id_uid` = p.`uid`;
--> statement-breakpoint
ALTER TABLE `sessions` ADD COLUMN `user_id_uid` binary(16) NULL AFTER `user_id`;
--> statement-breakpoint
UPDATE `sessions` c JOIN `users` p ON p.`id` = c.`user_id` SET c.`user_id_uid` = p.`uid`;
--> statement-breakpoint
ALTER TABLE `sessions` ADD COLUMN `workspace_id_uid` binary(16) NULL AFTER `workspace_id`;
--> statement-breakpoint
UPDATE `sessions` c JOIN `workspaces` p ON p.`id` = c.`workspace_id` SET c.`workspace_id_uid` = p.`uid`;
--> statement-breakpoint
ALTER TABLE `nf_databases` ADD COLUMN `workspace_id_uid` binary(16) NULL AFTER `workspace_id`;
--> statement-breakpoint
UPDATE `nf_databases` c JOIN `workspaces` p ON p.`id` = c.`workspace_id` SET c.`workspace_id_uid` = p.`uid`;
--> statement-breakpoint
ALTER TABLE `nf_columns` ADD COLUMN `database_id_uid` binary(16) NULL AFTER `database_id`;
--> statement-breakpoint
UPDATE `nf_columns` c JOIN `nf_databases` p ON p.`id` = c.`database_id` SET c.`database_id_uid` = p.`uid`;
--> statement-breakpoint
ALTER TABLE `records` ADD COLUMN `database_id_uid` binary(16) NULL AFTER `database_id`;
--> statement-breakpoint
UPDATE `records` c JOIN `nf_databases` p ON p.`id` = c.`database_id` SET c.`database_id_uid` = p.`uid`;
--> statement-breakpoint
ALTER TABLE `record_index` ADD COLUMN `record_id_uid` binary(16) NULL AFTER `record_id`;
--> statement-breakpoint
ALTER TABLE `record_index` ADD COLUMN `column_id_uid` binary(16) NULL AFTER `column_id`;
--> statement-breakpoint
ALTER TABLE `nf_views` ADD COLUMN `database_id_uid` binary(16) NULL AFTER `database_id`;
--> statement-breakpoint
UPDATE `nf_views` c JOIN `nf_databases` p ON p.`id` = c.`database_id` SET c.`database_id_uid` = p.`uid`;
--> statement-breakpoint
ALTER TABLE `nf_views` ADD COLUMN `parent_view_id_uid` binary(16) NULL AFTER `parent_view_id`;
--> statement-breakpoint
UPDATE `nf_views` c JOIN `nf_views` p ON p.`id` = c.`parent_view_id` SET c.`parent_view_id_uid` = p.`uid`;
--> statement-breakpoint
ALTER TABLE `nf_view_columns` ADD COLUMN `view_id_uid` binary(16) NULL AFTER `view_id`;
--> statement-breakpoint
UPDATE `nf_view_columns` c JOIN `nf_views` p ON p.`id` = c.`view_id` SET c.`view_id_uid` = p.`uid`;
--> statement-breakpoint
ALTER TABLE `nf_view_cell_values` ADD COLUMN `column_id_uid` binary(16) NULL AFTER `column_id`;
--> statement-breakpoint
UPDATE `nf_view_cell_values` c JOIN `nf_view_columns` p ON p.`id` = c.`column_id` SET c.`column_id_uid` = p.`uid`;
--> statement-breakpoint
ALTER TABLE `nf_view_cell_values` ADD COLUMN `record_id_uid` binary(16) NULL AFTER `record_id`;
--> statement-breakpoint
UPDATE `nf_view_cell_values` c JOIN `records` p ON p.`id` = c.`record_id` SET c.`record_id_uid` = p.`uid`;
--> statement-breakpoint
ALTER TABLE `nf_view_forms` ADD COLUMN `view_id_uid` binary(16) NULL AFTER `view_id`;
--> statement-breakpoint
UPDATE `nf_view_forms` c JOIN `nf_views` p ON p.`id` = c.`view_id` SET c.`view_id_uid` = p.`uid`;
--> statement-breakpoint
ALTER TABLE `nf_email_templates` ADD COLUMN `workspace_id_uid` binary(16) NULL AFTER `workspace_id`;
--> statement-breakpoint
UPDATE `nf_email_templates` c JOIN `workspaces` p ON p.`id` = c.`workspace_id` SET c.`workspace_id_uid` = p.`uid`;
--> statement-breakpoint
ALTER TABLE `nf_email_templates` ADD COLUMN `view_id_uid` binary(16) NULL AFTER `view_id`;
--> statement-breakpoint
UPDATE `nf_email_templates` c JOIN `nf_views` p ON p.`id` = c.`view_id` SET c.`view_id_uid` = p.`uid`;
--> statement-breakpoint
ALTER TABLE `nf_email_templates` ADD COLUMN `form_id_uid` binary(16) NULL AFTER `form_id`;
--> statement-breakpoint
UPDATE `nf_email_templates` c JOIN `nf_view_forms` p ON p.`id` = c.`form_id` SET c.`form_id_uid` = p.`uid`;
--> statement-breakpoint
ALTER TABLE `nf_email_templates` ADD COLUMN `created_by_uid` binary(16) NULL AFTER `created_by`;
--> statement-breakpoint
UPDATE `nf_email_templates` c JOIN `users` p ON p.`id` = c.`created_by` SET c.`created_by_uid` = p.`uid`;
--> statement-breakpoint
ALTER TABLE `action_runs` ADD COLUMN `view_id_uid` binary(16) NULL AFTER `view_id`;
--> statement-breakpoint
UPDATE `action_runs` c JOIN `nf_views` p ON p.`id` = c.`view_id` SET c.`view_id_uid` = p.`uid`;
--> statement-breakpoint
ALTER TABLE `action_runs` ADD COLUMN `database_id_uid` binary(16) NULL AFTER `database_id`;
--> statement-breakpoint
UPDATE `action_runs` c JOIN `nf_databases` p ON p.`id` = c.`database_id` SET c.`database_id_uid` = p.`uid`;
--> statement-breakpoint
ALTER TABLE `action_runs` ADD COLUMN `workspace_id_uid` binary(16) NULL AFTER `workspace_id`;
--> statement-breakpoint
UPDATE `action_runs` c JOIN `workspaces` p ON p.`id` = c.`workspace_id` SET c.`workspace_id_uid` = p.`uid`;
--> statement-breakpoint
ALTER TABLE `action_runs` ADD COLUMN `user_id_uid` binary(16) NULL AFTER `user_id`;
--> statement-breakpoint
UPDATE `action_runs` c JOIN `users` p ON p.`id` = c.`user_id` SET c.`user_id_uid` = p.`uid`;
--> statement-breakpoint
ALTER TABLE `action_runs` ADD COLUMN `template_id_uid` binary(16) NULL AFTER `template_id`;
--> statement-breakpoint
UPDATE `action_runs` c JOIN `nf_email_templates` p ON p.`id` = c.`template_id` SET c.`template_id_uid` = p.`uid`;
--> statement-breakpoint
ALTER TABLE `action_messages` ADD COLUMN `run_id_uid` binary(16) NULL AFTER `run_id`;
--> statement-breakpoint
UPDATE `action_messages` c JOIN `action_runs` p ON p.`id` = c.`run_id` SET c.`run_id_uid` = p.`uid`;
--> statement-breakpoint
ALTER TABLE `action_messages` ADD COLUMN `record_id_uid` binary(16) NULL AFTER `record_id`;
--> statement-breakpoint
UPDATE `action_messages` c JOIN `records` p ON p.`id` = c.`record_id` SET c.`record_id_uid` = p.`uid`;
--> statement-breakpoint
-- 3. ids inside JSON: job payloads. Jobs whose target no longer exists can't run, so queued ones fail.
UPDATE `jobs` j JOIN `nf_columns` c ON c.`id` = JSON_EXTRACT(j.`payload`, '$.columnId')
  SET j.`payload` = JSON_SET(j.`payload`, '$.columnId', BIN_TO_UUID(c.`uid`))
  WHERE j.`type` = 'index.build' AND JSON_TYPE(JSON_EXTRACT(j.`payload`, '$.columnId')) IN ('INTEGER', 'UNSIGNED INTEGER');
--> statement-breakpoint
UPDATE `jobs` j JOIN `action_runs` r ON r.`id` = JSON_EXTRACT(j.`payload`, '$.runId')
  SET j.`payload` = JSON_SET(j.`payload`, '$.runId', BIN_TO_UUID(r.`uid`))
  WHERE j.`type` = 'action.run' AND JSON_TYPE(JSON_EXTRACT(j.`payload`, '$.runId')) IN ('INTEGER', 'UNSIGNED INTEGER');
--> statement-breakpoint
UPDATE `jobs` SET `status` = 'failed', `error` = 'Its target was deleted before ids became UUIDs', `finished_at` = CURRENT_TIMESTAMP
  WHERE `status` IN ('queued', 'running')
    AND ((`type` = 'index.build' AND JSON_TYPE(JSON_EXTRACT(`payload`, '$.columnId')) <> 'STRING')
      OR (`type` = 'action.run' AND JSON_TYPE(JSON_EXTRACT(`payload`, '$.runId')) <> 'STRING'));
--> statement-breakpoint
-- 4. drop every foreign key and every key on an id column
ALTER TABLE `workspace_members` DROP FOREIGN KEY `workspace_members_workspace_id_workspaces_id_fk`;
--> statement-breakpoint
ALTER TABLE `workspace_members` DROP FOREIGN KEY `workspace_members_user_id_users_id_fk`;
--> statement-breakpoint
ALTER TABLE `sessions` DROP FOREIGN KEY `sessions_user_id_users_id_fk`;
--> statement-breakpoint
ALTER TABLE `sessions` DROP FOREIGN KEY `sessions_workspace_id_workspaces_id_fk`;
--> statement-breakpoint
ALTER TABLE `nf_databases` DROP FOREIGN KEY `nf_databases_workspace_id_workspaces_id_fk`;
--> statement-breakpoint
ALTER TABLE `nf_columns` DROP FOREIGN KEY `nf_columns_database_id_nf_databases_id_fk`;
--> statement-breakpoint
ALTER TABLE `records` DROP FOREIGN KEY `records_database_id_nf_databases_id_fk`;
--> statement-breakpoint
ALTER TABLE `record_index` DROP FOREIGN KEY `record_index_record_id_records_id_fk`;
--> statement-breakpoint
ALTER TABLE `record_index` DROP FOREIGN KEY `record_index_column_id_nf_columns_id_fk`;
--> statement-breakpoint
ALTER TABLE `nf_views` DROP FOREIGN KEY `nf_views_database_id_nf_databases_id_fk`;
--> statement-breakpoint
ALTER TABLE `nf_views` DROP FOREIGN KEY `nf_views_parent_view_id_nf_views_id_fk`;
--> statement-breakpoint
ALTER TABLE `nf_view_columns` DROP FOREIGN KEY `nf_view_columns_view_id_nf_views_id_fk`;
--> statement-breakpoint
ALTER TABLE `nf_view_cell_values` DROP FOREIGN KEY `nf_view_cell_values_column_id_nf_view_columns_id_fk`;
--> statement-breakpoint
ALTER TABLE `nf_view_cell_values` DROP FOREIGN KEY `nf_view_cell_values_record_id_records_id_fk`;
--> statement-breakpoint
ALTER TABLE `nf_view_forms` DROP FOREIGN KEY `nf_view_forms_view_id_nf_views_id_fk`;
--> statement-breakpoint
ALTER TABLE `nf_email_templates` DROP FOREIGN KEY `nf_email_templates_workspace_id_workspaces_id_fk`;
--> statement-breakpoint
ALTER TABLE `nf_email_templates` DROP FOREIGN KEY `nf_email_templates_view_id_nf_views_id_fk`;
--> statement-breakpoint
ALTER TABLE `nf_email_templates` DROP FOREIGN KEY `nf_email_templates_form_id_nf_view_forms_id_fk`;
--> statement-breakpoint
ALTER TABLE `nf_email_templates` DROP FOREIGN KEY `nf_email_templates_created_by_users_id_fk`;
--> statement-breakpoint
ALTER TABLE `action_runs` DROP FOREIGN KEY `action_runs_view_id_nf_views_id_fk`;
--> statement-breakpoint
ALTER TABLE `action_runs` DROP FOREIGN KEY `action_runs_database_id_nf_databases_id_fk`;
--> statement-breakpoint
ALTER TABLE `action_runs` DROP FOREIGN KEY `action_runs_workspace_id_workspaces_id_fk`;
--> statement-breakpoint
ALTER TABLE `action_runs` DROP FOREIGN KEY `action_runs_user_id_users_id_fk`;
--> statement-breakpoint
ALTER TABLE `action_runs` DROP FOREIGN KEY `action_runs_template_id_nf_email_templates_id_fk`;
--> statement-breakpoint
ALTER TABLE `action_messages` DROP FOREIGN KEY `action_messages_run_id_action_runs_id_fk`;
--> statement-breakpoint
ALTER TABLE `workspace_members` DROP PRIMARY KEY;
--> statement-breakpoint
ALTER TABLE `workspace_members` DROP INDEX `idx_members_user`;
--> statement-breakpoint
ALTER TABLE `sessions` DROP INDEX `idx_sessions_user`;
--> statement-breakpoint
ALTER TABLE `nf_databases` DROP INDEX `idx_databases_ws`;
--> statement-breakpoint
ALTER TABLE `nf_columns` DROP INDEX `uq_column_key`;
--> statement-breakpoint
ALTER TABLE `records` DROP INDEX `idx_records_db`;
--> statement-breakpoint
ALTER TABLE `record_index` DROP PRIMARY KEY;
--> statement-breakpoint
ALTER TABLE `record_index` DROP INDEX `idx_ri_num`;
--> statement-breakpoint
ALTER TABLE `record_index` DROP INDEX `idx_ri_str`;
--> statement-breakpoint
ALTER TABLE `record_index` DROP INDEX `idx_ri_trunc`;
--> statement-breakpoint
ALTER TABLE `jobs` DROP INDEX `idx_jobs_poll`;
--> statement-breakpoint
ALTER TABLE `nf_view_columns` DROP INDEX `uq_view_column_key`;
--> statement-breakpoint
ALTER TABLE `nf_view_cell_values` DROP PRIMARY KEY;
--> statement-breakpoint
ALTER TABLE `nf_view_cell_values` DROP INDEX `idx_vcv_record`;
--> statement-breakpoint
ALTER TABLE `nf_view_forms` DROP INDEX `uq_view_form_key`;
--> statement-breakpoint
ALTER TABLE `nf_email_templates` DROP INDEX `idx_templates_ws`;
--> statement-breakpoint
ALTER TABLE `action_runs` DROP INDEX `idx_runs_view`;
--> statement-breakpoint
ALTER TABLE `action_runs` DROP INDEX `idx_runs_ws`;
--> statement-breakpoint
ALTER TABLE `action_messages` DROP INDEX `idx_messages_run`;
--> statement-breakpoint
ALTER TABLE `action_messages` DROP INDEX `uq_message_run_record`;
--> statement-breakpoint
-- record_index is derived from records.data: empty it, rebuild every indexed column in the background.
TRUNCATE TABLE `record_index`;
--> statement-breakpoint
-- 5. swap the columns
ALTER TABLE `users` MODIFY `id` int unsigned NOT NULL;
--> statement-breakpoint
ALTER TABLE `users` DROP PRIMARY KEY, DROP COLUMN `id`, RENAME COLUMN `uid` TO `id`;
--> statement-breakpoint
ALTER TABLE `users` MODIFY `id` binary(16) NOT NULL FIRST, ADD PRIMARY KEY (`id`);
--> statement-breakpoint
ALTER TABLE `workspaces` MODIFY `id` int unsigned NOT NULL;
--> statement-breakpoint
ALTER TABLE `workspaces` DROP PRIMARY KEY, DROP COLUMN `id`, RENAME COLUMN `uid` TO `id`;
--> statement-breakpoint
ALTER TABLE `workspaces` MODIFY `id` binary(16) NOT NULL FIRST, ADD PRIMARY KEY (`id`);
--> statement-breakpoint
ALTER TABLE `nf_databases` MODIFY `id` int unsigned NOT NULL;
--> statement-breakpoint
ALTER TABLE `nf_databases` DROP PRIMARY KEY, DROP COLUMN `id`, RENAME COLUMN `uid` TO `id`;
--> statement-breakpoint
ALTER TABLE `nf_databases` MODIFY `id` binary(16) NOT NULL FIRST, ADD PRIMARY KEY (`id`);
--> statement-breakpoint
ALTER TABLE `nf_columns` MODIFY `id` int unsigned NOT NULL;
--> statement-breakpoint
ALTER TABLE `nf_columns` DROP PRIMARY KEY, DROP COLUMN `id`, RENAME COLUMN `uid` TO `id`;
--> statement-breakpoint
ALTER TABLE `nf_columns` MODIFY `id` binary(16) NOT NULL FIRST, ADD PRIMARY KEY (`id`);
--> statement-breakpoint
ALTER TABLE `records` MODIFY `id` bigint unsigned NOT NULL;
--> statement-breakpoint
ALTER TABLE `records` DROP PRIMARY KEY, DROP COLUMN `id`, RENAME COLUMN `uid` TO `id`;
--> statement-breakpoint
ALTER TABLE `records` MODIFY `id` binary(16) NOT NULL FIRST, ADD PRIMARY KEY (`id`);
--> statement-breakpoint
ALTER TABLE `jobs` MODIFY `id` bigint unsigned NOT NULL;
--> statement-breakpoint
ALTER TABLE `jobs` DROP PRIMARY KEY, DROP COLUMN `id`, RENAME COLUMN `uid` TO `id`;
--> statement-breakpoint
ALTER TABLE `jobs` MODIFY `id` binary(16) NOT NULL FIRST, ADD PRIMARY KEY (`id`);
--> statement-breakpoint
ALTER TABLE `nf_views` MODIFY `id` int unsigned NOT NULL;
--> statement-breakpoint
ALTER TABLE `nf_views` DROP PRIMARY KEY, DROP COLUMN `id`, RENAME COLUMN `uid` TO `id`;
--> statement-breakpoint
ALTER TABLE `nf_views` MODIFY `id` binary(16) NOT NULL FIRST, ADD PRIMARY KEY (`id`);
--> statement-breakpoint
ALTER TABLE `nf_view_columns` MODIFY `id` int unsigned NOT NULL;
--> statement-breakpoint
ALTER TABLE `nf_view_columns` DROP PRIMARY KEY, DROP COLUMN `id`, RENAME COLUMN `uid` TO `id`;
--> statement-breakpoint
ALTER TABLE `nf_view_columns` MODIFY `id` binary(16) NOT NULL FIRST, ADD PRIMARY KEY (`id`);
--> statement-breakpoint
ALTER TABLE `nf_view_forms` MODIFY `id` int unsigned NOT NULL;
--> statement-breakpoint
ALTER TABLE `nf_view_forms` DROP PRIMARY KEY, DROP COLUMN `id`, RENAME COLUMN `uid` TO `id`;
--> statement-breakpoint
ALTER TABLE `nf_view_forms` MODIFY `id` binary(16) NOT NULL FIRST, ADD PRIMARY KEY (`id`);
--> statement-breakpoint
ALTER TABLE `nf_email_templates` MODIFY `id` int unsigned NOT NULL;
--> statement-breakpoint
ALTER TABLE `nf_email_templates` DROP PRIMARY KEY, DROP COLUMN `id`, RENAME COLUMN `uid` TO `id`;
--> statement-breakpoint
ALTER TABLE `nf_email_templates` MODIFY `id` binary(16) NOT NULL FIRST, ADD PRIMARY KEY (`id`);
--> statement-breakpoint
ALTER TABLE `action_runs` MODIFY `id` int unsigned NOT NULL;
--> statement-breakpoint
ALTER TABLE `action_runs` DROP PRIMARY KEY, DROP COLUMN `id`, RENAME COLUMN `uid` TO `id`;
--> statement-breakpoint
ALTER TABLE `action_runs` MODIFY `id` binary(16) NOT NULL FIRST, ADD PRIMARY KEY (`id`);
--> statement-breakpoint
ALTER TABLE `action_messages` MODIFY `id` bigint unsigned NOT NULL;
--> statement-breakpoint
ALTER TABLE `action_messages` DROP PRIMARY KEY, DROP COLUMN `id`, RENAME COLUMN `uid` TO `id`;
--> statement-breakpoint
ALTER TABLE `action_messages` MODIFY `id` binary(16) NOT NULL FIRST, ADD PRIMARY KEY (`id`);
--> statement-breakpoint
ALTER TABLE `workspace_members` DROP COLUMN `workspace_id`, RENAME COLUMN `workspace_id_uid` TO `workspace_id`, DROP COLUMN `user_id`, RENAME COLUMN `user_id_uid` TO `user_id`;
--> statement-breakpoint
ALTER TABLE `workspace_members` MODIFY `workspace_id` binary(16) NOT NULL, MODIFY `user_id` binary(16) NOT NULL;
--> statement-breakpoint
ALTER TABLE `sessions` DROP COLUMN `user_id`, RENAME COLUMN `user_id_uid` TO `user_id`, DROP COLUMN `workspace_id`, RENAME COLUMN `workspace_id_uid` TO `workspace_id`;
--> statement-breakpoint
ALTER TABLE `sessions` MODIFY `user_id` binary(16) NOT NULL, MODIFY `workspace_id` binary(16) NULL;
--> statement-breakpoint
ALTER TABLE `nf_databases` DROP COLUMN `workspace_id`, RENAME COLUMN `workspace_id_uid` TO `workspace_id`;
--> statement-breakpoint
ALTER TABLE `nf_databases` MODIFY `workspace_id` binary(16) NOT NULL;
--> statement-breakpoint
ALTER TABLE `nf_columns` DROP COLUMN `database_id`, RENAME COLUMN `database_id_uid` TO `database_id`;
--> statement-breakpoint
ALTER TABLE `nf_columns` MODIFY `database_id` binary(16) NOT NULL;
--> statement-breakpoint
ALTER TABLE `records` DROP COLUMN `database_id`, RENAME COLUMN `database_id_uid` TO `database_id`;
--> statement-breakpoint
ALTER TABLE `records` MODIFY `database_id` binary(16) NOT NULL;
--> statement-breakpoint
ALTER TABLE `record_index` DROP COLUMN `record_id`, RENAME COLUMN `record_id_uid` TO `record_id`, DROP COLUMN `column_id`, RENAME COLUMN `column_id_uid` TO `column_id`;
--> statement-breakpoint
ALTER TABLE `record_index` MODIFY `record_id` binary(16) NOT NULL, MODIFY `column_id` binary(16) NOT NULL;
--> statement-breakpoint
ALTER TABLE `nf_views` DROP COLUMN `database_id`, RENAME COLUMN `database_id_uid` TO `database_id`, DROP COLUMN `parent_view_id`, RENAME COLUMN `parent_view_id_uid` TO `parent_view_id`;
--> statement-breakpoint
ALTER TABLE `nf_views` MODIFY `database_id` binary(16) NOT NULL, MODIFY `parent_view_id` binary(16) NULL;
--> statement-breakpoint
ALTER TABLE `nf_view_columns` DROP COLUMN `view_id`, RENAME COLUMN `view_id_uid` TO `view_id`;
--> statement-breakpoint
ALTER TABLE `nf_view_columns` MODIFY `view_id` binary(16) NOT NULL;
--> statement-breakpoint
ALTER TABLE `nf_view_cell_values` DROP COLUMN `column_id`, RENAME COLUMN `column_id_uid` TO `column_id`, DROP COLUMN `record_id`, RENAME COLUMN `record_id_uid` TO `record_id`;
--> statement-breakpoint
ALTER TABLE `nf_view_cell_values` MODIFY `column_id` binary(16) NOT NULL, MODIFY `record_id` binary(16) NOT NULL;
--> statement-breakpoint
ALTER TABLE `nf_view_forms` DROP COLUMN `view_id`, RENAME COLUMN `view_id_uid` TO `view_id`;
--> statement-breakpoint
ALTER TABLE `nf_view_forms` MODIFY `view_id` binary(16) NOT NULL;
--> statement-breakpoint
ALTER TABLE `nf_email_templates` DROP COLUMN `workspace_id`, RENAME COLUMN `workspace_id_uid` TO `workspace_id`, DROP COLUMN `view_id`, RENAME COLUMN `view_id_uid` TO `view_id`, DROP COLUMN `form_id`, RENAME COLUMN `form_id_uid` TO `form_id`, DROP COLUMN `created_by`, RENAME COLUMN `created_by_uid` TO `created_by`;
--> statement-breakpoint
ALTER TABLE `nf_email_templates` MODIFY `workspace_id` binary(16) NOT NULL, MODIFY `view_id` binary(16) NULL, MODIFY `form_id` binary(16) NULL, MODIFY `created_by` binary(16) NULL;
--> statement-breakpoint
ALTER TABLE `action_runs` DROP COLUMN `view_id`, RENAME COLUMN `view_id_uid` TO `view_id`, DROP COLUMN `database_id`, RENAME COLUMN `database_id_uid` TO `database_id`, DROP COLUMN `workspace_id`, RENAME COLUMN `workspace_id_uid` TO `workspace_id`, DROP COLUMN `user_id`, RENAME COLUMN `user_id_uid` TO `user_id`, DROP COLUMN `template_id`, RENAME COLUMN `template_id_uid` TO `template_id`;
--> statement-breakpoint
ALTER TABLE `action_runs` MODIFY `view_id` binary(16) NULL, MODIFY `database_id` binary(16) NOT NULL, MODIFY `workspace_id` binary(16) NOT NULL, MODIFY `user_id` binary(16) NULL, MODIFY `template_id` binary(16) NULL;
--> statement-breakpoint
ALTER TABLE `action_messages` DROP COLUMN `run_id`, RENAME COLUMN `run_id_uid` TO `run_id`, DROP COLUMN `record_id`, RENAME COLUMN `record_id_uid` TO `record_id`;
--> statement-breakpoint
ALTER TABLE `action_messages` MODIFY `run_id` binary(16) NOT NULL, MODIFY `record_id` binary(16) NULL;
--> statement-breakpoint
-- 6. keys and foreign keys again, with the names Drizzle uses
ALTER TABLE `workspace_members` ADD PRIMARY KEY (`workspace_id`, `user_id`);
--> statement-breakpoint
CREATE INDEX `idx_members_user` ON `workspace_members` (`user_id`);
--> statement-breakpoint
CREATE INDEX `idx_sessions_user` ON `sessions` (`user_id`);
--> statement-breakpoint
CREATE INDEX `idx_databases_ws` ON `nf_databases` (`workspace_id`, `updated_at`);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_column_key` ON `nf_columns` (`database_id`, `key`);
--> statement-breakpoint
CREATE INDEX `idx_records_db` ON `records` (`database_id`, `id`);
--> statement-breakpoint
ALTER TABLE `record_index` ADD PRIMARY KEY (`record_id`, `column_id`);
--> statement-breakpoint
CREATE INDEX `idx_ri_num` ON `record_index` (`column_id`, `num`, `record_id`);
--> statement-breakpoint
CREATE INDEX `idx_ri_str` ON `record_index` (`column_id`, `str`, `record_id`);
--> statement-breakpoint
CREATE INDEX `idx_ri_trunc` ON `record_index` (`column_id`, `trunc`, `record_id`);
--> statement-breakpoint
CREATE INDEX `idx_jobs_poll` ON `jobs` (`status`, `run_at`, `id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_view_column_key` ON `nf_view_columns` (`view_id`, `key`);
--> statement-breakpoint
ALTER TABLE `nf_view_cell_values` ADD PRIMARY KEY (`column_id`, `record_id`);
--> statement-breakpoint
CREATE INDEX `idx_vcv_record` ON `nf_view_cell_values` (`record_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_view_form_key` ON `nf_view_forms` (`view_id`, `key`);
--> statement-breakpoint
CREATE INDEX `idx_templates_ws` ON `nf_email_templates` (`workspace_id`, `view_id`);
--> statement-breakpoint
CREATE INDEX `idx_runs_view` ON `action_runs` (`view_id`);
--> statement-breakpoint
CREATE INDEX `idx_runs_ws` ON `action_runs` (`workspace_id`, `id`);
--> statement-breakpoint
CREATE INDEX `idx_messages_run` ON `action_messages` (`run_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_message_run_record` ON `action_messages` (`run_id`, `record_id`);
--> statement-breakpoint
ALTER TABLE `workspace_members` ADD CONSTRAINT `workspace_members_workspace_id_workspaces_id_fk` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `workspace_members` ADD CONSTRAINT `workspace_members_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `sessions` ADD CONSTRAINT `sessions_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `sessions` ADD CONSTRAINT `sessions_workspace_id_workspaces_id_fk` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `nf_databases` ADD CONSTRAINT `nf_databases_workspace_id_workspaces_id_fk` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `nf_columns` ADD CONSTRAINT `nf_columns_database_id_nf_databases_id_fk` FOREIGN KEY (`database_id`) REFERENCES `nf_databases`(`id`) ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `records` ADD CONSTRAINT `records_database_id_nf_databases_id_fk` FOREIGN KEY (`database_id`) REFERENCES `nf_databases`(`id`) ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `record_index` ADD CONSTRAINT `record_index_record_id_records_id_fk` FOREIGN KEY (`record_id`) REFERENCES `records`(`id`) ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `record_index` ADD CONSTRAINT `record_index_column_id_nf_columns_id_fk` FOREIGN KEY (`column_id`) REFERENCES `nf_columns`(`id`) ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `nf_views` ADD CONSTRAINT `nf_views_database_id_nf_databases_id_fk` FOREIGN KEY (`database_id`) REFERENCES `nf_databases`(`id`) ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `nf_views` ADD CONSTRAINT `nf_views_parent_view_id_nf_views_id_fk` FOREIGN KEY (`parent_view_id`) REFERENCES `nf_views`(`id`) ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `nf_view_columns` ADD CONSTRAINT `nf_view_columns_view_id_nf_views_id_fk` FOREIGN KEY (`view_id`) REFERENCES `nf_views`(`id`) ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `nf_view_cell_values` ADD CONSTRAINT `nf_view_cell_values_column_id_nf_view_columns_id_fk` FOREIGN KEY (`column_id`) REFERENCES `nf_view_columns`(`id`) ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `nf_view_cell_values` ADD CONSTRAINT `nf_view_cell_values_record_id_records_id_fk` FOREIGN KEY (`record_id`) REFERENCES `records`(`id`) ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `nf_view_forms` ADD CONSTRAINT `nf_view_forms_view_id_nf_views_id_fk` FOREIGN KEY (`view_id`) REFERENCES `nf_views`(`id`) ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `nf_email_templates` ADD CONSTRAINT `nf_email_templates_workspace_id_workspaces_id_fk` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `nf_email_templates` ADD CONSTRAINT `nf_email_templates_view_id_nf_views_id_fk` FOREIGN KEY (`view_id`) REFERENCES `nf_views`(`id`) ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `nf_email_templates` ADD CONSTRAINT `nf_email_templates_form_id_nf_view_forms_id_fk` FOREIGN KEY (`form_id`) REFERENCES `nf_view_forms`(`id`) ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `nf_email_templates` ADD CONSTRAINT `nf_email_templates_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `action_runs` ADD CONSTRAINT `action_runs_view_id_nf_views_id_fk` FOREIGN KEY (`view_id`) REFERENCES `nf_views`(`id`) ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `action_runs` ADD CONSTRAINT `action_runs_database_id_nf_databases_id_fk` FOREIGN KEY (`database_id`) REFERENCES `nf_databases`(`id`) ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `action_runs` ADD CONSTRAINT `action_runs_workspace_id_workspaces_id_fk` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `action_runs` ADD CONSTRAINT `action_runs_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `action_runs` ADD CONSTRAINT `action_runs_template_id_nf_email_templates_id_fk` FOREIGN KEY (`template_id`) REFERENCES `nf_email_templates`(`id`) ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `action_messages` ADD CONSTRAINT `action_messages_run_id_action_runs_id_fk` FOREIGN KEY (`run_id`) REFERENCES `action_runs`(`id`) ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
-- 7. rebuild the lookup index of every indexed column (src/lib/indexing.ts buildColumnIndex)
UPDATE `nf_columns` SET `index_status` = 'building', `index_error` = NULL WHERE `index_status` IN ('ready', 'building');
--> statement-breakpoint
INSERT INTO `jobs` (`id`, `type`, `payload`, `max_attempts`)
  SELECT UNHEX(CONCAT(LPAD(HEX(FLOOR(UNIX_TIMESTAMP(CURRENT_TIMESTAMP(3)) * 1000)), 12, '0'), '7', SUBSTR(HEX(RANDOM_BYTES(10)), 1, 3),
           HEX(128 | (ASCII(RANDOM_BYTES(1)) & 63)), SUBSTR(HEX(RANDOM_BYTES(8)), 1, 14))),
         'index.build', JSON_OBJECT('columnId', BIN_TO_UUID(c.`id`)), 2
  FROM `nf_columns` c WHERE c.`index_status` = 'building'
    AND NOT EXISTS (SELECT 1 FROM `jobs` j WHERE j.`type` = 'index.build' AND j.`status` IN ('queued', 'running')
      AND JSON_UNQUOTE(JSON_EXTRACT(j.`payload`, '$.columnId')) = BIN_TO_UUID(c.`id`));
