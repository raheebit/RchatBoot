// R ChatBoot — Ephemeral Session Only (No permanent storage)
let history = [];
let pendingImage = null; // { data: base64, mime_type: string, dataUrl: string, name: string }
let isImageGenMode = false;
let isBusy = false;
let currentAbortController = null;
let activeTypingTimer = null;
let currentFinalizeCallback = null;

const chatArea = document.getElementById("chatArea");
const chatScroll = document.getElementById("chatScroll");
const welcomeScreen = document.getElementById("welcomeScreen");
const questionInput = document.getElementById("question");
const sendBtn = document.getElementById("sendBtn");
const sendIcon = document.getElementById("sendIcon");
const stopIcon = document.getElementById("stopIcon");
const statusPill = document.getElementById("statusPill");
const levelSelect = document.getElementById("levelSelect");
const imageInput = document.getElementById("imageInput");
const attachmentBar = document.getElementById("attachmentBar");
const attachmentPreview = document.getElementById("attachmentPreview");
const attachmentName = document.getElementById("attachmentName");
const imageGenBanner = document.getElementById("imageGenBanner");
const genModeBtn = document.getElementById("genModeBtn");
const composerBox = document.getElementById("composerBox");
const sidebar = document.getElementById("sidebar");
const sidebarOverlay = document.getElementById("sidebarOverlay");
const themeBtn = document.getElementById("themeBtn");

/* ============================
   UI Helpers & Sidebar / Theme
   ============================ */
function toggleSidebar(forceState) {
    const isMobile = window.innerWidth <= 860;
    if (isMobile) {
        const shouldOpen = typeof forceState === "boolean" ? forceState : !sidebar.classList.contains("open");
        sidebar.classList.toggle("open", shouldOpen);
        sidebarOverlay.classList.toggle("show", shouldOpen);
    } else {
        const shouldCollapse = typeof forceState === "boolean" ? !forceState : !sidebar.classList.contains("collapsed");
        sidebar.classList.toggle("collapsed", shouldCollapse);
    }
}

function toggleTheme() {
    const root = document.documentElement;
    const current = root.getAttribute("data-theme") || "dark";
    const next = current === "dark" ? "light" : "dark";
    root.setAttribute("data-theme", next);
    themeBtn.textContent = next === "dark" ? "☀️" : "🌙";
}

function autoResizeTextarea() {
    questionInput.style.height = "auto";
    questionInput.style.height = Math.min(questionInput.scrollHeight, 160) + "px";
}

function hideWelcome() {
    if (welcomeScreen && !welcomeScreen.classList.contains("hidden")) {
        welcomeScreen.classList.add("hidden");
    }
}

function scrollToBottom(force = false) {
    const distanceFromBottom = chatScroll.scrollHeight - chatScroll.scrollTop - chatScroll.clientHeight;
    if (force || distanceFromBottom < 140) {
        chatScroll.scrollTop = chatScroll.scrollHeight;
    }
}

function setBusyState(busy) {
    isBusy = busy;
    sendIcon.classList.toggle("hidden", busy);
    stopIcon.classList.toggle("hidden", !busy);
    sendBtn.setAttribute("aria-label", busy ? "إيقاف" : "إرسال");
}

/* ============================
   Image Generation Mode
   ============================ */
function toggleImageGenMode(forceState) {
    isImageGenMode = typeof forceState === "boolean" ? forceState : !isImageGenMode;
    imageGenBanner.classList.toggle("hidden", !isImageGenMode);
    genModeBtn.classList.toggle("active", isImageGenMode);
    composerBox.classList.toggle("image-gen-active", isImageGenMode);

    if (isImageGenMode) {
        clearAttachment();
        questionInput.placeholder = "صف الصورة التي تريد إنشاءها (بالعربية أو الإنجليزية)...";
        questionInput.focus();
    } else {
        questionInput.placeholder = "اسأل عن اللغة الإنجليزية، اكتب جملة للتصحيح، أو ألصق صورة...";
    }
}

