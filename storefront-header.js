(function () {
    const button = document.getElementById("menuBtn");
    const panel = document.getElementById("menuPanel");
    if (!button || !panel) return;

    function setMenuOpen(isOpen) {
        panel.hidden = !isOpen;
        button.setAttribute("aria-expanded", String(isOpen));
        button.setAttribute("aria-label", isOpen ? "Close menu" : "Open menu");
        const icon = button.querySelector("span");
        if (icon) icon.textContent = isOpen ? "×" : "☰";
    }

    window.toggleHeaderMenu = function () {
        setMenuOpen(panel.hidden);
    };

    document.addEventListener("click", function (event) {
        if (!panel.contains(event.target) && !button.contains(event.target)) {
            setMenuOpen(false);
        }
    });

    document.addEventListener("keydown", function (event) {
        if (event.key === "Escape" && !panel.hidden) {
            setMenuOpen(false);
            button.focus();
        }
    });
})();
