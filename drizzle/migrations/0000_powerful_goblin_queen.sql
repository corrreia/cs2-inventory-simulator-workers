CREATE TABLE `ApiAuthToken` (
	`createdAt` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`credentialApiKey` text NOT NULL,
	`token` text PRIMARY KEY NOT NULL,
	`userId` text NOT NULL,
	FOREIGN KEY (`credentialApiKey`) REFERENCES `ApiCredential`(`apiKey`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `ApiAuthToken_userId_idx` ON `ApiAuthToken` (`userId`);--> statement-breakpoint
CREATE TABLE `ApiCredential` (
	`apiKey` text PRIMARY KEY NOT NULL,
	`comment` text,
	`createdAt` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`scope` text,
	`updatedAt` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `GroupRule` (
	`groupId` text NOT NULL,
	`name` text NOT NULL,
	`value` text NOT NULL,
	PRIMARY KEY(`groupId`, `name`),
	FOREIGN KEY (`groupId`) REFERENCES `Group`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`name`) REFERENCES `Rule`(`name`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `Group` (
	`id` text PRIMARY KEY NOT NULL,
	`priority` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `Rule` (
	`name` text PRIMARY KEY NOT NULL,
	`type` text DEFAULT 'string' NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `UserGroup` (
	`groupId` text NOT NULL,
	`userId` text NOT NULL,
	PRIMARY KEY(`groupId`, `userId`),
	FOREIGN KEY (`groupId`) REFERENCES `Group`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `UserInventoryRecovery` (
	`changes` text,
	`createdAt` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`id` text PRIMARY KEY NOT NULL,
	`rawInventory` text NOT NULL,
	`reason` text NOT NULL,
	`userId` text NOT NULL,
	FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `UserInventoryRecovery_userId_idx` ON `UserInventoryRecovery` (`userId`);--> statement-breakpoint
CREATE TABLE `UserPreference` (
	`background` text,
	`hideFilters` text,
	`hideFreeItems` text,
	`hideNewItemLabel` text,
	`language` text,
	`prefer2dStickerEditor` text,
	`statsForNerds` text,
	`userId` text PRIMARY KEY NOT NULL,
	FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `UserRule` (
	`name` text NOT NULL,
	`userId` text NOT NULL,
	`value` text NOT NULL,
	PRIMARY KEY(`name`, `userId`),
	FOREIGN KEY (`name`) REFERENCES `Rule`(`name`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `User` (
	`id` text PRIMARY KEY NOT NULL,
	`avatar` text NOT NULL,
	`createdAt` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`inventoryRevision` integer DEFAULT 0 NOT NULL,
	`lastSeenAt` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`name` text NOT NULL,
	`rawInventory` text,
	`syncedAt` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updatedAt` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `User_syncedAt_idx` ON `User` (`syncedAt`);