function activateImageGenFromSidebar() {
    toggleImageGenMode(true);
    if (window.innerWidth <= 860) toggleSidebar(false);
}

function useQuickPrompt(text) {
    toggleImageGenMode(false);
    questionInput.value = text;
    autoResizeTextarea();
    if (window.innerWidth <= 860) toggleSidebar(false);
    sendMessage();
}

function useQuickImagePrompt(promptText) {
    toggleImageGenMode(true);
    questionInput.value = promptText;
    autoResizeTextarea();
    if (window.innerWidth <= 860) toggleSidebar(false);
    sendMessage();
}

/* ============================
   Image Upload & Compression
   ============================ */
function triggerImageUpload() {
    toggleImageGenMode(false);
    imageInput.click();
    if (window.innerWidth <= 860) toggleSidebar(false);
}

function clearAttachment() {
    pendingImage = null;
    imageInput.value = "";
    attachmentBar.classList.add("hidden");
    attachmentPreview.src = "";
}

function processImageFile(file) {
    if (!file || !file.type.startsWith("image/")) {
        alert("يرجى اختيار ملف صورة صالح (PNG, JPG, WEBP).");
        return;
    }

    const reader = new FileReader();
    reader.onload = function (e) {
        const img = new Image();
        img.onload = function () {
            const maxDim = 1600;
            let width = img.width;
            let height = img.height;

            if (width > maxDim || height > maxDim) {
                const ratio = Math.min(maxDim / width, maxDim / height);
                width = Math.round(width * ratio);
                height = Math.round(height * ratio);
            }

            const canvas = document.createElement("canvas");
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext("2d");
            ctx.drawImage(img, 0, 0, width, height);

            const outputMime = file.type === "image/png" ? "image/png" : "image/jpeg";
            const dataUrl = canvas.toDataURL(outputMime, 0.85);
            const base64Data = dataUrl.split(",")[1];

            pendingImage = {
                data: base64Data,
                mime_type: outputMime,
                dataUrl: dataUrl,
                name: file.name || "pasted-image.png",
            };

            attachmentPreview.src = dataUrl;
            attachmentName.textContent = pendingImage.name;
            attachmentBar.classList.remove("hidden");
            toggleImageGenMode(false);
            questionInput.focus();
        };
        img.src = e.target.result;
    };
    reader.readAsDataURL(file);
}

imageInput.addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) processImageFile(file);
});

// Support pasting images directly with Ctrl+V
questionInput.addEventListener("paste", (e) => {
    const items = (e.clipboardData || window.clipboardData)?.items;
    if (!items) return;
    for (const item of items) {
        if (item.type.startsWith("image/")) {
            const file = item.getAsFile();
            if (file) {
                e.preventDefault();
                processImageFile(file);
                break;
            }
        }
    }
});

/* ============================
   Safe Markdown + Link Renderer
   ============================ */
