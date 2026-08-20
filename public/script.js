const STORAGE_KEY = 'chatbot-settings';
const HISTORY_KEY = 'chatbot-history';

const PROVIDER_META = {
  google: {
    label: 'Google (Gemini)',
    keyUrl: 'https://aistudio.google.com/app/apikey',
    defaultModel: 'gemini-2.5-flash'
  },
  anthropic: {
    label: 'Anthropic (Claude)',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    defaultModel: 'claude-sonnet-5'
  },
  openai: {
    label: 'OpenAI',
    keyUrl: 'https://platform.openai.com/api-keys',
    defaultModel: 'gpt-4o-mini'
  }
};

let settings = loadSettings();
let history = loadHistory();
let isSending = false;

function saveToStorage() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
}

function loadHistory() {
  try {
    const parsed = JSON.parse(localStorage.getItem(HISTORY_KEY));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveHistory() {
  localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
}

const elements = {
  body: document.body,
  messages: document.getElementById('messages'),
  form: document.getElementById('chatForm'),
  input: document.getElementById('messageInput'),
  sendButton: document.getElementById('sendButton'),
  settingsButton: document.getElementById('settingsButton'),
  settingsModal: document.getElementById('settingsModal'),
  closeSettingsButton: document.getElementById('closeSettingsButton'),
  newChatButton: document.getElementById('newChatButton'),
  providerSelect: document.getElementById('providerSelect'),
  apiKeyInput: document.getElementById('apiKeyInput'),
  apiKeyLink: document.getElementById('apiKeyLink'),
  modelSelect: document.getElementById('modelSelect'),
  refreshModelsLink: document.getElementById('refreshModelsLink'),
  themeToggle: document.getElementById('themeToggle'),
  saveSettingsButton: document.getElementById('saveSettingsButton')
};

init();

function init() {
  applyTheme(settings.theme);
  syncSettingsForm();
  renderMessages();

  elements.form.addEventListener('submit', sendMessage);
  elements.input.addEventListener('input', resizeInput);
  elements.input.addEventListener('keydown', handleComposerKeydown);
  elements.settingsButton.addEventListener('click', openSettings);
  elements.closeSettingsButton.addEventListener('click', closeSettings);
  elements.newChatButton.addEventListener('click', startNewChat);
  elements.settingsModal.addEventListener('click', closeWhenBackdropClicked);
  elements.providerSelect.addEventListener('change', handleProviderChange);
  elements.themeToggle.addEventListener('change', handleThemeToggle);
  elements.refreshModelsLink.addEventListener('click', handleRefreshModels);
  elements.saveSettingsButton.addEventListener('click', saveSettings);
}

function defaultProviderSettings() {
  const providers = {};
  Object.keys(PROVIDER_META).forEach((provider) => {
    providers[provider] = { apiKey: '', model: PROVIDER_META[provider].defaultModel };
  });
  return providers;
}

function loadSettings() {
  const fallback = { provider: 'google', theme: 'light', providers: defaultProviderSettings() };

  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (!parsed) return fallback;

    return {
      provider: PROVIDER_META[parsed.provider] ? parsed.provider : 'google',
      theme: parsed.theme || 'light',
      providers: { ...defaultProviderSettings(), ...parsed.providers }
    };
  } catch {
    return fallback;
  }
}

function currentProviderSettings() {
  return settings.providers[settings.provider];
}

function renderMessages(pendingMessages = []) {
  const allMessages = history.concat(pendingMessages);
  elements.messages.innerHTML = '';

  if (!allMessages.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'Start a new conversation.';
    elements.messages.appendChild(empty);
    return;
  }

  allMessages.forEach((message) => {
    const row = document.createElement('article');
    row.className = `message ${message.role}${message.error ? ' error' : ''}`;

    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    bubble.textContent = message.content;

    row.appendChild(bubble);
    elements.messages.appendChild(row);
  });

  elements.messages.scrollTop = elements.messages.scrollHeight;
}

function startNewChat() {
  history = [];
  saveHistory();
  renderMessages();
}

async function sendMessage(event) {
  event.preventDefault();

  if (isSending) return;

  const text = elements.input.value.trim();
  if (!text) return;

  const providerSettings = currentProviderSettings();

  if (!providerSettings.apiKey) {
    openSettings();
    renderMessages([{ role: 'assistant', content: 'Enter an API key in Settings first.', error: true }]);
    return;
  }

  history.push({ role: 'user', content: text });
  saveHistory();

  elements.input.value = '';
  resizeInput();
  setSending(true);
  renderMessages([{ role: 'assistant', content: 'Thinking...' }]);

  try {
    const response = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: text,
        messages: history.map(({ role, content }) => ({ role, content })),
        provider: settings.provider,
        apiKey: providerSettings.apiKey,
        model: providerSettings.model
      })
    });

    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || 'Request failed.');
    }

    history.push({ role: 'assistant', content: data.reply });
    saveHistory();
    renderMessages();
  } catch (error) {
    history.push({ role: 'assistant', content: error.message || 'Something went wrong.', error: true });
    saveHistory();
    renderMessages();
  } finally {
    setSending(false);
  }
}

