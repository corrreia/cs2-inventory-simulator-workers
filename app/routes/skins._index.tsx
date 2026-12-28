/*---------------------------------------------------------------------------------------------
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ClientOnly } from "remix-utils/client-only";
import { SkinsBrowser } from "~/components/skins-browser";
import { middleware } from "~/middleware.server";
import { getMetaTitle } from "~/root-meta";
import type { Route } from "./+types/skins._index";

export const meta = getMetaTitle("HeaderSkinsLabel");

export async function loader({ request }: Route.LoaderArgs) {
  await middleware(request);
  return null;
}

export default function SkinsPage() {
  return <ClientOnly children={() => <SkinsBrowser />} />;
}
