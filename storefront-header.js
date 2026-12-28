(function () {
    const button = document.getElementById("menuBtn");
    const panel = document.getElementById("menuPanel");
    if (!button || !panel) return;

    function ensureBackdrop() {
        let backdrop = document.getElementById("menuDrawerBackdrop");
        if (!backdrop) {
            backdrop = document.createElement("div");
            backdrop.id = "menuDrawerBackdrop";
            backdrop.className = "menu-drawer-backdrop";
            backdrop.addEventListener("click", function () {
                setMenuOpen(false);
            });
            document.body.appendChild(backdrop);
        }
        return backdrop;
    }

    function updateMenuProfileHeader() {
        const avatar = document.querySelector("[data-menu-profile-avatar]");
        const nameEl = document.querySelector("[data-menu-profile-name]");
        const hintEl = document.querySelector("[data-menu-profile-hint]");
        if (!nameEl) return;

        let profile = null;
        try {
            profile = JSON.parse(localStorage.getItem("sheetalBakeryCustomerProfile") || "null");
        } catch (error) {
            profile = null;
        }

        const savedName = profile && typeof profile.name === "string" ? profile.name.trim() : "";
        if (savedName) {
            if (avatar) avatar.textContent = savedName.charAt(0).toUpperCase();
            nameEl.textContent = "Welcome to " + savedName;
            if (hintEl) hintEl.textContent = "View & edit your profile";
        } else {
            if (avatar) avatar.textContent = "S";
            nameEl.textContent = "Welcome to Sheetal Bakery";
            if (hintEl) hintEl.textContent = "Tap to set up your profile";
        }
    }

    function setMenuOpen(isOpen) {
        const backdrop = ensureBackdrop();
        if (isOpen) updateMenuProfileHeader();
        panel.hidden = !isOpen;
        if (!isOpen) {
            const contactPanel = document.getElementById("menuContactPanel");
            const contactBtn = document.querySelector(".menu-social-contact");
            if (contactPanel) contactPanel.hidden = true;
            if (contactBtn) contactBtn.setAttribute("aria-expanded", "false");
        }
        backdrop.classList.toggle("active", isOpen);
        document.body.classList.toggle("menu-drawer-open", isOpen);
        button.setAttribute("aria-expanded", String(isOpen));
        button.setAttribute("aria-label", isOpen ? "Close menu" : "Open menu");
        const icon = button.querySelector("span");
        if (icon) icon.textContent = isOpen ? "×" : "☰";
    }

    window.toggleMenuContact = function () {
        const contactPanel = document.getElementById("menuContactPanel");
        const contactBtn = document.querySelector(".menu-social-contact");
        if (!contactPanel) return;
        const nextOpen = contactPanel.hidden;
        contactPanel.hidden = !nextOpen;
        if (contactBtn) contactBtn.setAttribute("aria-expanded", String(nextOpen));
    };

    updateMenuProfileHeader();
    window.addEventListener("storage", updateMenuProfileHeader);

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