function setSending(value) {
  isSending = value;
  elements.sendButton.disabled = value;
  elements.input.disabled = value;
}

function resizeInput() {
  elements.input.style.height = 'auto';
  elements.input.style.height = `${elements.input.scrollHeight}px`;
}

function handleComposerKeydown(event) {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    elements.form.requestSubmit();
  }
}

function openSettings() {
  syncSettingsForm();
  elements.settingsModal.classList.remove('hidden');
}

function closeSettings() {
  elements.settingsModal.classList.add('hidden');
}

function closeWhenBackdropClicked(event) {
  if (event.target === elements.settingsModal) {
    closeSettings();
  }
}

function syncSettingsForm() {
  const providerSettings = currentProviderSettings();
  const meta = PROVIDER_META[settings.provider];

  elements.providerSelect.value = settings.provider;
  elements.apiKeyInput.value = providerSettings.apiKey;
  elements.apiKeyInput.placeholder = `Paste your ${meta.label} API key`;
  elements.apiKeyLink.href = meta.keyUrl;
  elements.themeToggle.value = settings.theme;

  elements.modelSelect.innerHTML = '';
  const option = document.createElement('option');
  option.value = providerSettings.model || meta.defaultModel;
  option.textContent = option.value;
  elements.modelSelect.appendChild(option);
  elements.modelSelect.value = option.value;
}

function handleProviderChange() {

  const previousProvider = Object.keys(PROVIDER_META).find(
    (provider) => elements.apiKeyInput.value === settings.providers[provider].apiKey
  ) || settings.provider;
  settings.providers[previousProvider].apiKey = elements.apiKeyInput.value.trim();

  settings.provider = elements.providerSelect.value;
  syncSettingsForm();
}

function handleThemeToggle() {
  settings.theme = elements.themeToggle.value;
  saveToStorage();
  applyTheme(settings.theme);
}

async function handleRefreshModels(event) {
  event.preventDefault();

  const apiKey = elements.apiKeyInput.value.trim();
  if (!apiKey) {
    elements.refreshModelsLink.textContent = 'Enter an API key first';
    setTimeout(() => {
      elements.refreshModelsLink.textContent = 'Load available models';
    }, 2000);
    return;
  }

  const originalLabel = elements.refreshModelsLink.textContent;
  elements.refreshModelsLink.textContent = 'Loading...';

  try {
    const response = await fetch('/api/models', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: settings.provider, apiKey })
    });

    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || 'Could not load models.');
    }

    const models = data.models.length ? data.models : [data.defaultModel];
    elements.modelSelect.innerHTML = '';
    models.forEach((modelName) => {
      const option = document.createElement('option');
      option.value = modelName;
      option.textContent = modelName;
      elements.modelSelect.appendChild(option);
    });
    elements.refreshModelsLink.textContent = `Loaded ${models.length} model(s)`;
  } catch (error) {
    elements.refreshModelsLink.textContent = error.message || 'Could not load models.';
  } finally {
    setTimeout(() => {
      elements.refreshModelsLink.textContent = originalLabel;
    }, 2500);
  }
}

function saveSettings() {
  const providerSettings = currentProviderSettings();
  providerSettings.apiKey = elements.apiKeyInput.value.trim();
  providerSettings.model = elements.modelSelect.value || PROVIDER_META[settings.provider].defaultModel;
  saveToStorage();
  closeSettings();
}

function applyTheme(theme) {
  elements.body.classList.toggle('dark', theme === 'dark');
}
