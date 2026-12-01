const extensionApi = globalThis.browser ?? globalThis.chrome;
const tokenField = document.getElementById("token");
const enabledField = document.getElementById("enabled");
const captureTermsField = document.getElementById("capture-terms");
const status = document.getElementById("status");

Promise.all([
  extensionApi.storage.local.get(["deviceToken", "collectionEnabled", "captureSearchTerms", "apiUrl"]),
  (extensionApi.storage.managed?.get(["deviceToken", "collectionEnabled", "captureSearchTerms", "apiUrl"]) ?? Promise.resolve({})).catch(() => ({}))
]).then(([local, managed]) => {
  const managedToken = Object.prototype.hasOwnProperty.call(managed, "deviceToken");
  tokenField.value = managedToken ? "" : (local.deviceToken || "");
  tokenField.placeholder = managedToken ? "Configured by administrator policy" : "Admin/dev fallback only";
  enabledField.checked = managed.collectionEnabled ?? local.collectionEnabled ?? true;
  captureTermsField.checked = managed.captureSearchTerms ?? local.captureSearchTerms ?? false;
  for (const field of [tokenField, enabledField, captureTermsField]) field.disabled = managedToken;
  document.getElementById("save").disabled = managedToken;
  status.textContent = managedToken ? "This browser is configured by IT policy." : "For administrator testing only. IT-managed deployment is recommended.";
});

document.getElementById("save").addEventListener("click", async () => {
  const deviceToken = tokenField.value.trim();
  await extensionApi.storage.local.set({ deviceToken, collectionEnabled: enabledField.checked, captureSearchTerms: captureTermsField.checked });
  await extensionApi.storage.local.remove(["enrollmentCode", "claimedEnrollmentCode"]);
  status.textContent = deviceToken
    ? "Settings saved."
    : "Settings saved. Collection will remain paused until a device token is added.";
});
