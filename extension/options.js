const extensionApi = globalThis.browser ?? globalThis.chrome;
const tokenField = document.getElementById("token");
const enabledField = document.getElementById("enabled");
const captureTermsField = document.getElementById("capture-terms");
const status = document.getElementById("status");

const DEFAULT_API_URL = "https://trailmark-49df.onrender.com";

async function loadSettings() {
  try {
    const [local, managed] = await Promise.all([
      extensionApi.storage.local.get([
        "deviceToken",
        "collectionEnabled",
        "captureSearchTerms",
        "apiUrl"
      ]),
      (
        extensionApi.storage.managed?.get([
          "deviceToken",
          "collectionEnabled",
          "captureSearchTerms",
          "apiUrl"
        ]) ?? Promise.resolve({})
      ).catch(() => ({}))
    ]);

    const managedToken = Object.prototype.hasOwnProperty.call(
      managed, "deviceToken"
    );

    const managedApiUrl = Object.prototype.hasOwnProperty.call(
      managed, "apiUrl"
    );

    const managedCollectionEnabled = Object.prototype.hasOwnProperty.call(
      managed, "collectionEnabled"
    );

    const managedCaptureTerms = Object.prototype.hasOwnProperty.call(
      managed, "captureSearchTerms"
    );

    tokenField.value = managedToken ? "" : (local.deviceToken || "");

    tokenField.placeholder = managedToken
      ? "Configured by administrator policy"
      : "Admin/dev fallback only";

    enabledField.checked =
      managed.collectionEnabled ?? local.collectionEnabled ?? true;

    captureTermsField.checked =
      managed.captureSearchTerms ?? local.captureSearchTerms ?? false;

    tokenField.disabled = managedToken;
    enabledField.disabled = managedCollectionEnabled;
    captureTermsField.disabled = managedCaptureTerms;

    if (!managedApiUrl && !local.apiUrl) {
      await extensionApi.storage.local.set({
        apiUrl: DEFAULT_API_URL
      });
    }

    status.textContent = managedToken || managedApiUrl
      ? "Settings managed by IT take precedence. Local settings are for administrator testing only."
      : "For administrator testing only. IT-managed deployment is recommended.";

  } catch (error) {
    console.error("Failed to load collector settings:", error);
    status.textContent = "Unable to load settings.";
    status.style.color = "#a33";
  }
}

document.getElementById("save").addEventListener("click", async () => {
  try {
    const settings = {
      collectionEnabled: enabledField.checked,
      captureSearchTerms: captureTermsField.checked
    };

    if (!tokenField.disabled) {
      settings.deviceToken = tokenField.value.trim();
    }

    await extensionApi.storage.local.set(settings);

    await extensionApi.storage.local.remove([
      "enrollmentCode",
      "claimedEnrollmentCode"
    ]);

    status.style.color = "#43815f";
    status.textContent = settings.deviceToken
      ? "Settings saved successfully."
      : "Settings saved. Collection requires an administrator-provisioned device token.";

  } catch (error) {
    console.error("Failed to save collector settings:", error);
    status.style.color = "#a33";
    status.textContent = "Unable to save settings. Check the console.";
  }
});

loadSettings();
