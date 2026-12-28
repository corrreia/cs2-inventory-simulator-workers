/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ClientOnly } from "remix-utils/client-only";
import {
  ApiActionResyncData,
  ApiActionResyncUrl
} from "~/routes/api.action.resync._index";
import { getJson, retryOnNetworkError } from "~/shared/fetch";
import { loadOrCreateInventory } from "~/shared/inventory";
import { detachMissingItems } from "~/shared/user-loadouts";
import { sync } from "~/sync";
import {
  useAppContext,
  useInventory,
  useRules,
  useTranslate,
  useUser
} from "./app-context";
import { FillSpinner } from "./fill-spinner";
import { Modal, ModalHeader } from "./modal";
import { ModalButton } from "./modal-button";

const CHECK_INTERVAL_MS = 20_000;

function hasPendingSync() {
  return sync.isSyncing || sync.queue.length > 0;
}

export function SyncIndicator() {
  const translate = useTranslate();
  const { inventoryMaxItems, inventoryStorageUnitMaxItems } = useRules();
  const [, setInventory] = useInventory();
  const isSignedIn = useUser() !== undefined;
  const { setLoadouts } = useAppContext();
  const [opacity, setOpacity] = useState(0);
  const [showSyncErrorModal, setShowSyncErrorModal] = useState(false);
  const [disableContinueButton, setDisableContinueButton] = useState(false);

  function handleClose() {
    setShowSyncErrorModal(false);
  }

  useEffect(() => {
    let isActive = true;
    function handleSyncStart() {
      setOpacity(1);
    }
    function handleSyncEnd() {
      setOpacity(0);
    }
    async function handleSyncError() {
      setDisableContinueButton(true);
      setShowSyncErrorModal(true);
      applyResync(
        await retryOnNetworkError(() =>
          getJson<ApiActionResyncData>(ApiActionResyncUrl)
        )
      );
      setDisableContinueButton(false);
    }
    function applyResync({
      syncedAt,
      inventory,
      loadouts
    }: ApiActionResyncData) {
      const resyncedInventory = loadOrCreateInventory(inventory, {
        maxItems: inventoryMaxItems,
        storageUnitMaxItems: inventoryStorageUnitMaxItems
      });
      setInventory(resyncedInventory);
      setLoadouts(detachMissingItems(loadouts, resyncedInventory));
      sync.syncedAt = syncedAt;
    }
    // Skins picked in the game show here without reloading the page.
    async function checkForChanges() {
      const since = sync.syncedAt;
      if (
        !isSignedIn ||
        document.visibilityState !== "visible" ||
        hasPendingSync()
      ) {
        return;
      }
      try {
        const response = await fetch(`${ApiActionResyncUrl}?since=${since}`);
        if (response.status !== 200 || response.redirected) {
          return;
        }
        const data = (await response.json()) as ApiActionResyncData;
        // Something changed here meanwhile: that comes first.
        if (isActive && sync.syncedAt === since && !hasPendingSync()) {
          applyResync(data);
        }
      } catch {
        // The next check tries again.
      }
    }
    const checkInterval = setInterval(checkForChanges, CHECK_INTERVAL_MS);
    document.addEventListener("visibilitychange", checkForChanges);
    sync.addEventListener("syncstart", handleSyncStart);
    sync.addEventListener("syncend", handleSyncEnd);
    sync.addEventListener("syncerror", handleSyncError);
    return () => {
      isActive = false;
      clearInterval(checkInterval);
      document.removeEventListener("visibilitychange", checkForChanges);
      sync.removeEventListener("syncstart", handleSyncStart);
      sync.removeEventListener("syncend", handleSyncEnd);
      sync.removeEventListener("syncerror", handleSyncError);
    };
  }, [isSignedIn]);

  return (
    <ClientOnly
      children={() =>
        createPortal(
          <>
            <div
              className="pointer-events-none fixed right-8 bottom-8 transition-all"
              style={{ opacity }}
            >
              <FillSpinner />
            </div>
            {showSyncErrorModal && (
              <Modal>
                <ModalHeader title={translate("SyncErrorTitle")} />
                <p className="mt-2 px-4">{translate("SyncErrorDesc")}</p>
                <div className="my-6 mt-4 flex justify-center px-4">
                  <ModalButton
                    disabled={disableContinueButton}
                    onClick={handleClose}
                    variant="primary"
                    children={
                      disableContinueButton ? (
                        <span className="inline-block">
                          <FillSpinner />
                        </span>
                      ) : (
                        translate("GenericOK")
                      )
                    }
                  />
                </div>
              </Modal>
            )}
          </>,
          document.body
        )
      }
    />
  );
}
