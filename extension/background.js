const DEFAULT_API = "http://127.0.0.1:5000";
const extensionApi = globalThis.browser ?? globalThis.chrome;

extensionApi.storage.local.remove(["enrollmentCode", "claimedEnrollmentCode"])
  .catch((error) => console.warn("Could not clear obsolete enrollment settings.", error));

function detectedBrowser() {
  const brands = globalThis.navigator.userAgentData?.brands || [];
  if (brands.some(({ brand }) => brand === "Microsoft Edge")) return "Microsoft Edge";
  if (brands.some(({ brand }) => brand === "Google Chrome")) return "Google Chrome";

  const userAgent = globalThis.navigator.userAgent || "";
  if (/\bEdg(?:A|iOS)?\//.test(userAgent)) return "Microsoft Edge";
  if (/\bChrome\//.test(userAgent)) return "Google Chrome";
  return null;
}

function apiEndpoint(apiUrl, route) {
  const endpoint = new URL(apiUrl);
  const apiRoot = endpoint.pathname.replace(/\/api(?:\/.*)?$/, "").replace(/\/$/, "");
  endpoint.pathname = `${apiRoot}/api/${route}`;
  endpoint.search = "";
  endpoint.hash = "";
  return endpoint;
}

function isAllowedApiEndpoint(endpoint) {
  return endpoint.protocol === "https:" || endpoint.hostname === "127.0.0.1" || endpoint.hostname === "localhost";
}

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
  const browser = detectedBrowser();
  if (!browser) {
    console.warn("Trailmark collector could not identify a supported browser.");
    return;
  }
  try {
    const { deviceToken, collectionEnabled, captureSearchTerms, apiUrl, excludedDomains } = await settings();
    if (!collectionEnabled || !deviceToken) return;
    const pageUrl = new URL(event.url);
    const hostname = pageUrl.hostname.toLowerCase().replace(/\.$/, "");
    if (Array.isArray(excludedDomains) && excludedDomains.some((item) => {
      const excluded = String(item).trim().toLowerCase().replace(/^\.|\.$/g, "");
      return excluded && (hostname === excluded || hostname.endsWith(`.${excluded}`));
    })) return;
    const endpoint = apiEndpoint(apiUrl, "visits");
    if (!isAllowedApiEndpoint(endpoint)) return;
    const tab = await extensionApi.tabs.get(event.tabId).catch(() => null);
    const response = await fetch(endpoint.toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Device-Token": deviceToken },
      body: JSON.stringify({
        url: event.url,
        domain: hostname,
        browser,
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
    console.warn("Trailmark collector request failed.", error);
  }
}

extensionApi.webNavigation.onCommitted.addListener(recordNavigation);
extensionApi.webNavigation.onHistoryStateUpdated.addListener(recordNavigation);
extensionApi.webNavigation.onReferenceFragmentUpdated.addListener(recordNavigation);
