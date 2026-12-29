(function addChatbotNavigationButton() {
    const chatIcon = '<svg class="nav-svg-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3c5.5 0 9.5 3.6 9.5 8s-4 8-9.5 8c-1.4 0-2.7-.2-3.9-.7L3.5 20.5l1.2-4.1A7.4 7.4 0 0 1 2.5 11c0-4.4 4-8 9.5-8Z"/><path d="M8.5 11h.01M12 11h.01M15.5 11h.01"/></svg>';

    document.querySelectorAll(".app-bottom-nav").forEach(function (nav) {
        const cartItem = nav.querySelector('[data-nav="cart"]');
        if (!cartItem || nav.querySelector('[data-nav="chatbot"]')) return;

        const chatButton = document.createElement("button");
        chatButton.type = "button";
        chatButton.className = "app-nav-item chatbot-nav-item";
        chatButton.setAttribute("data-nav", "chatbot");
        chatButton.setAttribute("aria-label", "Chatbot");
        chatButton.innerHTML = '<span class="app-nav-icon chatbot-nav-icon">' + chatIcon + '</span><span>Chat</span>';
        chatButton.addEventListener("click", openSheetalComingSoon);
        cartItem.insertAdjacentElement("afterend", chatButton);
    });
})();

function openSheetalComingSoon() {
  document.getElementById("sheetalComingSoon")
    ?.classList.add("active");
  if (typeof window.setActiveBottomNav === "function") {
    window.setActiveBottomNav("chatbot");
  }
}

function closeSheetalComingSoon() {
  document.getElementById("sheetalComingSoon")
    ?.classList.remove("active");
  if (typeof window.restoreActiveBottomNav === "function") {
    window.restoreActiveBottomNav();
  }
}

// Clicking outside the popup closes it
document.addEventListener("click", function(e) {
  const popup = document.getElementById("sheetalComingSoon");

  if (e.target === popup) {
    closeSheetalComingSoon();
  }
});
