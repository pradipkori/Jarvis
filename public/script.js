document.addEventListener("DOMContentLoaded", () => {
  let synth = window.speechSynthesis;
  let utterance;
  let siriWave;

  // ---------------- SiriWave ----------------
  const waveContainer = document.getElementById("wave-container");
  if (waveContainer) {
    waveContainer.style.width = "100%";
    waveContainer.style.height = "150px";
    siriWave = new SiriWave({
      container: waveContainer,
      width: waveContainer.offsetWidth,
      height: waveContainer.offsetHeight,
      style: "ios9",
      autostart: true,
      amplitude: 1.5,
      speed: 0.15
    });
  }

  // ---------------- Voice functions ----------------
  function speak(text) {
    if (synth.speaking) synth.cancel();
    utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "en-US";
    utterance.onstart = () => { if (siriWave) siriWave.setAmplitude(2); };
    utterance.onend = () => { if (siriWave) siriWave.setAmplitude(0); };
    synth.speak(utterance);
  }

  function stopSpeak() {
    if (synth.speaking) synth.cancel();
    if (siriWave) siriWave.setAmplitude(0);
  }

  // ---------------- Sidebar + Chat ----------------
  const chatList = document.getElementById("chatList");
  const newChatBtn = document.getElementById("newChat");
  const toggleBtn = document.getElementById("toggleSidebar");
  const sidebar = document.getElementById("sidebar");

  let chats = JSON.parse(localStorage.getItem("chats")) || [];
  let activeChatIndex = null;

  function saveChats() {
    localStorage.setItem("chats", JSON.stringify(chats));
  }

  function renderChats() {
    chatList.innerHTML = "";
    chats.forEach((chat, i) => {
      const div = document.createElement("div");
      div.className = "chat-item";
      if (i === activeChatIndex) div.classList.add("active-chat");

      const title = document.createElement("span");
      title.textContent = chat.title || "Untitled Chat";
      title.className = "chat-title";
      title.onclick = () => loadChat(i);

      const delBtn = document.createElement("button");
      delBtn.textContent = "🗑";
      delBtn.className = "delete-chat-btn";
      delBtn.onclick = (e) => { e.stopPropagation(); deleteChat(i); };

      div.appendChild(title);
      div.appendChild(delBtn);
      chatList.appendChild(div);
    });
  }

  function addChat() {
    const chat = { title: "Chat " + (chats.length + 1), messages: [] };
    chats.push(chat);
    activeChatIndex = chats.length - 1;
    saveChats();
    renderChats();
    loadChat(activeChatIndex);
  }

  function loadChat(index) {
    activeChatIndex = index;
    const chat = chats[index];
    const chatBox = document.getElementById("chatBox");
    chatBox.innerHTML = "";
    chat.messages.forEach(msg => {
      if (msg.role === "user") addUserMessage(msg.text, false);
      else addAssistantMessage(msg.text, msg.latex || null, false);
    });
    saveChats();
    renderChats();
  }

  function deleteChat(index) {
    if (!confirm("Delete this chat?")) return;
    chats.splice(index, 1);
    if (activeChatIndex === index) {
      activeChatIndex = null;
      document.getElementById("chatBox").innerHTML = "";
    }
    saveChats();
    renderChats();
  }

  // ---------------- Messages ----------------
  function addUserMessage(message, save = true) {
    const chatBox = document.getElementById("chatBox");
    const div = document.createElement("div");
    div.className = "user-msg";
    div.innerText = message;
    chatBox.appendChild(div);
    chatBox.scrollTop = chatBox.scrollHeight;
    if (save && activeChatIndex !== null) {
      chats[activeChatIndex].messages.push({ role: "user", text: message });
      saveChats();
    }
  }

  function addAssistantMessage(message, latex = null, save = true) {
    const chatBox = document.getElementById("chatBox");
    const div = document.createElement("div");
    div.className = "jarvis-msg";
    div.innerText = message;

    if (latex) {
      const latexDiv = document.createElement("div");
      latexDiv.innerHTML = `\\(${latex}\\)`;
      div.appendChild(latexDiv);
      if (window.MathJax) MathJax.typesetPromise([latexDiv]);
    }

    chatBox.appendChild(div);
    chatBox.scrollTop = chatBox.scrollHeight;
    if (save && activeChatIndex !== null) {
      chats[activeChatIndex].messages.push({ role: "assistant", text: message, latex });
      saveChats();
    }
  }

  // ---------------- Typing ----------------
  function showTyping() {
    if (!document.getElementById("typingIndicator")) {
      const indicator = document.createElement("div");
      indicator.className = "typing-indicator";
      indicator.id = "typingIndicator";
      indicator.innerHTML = `<span class="dot"></span><span class="dot"></span><span class="dot"></span>Jarvis is thinking...`;
      document.getElementById("chatBox").appendChild(indicator);
      document.getElementById("chatBox").scrollTop = document.getElementById("chatBox").scrollHeight;
    }
  }
  function hideTyping() {
    const indicator = document.getElementById("typingIndicator");
    if (indicator) indicator.remove();
  }

  // ---------------- Handle user input ----------------
  const userInput = document.getElementById("userInput");
  const sendBtn = document.getElementById("sendBtn");
  const stopBtn = document.getElementById("stopBtn");
  const micBtn = document.getElementById("micBtn");
  const fileBtn = document.getElementById("fileBtn");
  const fileInput = document.getElementById("fileInput");

  async function handleUserMessage() {
    const text = userInput.value.trim();
    if (!text) return;
    addUserMessage(text);
    userInput.value = "";
    showTyping();
    try {
      const res = await fetch("/api/jarvis", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text }),
      });
      const data = await res.json();
      hideTyping();
      const reply = data.reply || "Sorry, could not process.";
      addAssistantMessage(reply, data.latex || null);
      speak(reply);
    } catch (err) {
      hideTyping();
      addAssistantMessage("Error connecting to server.");
      console.error(err);
    }
  }

  sendBtn.addEventListener("click", handleUserMessage);
  userInput.addEventListener("keypress", (e) => { if (e.key === "Enter") handleUserMessage(); });
  stopBtn.addEventListener("click", stopSpeak);

  // ---------------- Mic ----------------
  micBtn.addEventListener("click", async () => {
    try {
      const recognition = new (window.SpeechRecognition || window.webkitSpeechRecognition)();
      recognition.lang = "en-US";
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      if (siriWave) siriWave.setAmplitude(2);
      recognition.onresult = (e) => { userInput.value = e.results[0][0].transcript; handleUserMessage(); };
      recognition.onerror = () => { if (siriWave) siriWave.setAmplitude(0); };
      recognition.onend = () => { if (siriWave) siriWave.setAmplitude(0.5); };
      recognition.start();
    } catch {
      alert("Speech recognition not supported.");
    }
  });

  // ---------------- File ----------------
  fileBtn.addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", async () => {
    const file = fileInput.files[0];
    if (!file) return;
    addAssistantMessage("Processing file...");
    const formData = new FormData();
    formData.append("file", file);
    try {
      const res = await fetch("/upload", { method: "POST", body: formData });
      const data = await res.json();
      if (data.text) {
        const response = await fetch("/api/gpt", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt: data.text }),
        });
        const gptData = await response.json();
        addAssistantMessage(gptData.answer);
        speak(gptData.answer);
      }
    } catch (err) {
      addAssistantMessage("Error processing file.");
    }
  });

  // ---------------- Sidebar ----------------
  toggleBtn.addEventListener("click", () => sidebar.classList.toggle("collapsed"));
  newChatBtn.addEventListener("click", addChat);
  renderChats();
});
