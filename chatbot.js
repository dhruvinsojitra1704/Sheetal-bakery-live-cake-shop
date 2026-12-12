(function addChatbotNavigationButton() {
    const chatIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H7l-4 2v-5.5A7.5 7.5 0 1 1 20 11.5Z"/><path d="M8 11h8M8 14h5"/></svg>';

    document.querySelectorAll(".app-bottom-nav").forEach(function (nav) {
        const profileItem = nav.querySelector('[data-nav="profile"]');
        const cartItem = nav.querySelector('[data-nav="cart"]');
        if (!profileItem || !cartItem || nav.querySelector('[data-nav="chatbot"]')) return;

        const chatButton = document.createElement("button");
        chatButton.type = "button";
        chatButton.className = "app-nav-item chatbot-nav-item";
        chatButton.setAttribute("data-nav", "chatbot");
        chatButton.setAttribute("aria-label", "Chatbot");
        chatButton.innerHTML = '<span class="app-nav-icon chatbot-nav-icon">' + chatIcon + '</span><span>Chat</span>';
        nav.insertBefore(chatButton, profileItem);
    });
})();

function openSheetalComingSoon() {
  document.getElementById("sheetalComingSoon")
    ?.classList.add("active");
}

function closeSheetalComingSoon() {
  document.getElementById("sheetalComingSoon")
    ?.classList.remove("active");
}

// Popup બહાર ક્લિક કરવાથી બંધ થશે
document.addEventListener("click", function(e) {
  const popup = document.getElementById("sheetalComingSoon");

  if (e.target === popup) {
    closeSheetalComingSoon();
  }
});
