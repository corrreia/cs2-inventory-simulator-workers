CREATE TABLE `UserLoadout` (
	`createdAt` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`data` text NOT NULL,
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`updatedAt` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`userId` text NOT NULL,
	FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `UserLoadout_userId_idx` ON `UserLoadout` (`userId`);--> statement-breakpoint
ALTER TABLE `UserPreference` ADD `itemLanguage` text;--> statement-breakpoint
ALTER TABLE `User` ADD `activeLoadoutId` text REFERENCES UserLoadout(id) ON DELETE SET NULL;