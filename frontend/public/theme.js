// Dark or light, before the first paint. Your choice (menu, under your name) is remembered in this
// browser; without one Vault-X follows the system. A separate file: the page allows no inline script.
(function () {
  var system = window.matchMedia("(prefers-color-scheme: dark)");
  function apply() {
    var choice = null;
    try {
      choice = localStorage.getItem("vaultx.theme");
    } catch (e) {
      // No storage: follow the system.
    }
    var dark = choice === "dark" || (choice !== "light" && system.matches);
    document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
    window.dispatchEvent(new Event("vaultx-theme"));
  }
  system.addEventListener("change", apply);
  window.addEventListener("storage", function (e) {
    if (e.key === "vaultx.theme" || e.key === null) apply();
  });
  window.vaultxApplyTheme = apply;
  apply();
})();
