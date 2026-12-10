(function initializeBakeryChatbot() {
    if (document.querySelector("[data-bakery-chatbot-root]")) return;

    const chatIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H7l-4 2v-5.5A7.5 7.5 0 1 1 20 11.5Z"/><path d="M8 11h8M8 14h5"/></svg>';
    const navItems = document.querySelectorAll(".app-bottom-nav");
    let hasChatNavigation = false;

    navItems.forEach(function (nav) {
        const profileItem = nav.querySelector('[data-nav="profile"]');
        const cartItem = nav.querySelector('[data-nav="cart"]');
        if (!profileItem || !cartItem || nav.querySelector("[data-chatbot-open]")) return;

        const chatButton = document.createElement("button");
        chatButton.type = "button";
        chatButton.className = "app-nav-item chatbot-nav-item";
        chatButton.setAttribute("data-chatbot-open", "");
        chatButton.setAttribute("aria-label", "Open bakery chat");
        chatButton.setAttribute("aria-haspopup", "dialog");
        chatButton.setAttribute("aria-controls", "bakeryChatbotPanel");
        chatButton.setAttribute("aria-expanded", "false");
        chatButton.innerHTML = '<span class="app-nav-icon chatbot-nav-icon">' + chatIcon + '</span><span>Chat</span>';
        nav.insertBefore(chatButton, profileItem);
        hasChatNavigation = true;
    });

    if (hasChatNavigation) {
        document.body.classList.add("has-chatbot-nav");
    }

    const panel = document.createElement("section");
    panel.id = "bakeryChatbotPanel";
    panel.className = "bakery-chatbot-panel";
    panel.setAttribute("data-bakery-chatbot-root", "");
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "false");
    panel.setAttribute("aria-labelledby", "bakeryChatbotTitle");
    panel.hidden = true;
    panel.innerHTML = `
        <header class="bakery-chatbot-header">
            <span class="bakery-chatbot-avatar" aria-hidden="true">${chatIcon}</span>
            <span class="bakery-chatbot-heading">
                <strong id="bakeryChatbotTitle">Sheetal Bakery Help</strong>
                <small>Quick answers for your order</small>
            </span>
            <button type="button" class="bakery-chatbot-close" aria-label="Close chat">×</button>
        </header>
        <div class="bakery-chatbot-messages" aria-live="polite" aria-relevant="additions"></div>
        <div class="bakery-chatbot-shortcuts" aria-label="Quick questions">
            <button type="button" data-chatbot-choice="products">Browse products</button>
            <button type="button" data-chatbot-choice="customCake">Custom cake</button>
            <button type="button" data-chatbot-choice="order">Track order</button>
            <button type="button" data-chatbot-choice="contact">Contact bakery</button>
        </div>
        <form class="bakery-chatbot-form">
            <label class="visually-hidden" for="bakeryChatbotInput">Ask a question</label>
            <input id="bakeryChatbotInput" type="text" maxlength="240" placeholder="Type a question..." autocomplete="off">
            <button type="submit" aria-label="Send message">➤</button>
        </form>
        <p class="bakery-chatbot-note">Automated quick help. For personal assistance, message the bakery on WhatsApp.</p>
    `;

    const floatingButton = document.createElement("button");
    floatingButton.type = "button";
    floatingButton.className = "bakery-chatbot-fab";
    floatingButton.setAttribute("aria-label", "Open bakery chat");
    floatingButton.setAttribute("aria-haspopup", "dialog");
    floatingButton.setAttribute("aria-controls", "bakeryChatbotPanel");
    floatingButton.setAttribute("aria-expanded", "false");
    floatingButton.innerHTML = chatIcon;

    document.body.appendChild(panel);
    document.body.appendChild(floatingButton);

    const launchers = document.querySelectorAll("[data-chatbot-open], .bakery-chatbot-fab");
    const messages = panel.querySelector(".bakery-chatbot-messages");
    const input = panel.querySelector("#bakeryChatbotInput");
    const closeButton = panel.querySelector(".bakery-chatbot-close");

    const answers = {
        products: {
            text: "Browse our cakes, bakery items, snacks and more in the product section.",
            actions: [{ label: "Browse products", href: "index.html#products" }]
        },
        customCake: {
            text: "You can create a custom cake design and send the details to our bakery.",
            actions: [{ label: "Open Cake Studio", href: "custom-cake.html" }]
        },
        order: {
            text: "Use your order number or phone number on the order tracking page to check an order.",
            actions: [{ label: "Track an order", href: "order-status.html" }]
        },
        contact: {
            text: "Sheetal Bakery is in Pasodra, Surat. Call or WhatsApp us for personal assistance.",
            actions: [
                { label: "WhatsApp the bakery", href: "https://wa.me/917874131575" },
                { label: "Call 78741 31575", href: "tel:+917874131575" }
            ]
        },
        help: {
            text: "I can help you browse products, design a custom cake, track an order, or contact the bakery.",
            actions: []
        }
    };

    function addMessage(text, sender, actions) {
        const message = document.createElement("div");
        message.className = "bakery-chatbot-message bakery-chatbot-message-" + sender;
        message.textContent = text;
        messages.appendChild(message);

        if (actions && actions.length) {
            const actionList = document.createElement("div");
            actionList.className = "bakery-chatbot-actions";
            actions.forEach(function (action) {
                const link = document.createElement("a");
                link.href = action.href;
                link.textContent = action.label;
                if (action.href.startsWith("https://")) {
                    link.target = "_blank";
                    link.rel = "noopener noreferrer";
                }
                actionList.appendChild(link);
            });
            messages.appendChild(actionList);
        }

        messages.scrollTop = messages.scrollHeight;
    }

    function answerQuestion(question) {
        const query = question.toLowerCase();
        if (/\b(track|order|delivery|status)\b|ઓર્ડર|ડિલિવરી/.test(query)) return answers.order;
        if (/\b(custom|design|photo cake)\b|કસ્ટમ|ડિઝાઇન/.test(query)) return answers.customCake;
        if (/\b(location|address|contact|phone|call|whatsapp|surat)\b|સરનામું|સુરત|ફોન/.test(query)) return answers.contact;
        if (/\b(product|cake|snack|menu|bakery|namkeen)\b|કેક|નાસ્તો|પ્રોડક્ટ/.test(query)) return answers.products;
        return answers.help;
    }

    function sendChoice(choice) {
        addMessage(choice.label, "user");
        const answer = answers[choice.key];
        addMessage(answer.text, "assistant", answer.actions);
    }

    function setOpen(isOpen) {
        panel.hidden = !isOpen;
        launchers.forEach(function (launcher) {
            launcher.setAttribute("aria-expanded", String(isOpen));
        });
        if (isOpen) input.focus();
    }

    launchers.forEach(function (launcher) {
        launcher.addEventListener("click", function () {
            setOpen(panel.hidden);
            if (!messages.childElementCount) {
                addMessage("Hi! I'm the Sheetal Bakery assistant. How can I help you today?", "assistant");
            }
        });
    });

    closeButton.addEventListener("click", function () {
        setOpen(false);
    });

    panel.querySelectorAll("[data-chatbot-choice]").forEach(function (button) {
        button.addEventListener("click", function () {
            sendChoice({
                key: button.dataset.chatbotChoice,
                label: button.textContent
            });
        });
    });

    panel.querySelector(".bakery-chatbot-form").addEventListener("submit", function (event) {
        event.preventDefault();
        const question = input.value.trim();
        if (!question) return;

        addMessage(question, "user");
        input.value = "";
        const answer = answerQuestion(question);
        addMessage(answer.text, "assistant", answer.actions);
        input.focus();
    });

    document.addEventListener("keydown", function (event) {
        if (event.key === "Escape" && !panel.hidden) {
            setOpen(false);
        }
    });
})();
