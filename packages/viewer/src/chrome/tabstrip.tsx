/**
 * Viewer tab strip.
 * (Gateway half P2-TABS-G = gateway/src/session/tabs.ts, browser domain.)
 * Renders `tabs` Down msgs; sends `nav` driver-only tab controls.
 */
import type { Down, TabId, TabMeta, Up } from "@mirror/protocol";

type ChromeState = Extract<Down, { t: "chrome" }>;
type TabNav = Extract<Up, { t: "nav" }>;

export interface TabStripProps {
  tabs: readonly TabMeta[];
  canManage?: boolean;
  canPin?: boolean;
  chromeByTab?: Readonly<Record<TabId, ChromeState | undefined>>;
  send(message: TabNav): void;
  onActivate?(tab: TabId): void;
}

export function TabStrip({
  tabs,
  chromeByTab = {},
  send,
  onActivate,
  canManage = true,
  canPin = canManage,
}: TabStripProps) {
  const activeTab = tabs.find((tab) => tab.active);
  const pinned = activeTab?.pinned === true;
  const reserved = activeTab?.reserved === true;
  const visible = activeTab && pinned ? [activeTab] : tabs;
  const activate = (tab: TabId) => {
    onActivate?.(tab);
    send({ t: "nav", tab, action: "activate" });
  };

  return (
    <nav id="tabstrip" aria-label="Browser tabs" data-pinned={pinned || undefined}>
      <div role="tablist">
        {visible.map((tab) => {
          const chrome = chromeByTab[tab.id];
          const url = chrome?.url ?? tab.url;
          const loading = chrome?.loading ?? false;
          const label = tab.title || url || "New tab";
          return (
            <div
              className="browser-tab"
              data-active={tab.active || undefined}
              data-loading={loading || undefined}
              key={tab.id}
            >
              <button
                className="tab-activate"
                type="button"
                role="tab"
                aria-selected={tab.active}
                aria-controls="mirror-host"
                title={url}
                disabled={!canManage || pinned}
                onClick={() => activate(tab.id)}
              >
                {tab.favicon === undefined ? (
                  <span className="tab-favicon-placeholder" aria-hidden="true" />
                ) : (
                  <img
                    className="tab-favicon"
                    src={tab.favicon}
                    alt=""
                    onLoad={(event) => {
                      event.currentTarget.hidden = false;
                    }}
                    onError={(event) => {
                      // The asset proxy intentionally preserves upstream failures. Hide the
                      // browser's broken-image glyph when a site's icon cannot be fetched.
                      event.currentTarget.hidden = true;
                    }}
                  />
                )}
                <span className="tab-title">{label}</span>
                <span className="tab-loading" aria-label={loading ? "Loading" : undefined} />
              </button>
              {!pinned && !tab.reserved && (
                <button
                  disabled={!canManage}
                  className="tab-close"
                  type="button"
                  aria-label={`Close ${label}`}
                  onClick={() => send({ t: "nav", tab: tab.id, action: "close" })}
                >
                  ×
                </button>
              )}
            </div>
          );
        })}
      </div>
      {activeTab && (
        <button
          id="pin-tab"
          type="button"
          aria-pressed={pinned}
          title={
            reserved
              ? "Pinned on another device. Switch tabs to take control."
              : pinned
                ? "Follow the shared tab again"
                : "Keep this tab active on this device"
          }
          disabled={!canPin || reserved}
          onClick={() => send({ t: "nav", action: pinned ? "unpin" : "pin", tab: activeTab.id })}
        >
          <svg
            viewBox="0 0 24 24"
            width="16"
            height="16"
            aria-hidden="true"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="M6 3h12m-2 0v7l3 4v1H5v-1l3-4V3m4 12v6" />
          </svg>
          {reserved ? "In use" : pinned ? "Unpin" : "Pin tab"}
        </button>
      )}
      {!pinned && (
        <button
          disabled={!canManage}
          id="new-tab"
          type="button"
          aria-label="New tab"
          onClick={() => send({ t: "nav", tab: activeTab?.id ?? "", action: "newtab" })}
        >
          +
        </button>
      )}
    </nav>
  );
}