function escapeHtml(str) {
    return str
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function formatInline(text) {
    let safe = escapeHtml(text);

    // Inline code first so URLs/bold inside code stay untouched
    const codeTokens = [];
    safe = safe.replace(/`([^`\n]+)`/g, (_, code) => {
        const idx = codeTokens.length;
        codeTokens.push(`<code class="inline-code">${code}</code>`);
        return `@@CODE_${idx}@@`;
    });

    // Markdown links [label](https://...)
    safe = safe.replace(
        /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
        '<a href="$2" target="_blank" rel="noopener noreferrer" class="chat-link">$1</a>'
    );

    // Bare URLs (not already inside href="...")
    safe = safe.replace(
        /(^|[\s(>])((https?:\/\/[^\s<>"')\]}]+))/g,
        '$1<a href="$2" target="_blank" rel="noopener noreferrer" class="chat-link">$2</a>'
    );

    // Bold & Italic
    safe = safe.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    safe = safe.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");

    // Restore inline code
    safe = safe.replace(/@@CODE_(\d+)@@/g, (_, i) => codeTokens[Number(i)]);
    return safe;
}

function renderMarkdown(mdText, showCursor = false) {
    if (!mdText) {
        return showCursor ? '<span class="typing-cursor"></span>' : "";
    }

    // Split fenced code blocks
    const blocks = mdText.split(/```/);
    let html = "";

    blocks.forEach((segment, index) => {
        if (index % 2 === 1) {
            // Inside code block
            const firstNewline = segment.indexOf("\n");
            let lang = "code";
            let codeBody = segment;
            if (firstNewline !== -1) {
                const candidateLang = segment.slice(0, firstNewline).trim();
                if (candidateLang && candidateLang.length <= 20 && !/\s/.test(candidateLang)) {
                    lang = candidateLang;
                    codeBody = segment.slice(firstNewline + 1);
                }
            }
            const safeCode = escapeHtml(codeBody.replace(/\n$/, ""));
            html += `
                <div class="code-block-wrap">
                    <div class="code-block-header">
                        <span>${escapeHtml(lang)}</span>
                        <button type="button" class="code-copy-btn" onclick="copyCodeBlock(this)">نسخ</button>
                    </div>
                    <pre><code>${safeCode}</code></pre>
                </div>`;
            return;
        }

        // Normal prose / headings / lists
        const lines = segment.split("\n");
        let inUl = false;
        let inOl = false;

        const closeLists = () => {
            if (inUl) { html += "</ul>"; inUl = false; }
            if (inOl) { html += "</ol>"; inOl = false; }
        };

        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            const trimmed = line.trim();

            if (!trimmed) {
                closeLists();
                continue;
            }

            // Headings
            const hMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
            if (hMatch) {
                closeLists();
                const level = hMatch[1].length;
                html += `<h${level}>${formatInline(hMatch[2])}</h${level}>`;
                continue;
            }

            // Unordered list
            const ulMatch = trimmed.match(/^[-*•]\s+(.+)$/);
            if (ulMatch) {
                if (inOl) { html += "</ol>"; inOl = false; }
                if (!inUl) { html += "<ul>"; inUl = true; }
                html += `<li>${formatInline(ulMatch[1])}</li>`;
                continue;
            }

            // Ordered list
            const olMatch = trimmed.match(/^\d+[.)]\s+(.+)$/);
            if (olMatch) {
                if (inUl) { html += "</ul>"; inUl = false; }
                if (!inOl) { html += "<ol>"; inOl = true; }
                html += `<li>${formatInline(olMatch[1])}</li>`;
                continue;
            }

            closeLists();
            html += `<p>${formatInline(line)}</p>`;
        }
        closeLists();
    });

    if (showCursor) {
        html += '<span class="typing-cursor"></span>';
    }
    return html;
}

function copyCodeBlock(btn) {
    const pre = btn.closest(".code-block-wrap").querySelector("pre");
    if (!pre) return;
    navigator.clipboard.writeText(pre.textContent || "").then(() => {
        const old = btn.textContent;
        btn.textContent = "تم النسخ ✓";
        setTimeout(() => (btn.textContent = old), 1500);
    });
}

