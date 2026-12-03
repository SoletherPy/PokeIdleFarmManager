const token = new URLSearchParams(location.search).get("token") || "";
const apiHeaders = { "Content-Type": "application/json", ...(token ? { "X-Access-Token": token } : {}) };
const localeStorageKey = "pokeidle-farm-manager-locale";
let config; let messages = {}; let englishMessages = {}; let availableLocales = {}; let toastTimer;
let browserFeedbackState = { key: "browser.feedbackDefault", values: {}, error: false };

function t(key, values = {}) {
  return (messages[key] || englishMessages[key] || key).replace(/\{(\w+)\}/g, (_, name) => values[name] ?? `{${name}}`);
}

function translateApiError(message) {
  const knownErrors = {
    "Unauthorized": "error.unauthorized",
    "Enter the official game URL, including https://.": "error.urlRequired",
    "Select a valid browser executable before launching.": "error.browserRequired",
    "Unknown account slot.": "error.unknownAccount",
    "Request body is too large.": "error.bodyTooLarge",
    "Choose a supported browser before auto-detecting it.": "error.browserUnsupported",
  };
  if (knownErrors[message]) return t(knownErrors[message]);
  const missingBrowser = message.match(/^Could not find (.+) automatically\./);
  if (missingBrowser) return t("browser.notFound", { browser: missingBrowser[1] });
  return message || t("error.requestFailed");
}

async function api(path, options = {}) {
  const response = await fetch(path, { ...options, headers: { ...apiHeaders, ...(options.headers || {}) } });
  const data = await response.json();
  if (!response.ok) throw new Error(translateApiError(data.error));
  return data;
}

