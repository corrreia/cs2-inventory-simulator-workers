/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { env } from "cloudflare:workers";

export const {
  ASSETS_BASE_URL,
  CLOUDFLARE_ANALYTICS_TOKEN,
  SESSION_SECRET,
  SOURCE_COMMIT,
  STEAM_API_KEY,
  STEAM_CALLBACK_URL,
  VIEWER_ASSETS_BASE_URL,
  VIEWER_EMBED_URL,
  VIEWER_KEY
} = env;
