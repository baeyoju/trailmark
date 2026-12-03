const extensionApi = globalThis.browser ?? globalThis.chrome;
const tokenField = document.getElementById("token");
const apiUrlField = document.getElementById("api-url");
const enabledField = document.getElementById("enabled");
const captureTermsField = document.getElementById("capture-terms");
const status = document.getElementById("status");

Promise.all([
  extensionApi.storage.local.get(["deviceToken", "collectionEnabled", "captureSearchTerms", "apiUrl"]),
  (extensionApi.storage.managed?.get(["deviceToken", "collectionEnabled", "captureSearchTerms", "apiUrl"]) ?? Promise.resolve({})).catch(() => ({}))
]).then(([local, managed]) => {
  const managedToken = Object.prototype.hasOwnProperty.call(managed, "deviceToken");
  const managedApiUrl = Object.prototype.hasOwnProperty.call(managed, "apiUrl");
  const managedCollectionEnabled = Object.prototype.hasOwnProperty.call(managed, "collectionEnabled");
  const managedCaptureTerms = Object.prototype.hasOwnProperty.call(managed, "captureSearchTerms");
  tokenField.value = managedToken ? "" : (local.deviceToken || "");
  tokenField.placeholder = managedToken ? "Configured by administrator policy" : "Admin/dev fallback only";
  apiUrlField.value = managedApiUrl ? managed.apiUrl : (local.apiUrl || "https://trailmark-49df.onrender.com");
  apiUrlField.placeholder = managedApiUrl ? "Configured by administrator policy" : "https://trailmark-49df.onrender.com";
  enabledField.checked = managed.collectionEnabled ?? local.collectionEnabled ?? true;
  captureTermsField.checked = managed.captureSearchTerms ?? local.captureSearchTerms ?? false;
  tokenField.disabled = managedToken;
  apiUrlField.disabled = managedApiUrl;
  enabledField.disabled = managedCollectionEnabled;
  captureTermsField.disabled = managedCaptureTerms;
  status.textContent = managedToken || managedApiUrl
    ? "Settings managed by IT take precedence. Local settings are for administrator testing only."
    : "For administrator testing only. IT-managed deployment is recommended.";
});

document.getElementById("save").addEventListener("click", async () => {
  const deviceToken = tokenField.value.trim();
  const apiUrl = apiUrlField.value.trim();
  let endpoint;
  try {
    endpoint = new URL(apiUrl);
  } catch {
    status.textContent = "Enter a valid Trailmark API URL.";
    status.style.color = "#a33";
    return;
  }
  const isLoopback = endpoint.hostname === "127.0.0.1" || endpoint.hostname === "localhost";
  if (!["http:", "https:"].includes(endpoint.protocol) || (endpoint.protocol !== "https:" && !isLoopback) || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    status.textContent = "Use your HTTPS API URL for LAN servers. HTTP is allowed only for localhost.";
    status.style.color = "#a33";
    return;
  }
  await extensionApi.storage.local.set({ deviceToken, apiUrl, collectionEnabled: enabledField.checked, captureSearchTerms: captureTermsField.checked });
  await extensionApi.storage.local.remove(["enrollmentCode", "claimedEnrollmentCode"]);
  status.style.color = "#43815f";
  status.textContent = deviceToken
    ? "Settings saved. Verify the API URL and token for this browser profile."
    : "Settings saved. Collection will remain paused until a device token is added.";
});