function showToast(message, error = false) {
  const toast = document.querySelector("#toast");
  toast.textContent = message;
  toast.className = `toast show${error ? " error" : ""}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.className = "toast"; }, 4500);
}

function setBrowserFeedback(message, error = false) {
  browserFeedbackState = { message, error };
  const feedback = document.querySelector("#browser-feedback");
  feedback.textContent = message;
  feedback.classList.toggle("error", error);
}

function setTranslatedBrowserFeedback(key, values = {}, error = false) {
  browserFeedbackState = { key, values, error };
  const feedback = document.querySelector("#browser-feedback");
  feedback.textContent = t(key, values);
  feedback.classList.toggle("error", error);
}

function refreshBrowserFeedback() {
  if ("key" in browserFeedbackState) {
    setTranslatedBrowserFeedback(browserFeedbackState.key, browserFeedbackState.values, browserFeedbackState.error);
  } else {
    setBrowserFeedback(browserFeedbackState.message, browserFeedbackState.error);
  }
}

function escapeHtml(text) {
  const node = document.createElement("span");
  node.textContent = text;
  return node.innerHTML;
}

function defaultAccountName(account) {
  if (account.id === "main" && account.name === "Main") return t("account.defaultMain");
  const farm = account.id.match(/^farm-(\d)$/);
  if (farm && account.name === `Farm ${farm[1]}`) return t("account.defaultFarm", { number: farm[1] });
  return account.name;
}

function accountCard(account, status = t("status.notLaunched")) {
  const icon = account.id === "main" ? "logo-bola-180.png" : account.id === "farm-2" ? "menu-pokedex.png" : "menu-mapa.png";
  const role = account.id === "main" ? t("account.roleMain") : t("account.roleFarm");
  const name = defaultAccountName(account);
  return `<article class="account"><div class="account-top"><span class="role">${role}</span><span class="status" data-status="${account.id}">${status}</span></div><div class="account-name"><img src="assets/pokeidle/${icon}" alt=""><strong>${escapeHtml(name)}</strong></div><label><span>${t("account.displayName")}</span><input data-name="${account.id}" maxlength="80" value="${escapeHtml(name)}"></label><div class="account-actions"><button type="button" data-launch="${account.id}">${t("account.launch")}</button><button type="button" data-folder="${account.id}">${t("account.profileFolder")}</button></div></article>`;
}

function populateForm() {
  document.querySelector("#game-url").value = config.game_url;
  document.querySelector("#browser-kind").value = config.browser.kind;
  document.querySelector("#browser-path").value = config.browser.path;
  document.querySelector("#accounts").innerHTML = config.accounts.map(account => accountCard(account)).join("");
}

function formConfig() {
  return {
    game_url: document.querySelector("#game-url").value.trim(),
    browser: { kind: document.querySelector("#browser-kind").value, path: document.querySelector("#browser-path").value.trim() },
    accounts: config.accounts.map(account => {
      const enteredName = document.querySelector(`[data-name="${account.id}"]`).value.trim();
      const displayedDefault = defaultAccountName(account);
      return { ...account, name: !enteredName || enteredName === displayedDefault ? account.name : enteredName };
    }),
  };
}

function applyMessages() {
  document.documentElement.lang = document.querySelector("#language").value;
  document.title = t("app.title");
  document.querySelectorAll("[data-i18n]").forEach(element => {
    element.textContent = t(element.dataset.i18n);
  });
  document.querySelectorAll("[data-i18n-attr]").forEach(element => {
    element.dataset.i18nAttr.split(";").forEach(attribute => {
      const [name, key] = attribute.split(":");
      if (name && key) element.setAttribute(name.trim(), t(key.trim()));
    });
  });
}

async function setLocale(locale) {
  let bundle = englishMessages;
  if (locale !== "en") {
    try {
      const response = await fetch(`locales/${encodeURIComponent(locale)}.json`, { cache: "no-cache" });
      if (!response.ok) throw new Error("Locale unavailable");
      bundle = await response.json();
    } catch (_) {
      locale = "en";
      document.querySelector("#language").value = "en";
    }
  }
  messages = { ...englishMessages, ...bundle };
  document.querySelector("#language").value = locale;
  applyMessages();
  try { localStorage.setItem(localeStorageKey, locale); } catch (_) {}
  if (config) populateForm();
  refreshBrowserFeedback();
}

function storedLocale() {
  try {
    const locale = localStorage.getItem(localeStorageKey);
    return Object.prototype.hasOwnProperty.call(availableLocales, locale) ? locale : "en";
  } catch (_) {
    return "en";
  }
}

async function save() {
  config = await api("/api/config", { method: "POST", body: JSON.stringify(formConfig()) });
  populateForm();
  showToast(t("toast.settingsSaved"));
}

function translatedStatus(value) {
  if (value === "Not launched") return t("status.notLaunched");
  if (value === "Browser process running") return t("status.running");
  const exited = value.match(/^Browser process exited \(code (.+)\)$/);
  return exited ? t("status.exited", { code: exited[1] }) : value;
}

async function refreshStatus() {
  try {
    const state = await api("/api/status");
    document.querySelector("#about-version").textContent = state.version;
    document.querySelector("#about-data-directory").textContent = state.data_directory;
    Object.entries(state.accounts).forEach(([id, value]) => {
      const item = document.querySelector(`[data-status="${id}"]`);
      if (item) item.textContent = translatedStatus(value);
    });
  } catch (_) {}
}

document.addEventListener("click", async event => {
  const button = event.target.closest("button");
  if (!button) return;
  const launch = button.dataset.launch;
  const folder = button.dataset.folder;
  try {
    if (button.id === "save") await save();
    if (button.id === "open-about") document.querySelector("#about-dialog").showModal();
    if (button.id === "close-about") document.querySelector("#about-dialog").close();
    if (button.id === "reset-config") {
      if (!window.confirm(t("reset.confirm"))) return;
      config = await api("/api/config/reset", { method: "POST", body: "{}" });
      populateForm();
      setTranslatedBrowserFeedback(config.browser.path ? "browser.feedbackSavedPath" : "browser.feedbackDefault");
      showToast(t("toast.configReset"));
    }
    if (button.id === "detect-browser") {
      const result = await api("/api/detect-browser", { method: "POST", body: JSON.stringify({ kind: document.querySelector("#browser-kind").value }) });
      document.querySelector("#browser-kind").value = result.kind;
      document.querySelector("#browser-path").value = result.path;
      setTranslatedBrowserFeedback("browser.found", { browser: document.querySelector("#browser-kind").selectedOptions[0].textContent });
      showToast(t("browser.found", { browser: document.querySelector("#browser-kind").selectedOptions[0].textContent }));
    }
    if (button.id === "launch-all") {
      await save();
      await api("/api/launch-all", { method: "POST", body: "{}" });
      showToast(t("toast.launchAllRequested"));
    }
    if (launch) {
      await save();
      await api("/api/launch", { method: "POST", body: JSON.stringify({ account_id: launch }) });
      showToast(t("toast.launchRequested"));
    }
    if (folder) {
      await api("/api/open-folder", { method: "POST", body: JSON.stringify({ account_id: folder }) });
      showToast(t("toast.folderOpened"));
    }
    if (button.id === "open-data") {
      await api("/api/open-folder", { method: "POST", body: JSON.stringify({ scope: "data" }) });
      showToast(t("toast.folderOpened"));
    }
  } catch (error) {
    if (button.id === "detect-browser") setBrowserFeedback(error.message, true);
    showToast(error.message, true);
  }
});

async function init() {
  try {
    const localesResponse = await fetch("locales/index.json", { cache: "no-cache" });
    if (!localesResponse.ok) throw new Error("Locale list unavailable");
    availableLocales = await localesResponse.json();
    const languageSelect = document.querySelector("#language");
    languageSelect.innerHTML = Object.entries(availableLocales)
      .map(([locale, name]) => `<option value="${escapeHtml(locale)}">${escapeHtml(name)}</option>`)
      .join("");
    const response = await fetch("locales/en.json", { cache: "no-cache" });
    if (!response.ok) throw new Error("English locale unavailable");
    englishMessages = await response.json();
    const [browserData, settings] = await Promise.all([
      api("/api/browsers"),
      api("/api/config"),
      setLocale(storedLocale()),
    ]);
    const select = document.querySelector("#browser-kind");
    select.innerHTML = browserData.browsers.map(browser => `<option value="${browser.key}">${browser.label}</option>`).join("");
    config = settings;
    populateForm();
    setTranslatedBrowserFeedback(config.browser.path ? "browser.feedbackSavedPath" : "browser.feedbackDefault");
    select.addEventListener("change", () => setTranslatedBrowserFeedback("browser.feedbackDefault"));
    languageSelect.addEventListener("change", event => setLocale(event.target.value));
    refreshStatus();
    setInterval(refreshStatus, 2500);
  } catch (error) {
    showToast(error.message, true);
  }
}

init();
