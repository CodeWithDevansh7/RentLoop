(function () {
    var theme = "dark";

    try {
        if (localStorage.getItem("rentloop-theme") === "light") {
            theme = "light";
        }
    } catch (e) {}

    var root = document.documentElement;

    root.classList.toggle("dark", theme === "dark");
    root.style.colorScheme = theme;
})();