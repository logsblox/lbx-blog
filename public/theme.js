(function () {
  var key = "logsblox-theme";
  var stored = "dark";
  try {
    stored = localStorage.getItem(key) || "dark";
  } catch (err) {}

  function resolved(theme) {
    if (theme === "system") {
      return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    }
    return theme === "light" ? "light" : "dark";
  }

  function apply(theme) {
    var value = theme === "light" || theme === "system" ? theme : "dark";
    document.documentElement.classList.toggle("dark", resolved(value) === "dark");
    document.documentElement.dataset.theme = value;
    document.querySelectorAll("[data-theme-option]").forEach(function (button) {
      button.setAttribute("aria-checked", button.getAttribute("data-theme-option") === value ? "true" : "false");
    });
  }

  apply(stored);
  document.addEventListener("DOMContentLoaded", function () {
    apply(stored);
  });

  window.LogsbloxTheme = {
    apply: function (theme) {
      try {
        localStorage.setItem(key, theme);
      } catch (err) {}
      apply(theme);
    },
  };

  document.addEventListener("click", function (event) {
    var button = event.target.closest("[data-theme-option]");
    if (button) {
      window.LogsbloxTheme.apply(button.getAttribute("data-theme-option"));
    }
    var menu = event.target.closest("[data-menu-toggle]");
    if (menu) {
      var open = document.body.classList.toggle("nav-open");
      menu.setAttribute("aria-expanded", open ? "true" : "false");
    }
  });
})();
