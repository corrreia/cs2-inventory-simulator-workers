/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect } from "react";
import type {
  LinksFunction,
  LoaderFunctionArgs,
  ShouldRevalidateFunctionArgs
} from "react-router";
import {
  data,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useLoaderData,
  useMatches
} from "react-router";
import { ClientOnly } from "remix-utils/client-only";
import { findRequestUser } from "./auth.server";
import { AppProvider } from "./components/app-context";
import { Background } from "./components/background";
import { CloudflareAnalyticsScript } from "./components/cloudflare-analytics-script";
import { Console } from "./components/console";
import { ErrorAlert } from "./components/error-alert";
import { Footer } from "./components/footer";
import { Header } from "./components/header";
import { useRootLayout } from "./components/hooks/use-root-layout";
import { Inventory } from "./components/inventory";
import { LoadoutEditor } from "./components/loadout-editor";
import { Splash } from "./components/splash";
import { SyncIndicator } from "./components/sync-indicator";
import { SyncWarn } from "./components/sync-warn";
import { installInterfaceSounds } from "./interface-sounds";
import {
  ASSETS_BASE_URL,
  CLOUDFLARE_ANALYTICS_TOKEN,
  SOURCE_COMMIT
} from "./env.server";
import { middleware } from "./middleware.server";
import { getClientRules } from "./models/rule";
import { steamCallbackUrl } from "./models/rule.server";
import { getUserLoadouts } from "./models/user-loadout.server";
import { loadOrCreateUserInventory } from "./models/user.server";
import { getBackground } from "./preferences/background.server";
import { getLanguage } from "./preferences/language.server";
import { getToggleable } from "./preferences/toggleable.server";
import { getSeoLinks, getSeoMeta, getSeoOverrides } from "./root-seo";
import { getSession } from "./session.server";
import { nonEmptyString } from "./shared/misc";
import styles from "./tailwind.css?url";

export const links: LinksFunction = () => [
  { rel: "stylesheet", href: styles },
  { rel: "manifest", href: "/app.webmanifest" }
];

export function shouldRevalidate({
  currentUrl,
  nextUrl
}: ShouldRevalidateFunctionArgs) {
  if (currentUrl.pathname === "/craft") {
    return false;
  }
  if (currentUrl.pathname === "/" && nextUrl.pathname === "/") {
    return false;
  }
  return true;
}

export async function loader({ request }: LoaderFunctionArgs) {
  await middleware(request);
  const session = await getSession(request.headers.get("Cookie"));
  const user = await findRequestUser(request);
  const ipCountry = request.headers.get("CF-IPCountry");
  const { origin: appUrl, host: appSiteName } = new URL(
    await steamCallbackUrl.get()
  );
  const clientRules = await getClientRules(user?.id);
  return data({
    rules: {
      ...clientRules,
      assetsBaseUrl: nonEmptyString(ASSETS_BASE_URL),
      cloudflareAnalyticsToken: nonEmptyString(CLOUDFLARE_ANALYTICS_TOKEN),
      sourceCommit: SOURCE_COMMIT,
      meta: { appUrl, appSiteName }
    },
    preferences: {
      ...(await getBackground(session)),
      ...(await getLanguage(session, ipCountry)),
      ...(await getToggleable(session))
    },
    user:
      user === undefined
        ? undefined
        : {
            ...user,
            inventory:
              user.inventory !== null
                ? (
                    await loadOrCreateUserInventory(user.id, user.inventory, {
                      maxItems: clientRules.inventoryMaxItems,
                      storageUnitMaxItems:
                        clientRules.inventoryStorageUnitMaxItems
                    })
                  ).getData()
                : null,
            loadouts: await getUserLoadouts(user.id)
          }
  });
}

export default function App() {
  const appProps = useLoaderData<typeof loader>();
  const { background, page, profile } = useRootLayout();
  const seoOverrides = getSeoOverrides(useMatches());

  useEffect(() => installInterfaceSounds(), []);

  return (
    <AppProvider {...appProps}>
      <html
        className="scrollbar-gutter-stable"
        data-item-language={
          appProps.preferences.itemLanguage ?? appProps.preferences.language
        }
        data-language={appProps.preferences.language}
        lang={appProps.preferences.lang}
        onContextMenu={(event) => event.preventDefault()}
      >
        <head>
          <meta charSet="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <Meta />
          <Links />
          <link
            rel="icon"
            href={appProps.rules.appFaviconUrl || "/favicon.ico"}
            type={appProps.rules.appFaviconMimeType || "image/x-icon"}
          />
          {getSeoLinks(appProps.rules).map((attributes, index) => (
            <link key={index} {...attributes} />
          ))}
          {getSeoMeta(appProps.rules, seoOverrides).map((attributes, index) => (
            <meta key={index} {...attributes} />
          ))}
        </head>
        <body className="overflow-y-scroll bg-stone-800">
          <Splash />
          {background && (
            <Background background={appProps.preferences.background} />
          )}
          <Console />
          <SyncWarn />
          <Header
            profile={profile}
            showInventoryFilter={page === "inventory"}
          />
          {page === "inventory" && <Inventory />}
          {page === "loadout" && (
            <ClientOnly children={() => <LoadoutEditor />} />
          )}
          <Outlet />
          <Footer />
          <SyncIndicator />
          <ScrollRestoration />

          <CloudflareAnalyticsScript
            token={appProps.rules.cloudflareAnalyticsToken}
          />
          <ErrorAlert />
          <Scripts />
        </body>
      </html>
    </AppProvider>
  );
}

export { ErrorBoundary } from "~/components/error-boundary";