function speakEnglishText(text, btn) {
    if (!("speechSynthesis" in window)) {
        alert("المتصفح الحالي لا يدعم ميزة النطق الصوتي.");
        return;
    }

    if (window.speechSynthesis.speaking) {
        window.speechSynthesis.cancel();
        btn.textContent = "🔊 نطق الإنجليزية";
        return;
    }

    // Extract English segments for crisp English pronunciation
    const englishChunks = text.match(/[A-Za-z][A-Za-z0-9\s.,!?'"’:-]{2,}/g);
    const toSpeak = englishChunks ? englishChunks.join(". ") : text;

    const utterance = new SpeechSynthesisUtterance(toSpeak);
    utterance.lang = "en-US";
    utterance.rate = 0.95;

    btn.textContent = "⏹️ إيقاف النطق";
    utterance.onend = () => (btn.textContent = "🔊 نطق الإنجليزية");
    utterance.onerror = () => (btn.textContent = "🔊 نطق الإنجليزية");

    window.speechSynthesis.speak(utterance);
}

/* ============================
   Message DOM Builders
   ============================ */
function appendUserMessage(text, imageDataUrl = null) {
    hideWelcome();

    const row = document.createElement("div");
    row.className = "message-row user";

    const wrap = document.createElement("div");
    wrap.className = "message-content-wrap";

    const bubble = document.createElement("div");
    bubble.className = "message-bubble";

    if (imageDataUrl) {
        const img = document.createElement("img");
        img.src = imageDataUrl;
        img.alt = "صورة مرفقة";
        img.className = "user-attached-img";
        bubble.appendChild(img);
    }

    if (text) {
        const textSpan = document.createElement("div");
        textSpan.innerHTML = formatInline(text);
        bubble.appendChild(textSpan);
    }

    wrap.appendChild(bubble);
    row.appendChild(wrap);
    chatArea.appendChild(row);
    scrollToBottom(true);
}

function createBotMessageSlot(thinkingLabel = "جاري التفكير...") {
    hideWelcome();

    const row = document.createElement("div");
    row.className = "message-row bot";

    const avatar = document.createElement("div");
    avatar.className = "bot-avatar";
    avatar.textContent = "R";

    const wrap = document.createElement("div");
    wrap.className = "message-content-wrap";

    const bubble = document.createElement("div");
    bubble.className = "message-bubble md-body";
    bubble.innerHTML = `
        <div class="thinking-dots">
            <span class="dot"></span>
            <span class="dot"></span>
            <span class="dot"></span>
            <span>${escapeHtml(thinkingLabel)}</span>
        </div>`;

    const actions = document.createElement("div");
    actions.className = "msg-actions hidden";

    wrap.appendChild(bubble);
    wrap.appendChild(actions);
    row.appendChild(avatar);
    row.appendChild(wrap);
    chatArea.appendChild(row);
    scrollToBottom(true);

    return { row, bubble, actions };
}

function attachBotActions(actionsEl, fullText) {
    actionsEl.innerHTML = "";

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "msg-action-btn";
    copyBtn.textContent = "📋 نسخ";
    copyBtn.onclick = () => {
        navigator.clipboard.writeText(fullText).then(() => {
            copyBtn.textContent = "✓ تم النسخ";
            setTimeout(() => (copyBtn.textContent = "📋 نسخ"), 1500);
        });
    };
    actionsEl.appendChild(copyBtn);

    if (/[A-Za-z]{3,}/.test(fullText)) {
        const speakBtn = document.createElement("button");
        speakBtn.type = "button";
        speakBtn.className = "msg-action-btn";
        speakBtn.textContent = "🔊 نطق الإنجليزية";
        speakBtn.onclick = () => speakEnglishText(fullText, speakBtn);
        actionsEl.appendChild(speakBtn);
    }

    actionsEl.classList.remove("hidden");
}

/* ============================
   Send / Stop & Word-by-Word Stream
   ============================ */
function handleSendOrStop() {
    if (isBusy) {
        stopGeneration();
    } else {
        sendMessage();
    }
}

function stopGeneration() {
    if (currentAbortController) {
        currentAbortController.abort();
        currentAbortController = null;
    }
    if (currentFinalizeCallback) {
        const cb = currentFinalizeCallback;
        currentFinalizeCallback = null;
        cb(true);
    } else {
        if (activeTypingTimer) {
            clearInterval(activeTypingTimer);
            activeTypingTimer = null;
        }
        setBusyState(false);
    }
    statusPill.textContent = "تم إيقاف الرد";
}

async function sendMessage() {
    const question = questionInput.value.trim();
    const attached = pendingImage ? { ...pendingImage } : null;

    if (!question && !attached) return;

    if (isImageGenMode) {
        await handleImageGeneration(question);
        return;
    }

    // Normal text or image-analysis streaming chat
    appendUserMessage(question || "حلل هذه الصورة لتعلم اللغة الإنجليزية", attached ? attached.dataUrl : null);

    questionInput.value = "";
    autoResizeTextarea();
    clearAttachment();

    setBusyState(true);
    statusPill.textContent = attached ? "جاري تحليل الصورة..." : "يكتب الآن...";

    const botSlot = createBotMessageSlot(attached ? "جاري تحليل الصورة..." : "جاري التفكير...");
    currentAbortController = new AbortController();

    const wordQueue = [];
    let displayedText = "";
    let fullReceivedText = "";
    let streamFinished = false;
    let usedModel = "";
    let streamError = null;
    let finalized = false;

    const finalizeMessage = (wasStopped = false) => {
        if (finalized) return;
        finalized = true;
        currentFinalizeCallback = null;
        wordQueue.length = 0;

        if (activeTypingTimer) {
            clearInterval(activeTypingTimer);
            activeTypingTimer = null;
        }
        if (streamError && !displayedText) {
            botSlot.bubble.innerHTML = `<div class="error-text">${escapeHtml(streamError)}</div>`;
            statusPill.textContent = "تعذر إكمال الطلب";
        } else {
            const finalContent = wasStopped ? displayedText : (displayedText || fullReceivedText);
            if (finalContent) {
                botSlot.bubble.innerHTML = renderMarkdown(finalContent, false);
                attachBotActions(botSlot.actions, finalContent);
                const historyUserText = attached
                    ? `${question || "تحليل صورة"} [أرفق المستخدم صورة للتحليل]`
                    : question;
                history.push({ role: "user", parts: [{ text: historyUserText }] });
                history.push({ role: "model", parts: [{ text: finalContent }] });
            } else {
                botSlot.bubble.innerHTML = `<div class="error-text">تم إيقاف الرد قبل اكتماله.</div>`;
            }
            if (!wasStopped) {
                statusPill.textContent = usedModel ? `متصل · ${usedModel}` : "مدرب الإنجليزية";
            }
        }
        scrollToBottom();
        setBusyState(false);
        currentAbortController = null;
        questionInput.focus();
    };
    currentFinalizeCallback = finalizeMessage;

    // Smooth word-by-word rendering loop
    activeTypingTimer = setInterval(() => {
        if (wordQueue.length > 0) {
            // Adaptive pace: 1 word normally, speed up slightly if huge backlog
            const step = wordQueue.length > 70 ? 3 : wordQueue.length > 30 ? 2 : 1;
            for (let i = 0; i < step && wordQueue.length > 0; i++) {
                displayedText += wordQueue.shift();
            }
            botSlot.bubble.innerHTML = renderMarkdown(displayedText, true);
            scrollToBottom();
        } else if (streamFinished) {
            finalizeMessage();
        }
    }, 28);

    try {
        const response = await fetch("/chat/stream", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: currentAbortController.signal,
            body: JSON.stringify({
                question: question,
                history: history,
                level: levelSelect.value,
                image: attached ? { data: attached.data, mime_type: attached.mime_type } : null,
            }),
        });

        if (!response.ok) {
            let errMsg = "حدث خطأ في الاتصال بالخادم.";
            try {
                const errData = await response.json();
                errMsg = errData.error || errMsg;
            } catch (_) {}
            throw new Error(errMsg);
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder("utf-8");
        let sseBuffer = "";

        while (true) {
            const { value, done } = await reader.read();
            if (done) break;

            sseBuffer += decoder.decode(value, { stream: true });
            const events = sseBuffer.split("\n\n");
            sseBuffer = events.pop() || "";

            for (const evt of events) {
                const line = evt.trim();
                if (!line.startsWith("data:")) continue;
                const payloadStr = line.slice(5).trim();
                if (!payloadStr) continue;

                let parsed;
                try {
                    parsed = JSON.parse(payloadStr);
                } catch (_) {
                    continue;
                }

                if (parsed.type === "chunk" && parsed.text) {
                    usedModel = parsed.model || usedModel;
                    fullReceivedText += parsed.text;
                    const tokens = parsed.text.match(/\S+\s*|\n+/g) || [parsed.text];
                    for (const token of tokens) {
                        wordQueue.push(token);
                    }
                } else if (parsed.type === "done") {
                    usedModel = parsed.model || usedModel;
                } else if (parsed.type === "error") {
                    const details = parsed.details ? "\n" + parsed.details.join("\n") : "";
                    streamError = (parsed.error || "حدث خطأ") + details;
                }
            }
        }

        streamFinished = true;
    } catch (err) {
        if (err.name === "AbortError") {
            streamFinished = true;
            finalizeMessage(true);
            return;
        }
        streamError = "حدث خطأ: " + err.message;
        streamFinished = true;
    }
}

/* ============================
   Image Generation Request
   ============================ */
async function handleImageGeneration(prompt) {
    if (!prompt) return;

    appendUserMessage(`🎨 إنشاء صورة: ${prompt}`);
    questionInput.value = "";
    autoResizeTextarea();

    setBusyState(true);
    statusPill.textContent = "جاري إنشاء الصورة...";

    const botSlot = createBotMessageSlot("جاري رسم الصورة بالذكاء الاصطناعي...");
    currentAbortController = new AbortController();

    try {
        const response = await fetch("/generate-image", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: currentAbortController.signal,
            body: JSON.stringify({ prompt }),
        });

        const data = await response.json();
        if (!response.ok) {
            const details = data.details ? "\n" + data.details.join("\n") : "";
            throw new Error((data.error || "تعذر إنشاء الصورة") + details);
        }

        const dataUrl = `data:${data.mime_type || "image/png"};base64,${data.image}`;
        const captionHtml = data.caption ? renderMarkdown(data.caption, false) : "";

        botSlot.bubble.innerHTML = `
            ${captionHtml}
            <div class="generated-image-card">
                <img src="${dataUrl}" alt="صورة مولّدة بالذكاء الاصطناعي">
                <a class="download-img-btn" href="${dataUrl}" download="R-ChatBoot-Image.png">⬇️ تحميل الصورة</a>
            </div>
        `;

        history.push({ role: "user", parts: [{ text: `أنشئ صورة: ${prompt}` }] });
        history.push({ role: "model", parts: [{ text: data.caption || "تم إنشاء الصورة بنجاح." }] });

        statusPill.textContent = `تم الإنشاء · ${data.model || "Image AI"}`;
        scrollToBottom(true);
    } catch (err) {
        if (err.name === "AbortError") {
            botSlot.bubble.innerHTML = `<div class="error-text">تم إلغاء إنشاء الصورة.</div>`;
        } else {
            botSlot.bubble.innerHTML = `<div class="error-text">${escapeHtml(err.message)}</div>`;
        }
        statusPill.textContent = "تعذر إنشاء الصورة";
    } finally {
        setBusyState(false);
        currentAbortController = null;
        toggleImageGenMode(false);
        questionInput.focus();
    }
}

/* ============================
   New Chat (Clears RAM Only)
   ============================ */
function newChat() {
    if (isBusy) stopGeneration();
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();

    history = [];
    clearAttachment();
    toggleImageGenMode(false);
    chatArea.innerHTML = "";
    welcomeScreen.classList.remove("hidden");
    statusPill.textContent = "مدرب الإنجليزية";
    questionInput.value = "";
    autoResizeTextarea();
    if (window.innerWidth <= 860) toggleSidebar(false);
    questionInput.focus();
}

/* ============================
   Input Events
   ============================ */
questionInput.addEventListener("input", autoResizeTextarea);

questionInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        if (!isBusy) sendMessage();
    }
});
