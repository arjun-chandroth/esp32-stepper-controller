"use strict";

(() => {
  const key = "esp32-stepper-voice-theme";
  const root = document.documentElement;
  try {
    root.dataset.theme = localStorage.getItem(key) === "dark" ? "dark" : "light";
  } catch {
    root.dataset.theme = "light";
  }

  document.addEventListener("DOMContentLoaded", () => {
    const button = document.getElementById("theme-toggle");
    const syncButton = () => {
      const dark = root.dataset.theme === "dark";
      button.setAttribute("aria-pressed", String(dark));
      button.title = dark ? "Switch to light mode" : "Switch to dark mode";
    };
    syncButton();
    button.addEventListener("click", () => {
      root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
      syncButton();
      try {
        localStorage.setItem(key, root.dataset.theme);
      } catch {
        // The theme still works for this page when storage is unavailable.
      }
    });
  });
})();
