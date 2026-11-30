const DEFAULT_API = "http://127.0.0.1:5000";
const extensionApi = globalThis.browser ?? globalThis.chrome;

async function settings() {
  const local = await extensionApi.storage.local.get(["deviceToken", "collectionEnabled", "captureSearchTerms", "apiUrl", "excludedDomains"]);
  let managed = {};
  try { managed = await extensionApi.storage.managed?.get(["deviceToken", "collectionEnabled", "captureSearchTerms", "apiUrl", "excludedDomains"]) ?? {}; } catch { /* Managed storage is optional for development. */ }
  return {
    deviceToken: Object.prototype.hasOwnProperty.call(managed, "deviceToken") ? managed.deviceToken : (local.deviceToken || ""),
    collectionEnabled: managed.collectionEnabled ?? local.collectionEnabled ?? true,
    captureSearchTerms: managed.captureSearchTerms ?? local.captureSearchTerms ?? false,
    apiUrl: Object.prototype.hasOwnProperty.call(managed, "apiUrl") ? managed.apiUrl : (local.apiUrl || DEFAULT_API),
    excludedDomains: managed.excludedDomains ?? local.excludedDomains ?? []
  };
}

async function recordNavigation(event) {
  if (event.frameId !== 0 || event.tabId < 0 || !/^https?:\/\//i.test(event.url)) return;
  try {
    const { deviceToken, collectionEnabled, captureSearchTerms, apiUrl, excludedDomains } = await settings();
    if (!collectionEnabled || !deviceToken) return;
    const pageUrl = new URL(event.url);
    const hostname = pageUrl.hostname.toLowerCase().replace(/\.$/, "");
    if (Array.isArray(excludedDomains) && excludedDomains.some((item) => {
      const excluded = String(item).trim().toLowerCase().replace(/^\.|\.$/g, "");
      return excluded && (hostname === excluded || hostname.endsWith(`.${excluded}`));
    })) return;
    const endpoint = new URL(apiUrl);
    if (endpoint.protocol !== "https:" && endpoint.hostname !== "127.0.0.1" && endpoint.hostname !== "localhost") return;
    endpoint.pathname = endpoint.pathname.endsWith("/api/visits")
      ? endpoint.pathname
      : `${endpoint.pathname.replace(/\/$/, "")}/api/visits`;
    const tab = await extensionApi.tabs.get(event.tabId).catch(() => null);
    const response = await fetch(endpoint.toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Device-Token": deviceToken },
      body: JSON.stringify({
        url: event.url,
        domain: hostname,
        title: tab?.title || "",
        transition: event.transitionType || "historyStateUpdated",
        visited_at: new Date(event.timeStamp).toISOString(),
        capture_search_terms: captureSearchTerms
      })
    });
    if (!response.ok && response.status !== 429) {
      console.warn(`Trailmark collector request rejected (${response.status}). Check its device token and server.`);
    }
  } catch (error) {
    console.warn("Trailmark collector could not reach its configured local service.");
  }
}

extensionApi.webNavigation.onCommitted.addListener(recordNavigation);
extensionApi.webNavigation.onHistoryStateUpdated.addListener(recordNavigation);
extensionApi.webNavigation.onReferenceFragmentUpdated.addListener(recordNavigation);
