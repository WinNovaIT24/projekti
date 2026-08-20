const express = require('express');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const providerInfo = {
  google: {
    name: 'Google',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    model: 'gemini-2.5-flash'
  },
  anthropic: {
    name: 'Anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    model: 'claude-sonnet-5'
  },
  openai: {
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini'
  }
};

function defaultModelFor(provider) {
  return providerInfo[provider]?.model || providerInfo.google.model;
}

function cleanMessages(messages, latestMessage) {
  const source = Array.isArray(messages) && messages.length
    ? messages
    : [{ role: 'user', content: latestMessage }];

  return source
    .filter((message) => message && typeof message.content === 'string')
    .map((message) => ({
      role: message.role === 'assistant' ? 'assistant' : 'user',
      content: message.content.trim()
    }))
    .filter((message) => message.content);
}

function toGeminiContents(messages) {
  return messages.map((message) => ({
    role: message.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: message.content }]
  }));
}

async function callGoogle({ apiKey, messages, model }) {
  const selectedModel = model || providerInfo.google.model;
  const endpoint = `${providerInfo.google.baseUrl}/models/${selectedModel}:generateContent`;
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey
    },
    body: JSON.stringify({
      contents: toGeminiContents(messages)
    })
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(body || `Google returned HTTP ${response.status}.`);
  }

  const data = await response.json();
  const text = data?.candidates?.[0]?.content?.parts
    ?.map((part) => part.text || '')
    .join('')
    .trim();

  if (!text) {
    throw new Error('Google did not return a text response.');
  }

  return text;
}

async function callAnthropic({ apiKey, messages, model }) {
  const selectedModel = model || providerInfo.anthropic.model;
  const endpoint = `${providerInfo.anthropic.baseUrl}/messages`;
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify({
      model: selectedModel,
      max_tokens: 2048,
      messages: messages.map((message) => ({
        role: message.role,
        content: message.content
      }))
    })
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(body || `Anthropic returned HTTP ${response.status}.`);
  }

  const data = await response.json();
  const text = data?.content
    ?.filter((block) => block.type === 'text')
    .map((block) => block.text || '')
    .join('')
    .trim();

  if (!text) {
    throw new Error('Anthropic did not return a text response.');
  }

  return text;
}

async function callOpenAI({ apiKey, messages, model }) {
  const selectedModel = model || providerInfo.openai.model;
  const endpoint = `${providerInfo.openai.baseUrl}/chat/completions`;
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: selectedModel,
      messages: messages.map((message) => ({
        role: message.role,
        content: message.content
      }))
    })
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(body || `OpenAI returned HTTP ${response.status}.`);
  }

  const data = await response.json();
  const text = data?.choices?.[0]?.message?.content?.trim();

  if (!text) {
    throw new Error('OpenAI did not return a text response.');
  }

  return text;
}

function normalizeGoogleModels(data) {
  return (data?.models || [])
    .filter((model) => model?.supportedGenerationMethods?.includes('generateContent'))
    .map((model) => model.name?.replace(/^models\//, ''))
    .filter(Boolean)
    .sort();
}

function normalizeAnthropicModels(data) {
  return (data?.data || [])
    .map((model) => model.id)
    .filter(Boolean)
    .sort();
}

function normalizeOpenAIModels(data) {
  const excluded = ['embedding', 'whisper', 'tts', 'dall-e', 'moderation', 'davinci', 'babbage'];
  return (data?.data || [])
    .map((model) => model.id)
    .filter(Boolean)
    .filter((id) => !excluded.some((term) => id.includes(term)))
    .sort();
}

async function fetchJson(response, providerName) {
  if (!response.ok) {
    const body = await response.text();
    throw new Error(body || `${providerName} returned HTTP ${response.status}.`);
  }

  return response.json();
}

async function listGoogleModels({ apiKey }) {
  const response = await fetch(`${providerInfo.google.baseUrl}/models`, {
    headers: {
      'x-goog-api-key': apiKey
    }
  });

  const data = await fetchJson(response, 'Google');
  return normalizeGoogleModels(data);
}

async function listAnthropicModels({ apiKey }) {
  const response = await fetch(`${providerInfo.anthropic.baseUrl}/models`, {
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01'
    }
  });

  const data = await fetchJson(response, 'Anthropic');
  return normalizeAnthropicModels(data);
}

async function listOpenAIModels({ apiKey }) {
  const response = await fetch(`${providerInfo.openai.baseUrl}/models`, {
    headers: {
      Authorization: `Bearer ${apiKey}`
    }
  });

  const data = await fetchJson(response, 'OpenAI');
  return normalizeOpenAIModels(data);
}

const providers = {
  google: { call: callGoogle, listModels: listGoogleModels },
  anthropic: { call: callAnthropic, listModels: listAnthropicModels },
  openai: { call: callOpenAI, listModels: listOpenAIModels }
};

app.post('/api/models', async (req, res) => {
  const {
    provider = 'google',
    apiKey
  } = req.body || {};

  if (!apiKey || typeof apiKey !== 'string') {
    return res.status(400).json({ error: 'API key is required to load models.' });
  }

  const normalizedProvider = String(provider).toLowerCase();
  const selectedProvider = providers[normalizedProvider];

  if (!selectedProvider) {
    return res.status(400).json({ error: `Unknown provider "${provider}".` });
  }

  try {
    const models = await selectedProvider.listModels({ apiKey: apiKey.trim() });
    return res.json({
      models,
      defaultModel: defaultModelFor(normalizedProvider)
    });
  } catch (error) {
    console.error('Model lookup failed:', error.message);
    return res.status(502).json({
      error: error.message || 'Could not load models.'
    });
  }
});

app.post('/api/chat', async (req, res) => {
  const {
    message,
    messages,
    provider = 'google',
    apiKey,
    model
  } = req.body || {};

  if (!message || typeof message !== 'string') {
    return res.status(400).json({ error: 'Message is required.' });
  }

  if (!apiKey || typeof apiKey !== 'string') {
    return res.status(400).json({ error: 'API key is required. Add it in Settings.' });
  }

  const normalizedProvider = String(provider).toLowerCase();
  const selectedProvider = providers[normalizedProvider];
  const chatMessages = cleanMessages(messages, message);

  if (!selectedProvider) {
    return res.status(400).json({ error: `Unknown provider "${provider}".` });
  }

  try {
    const reply = await selectedProvider.call({
      apiKey: apiKey.trim(),
      messages: chatMessages,
      model: model?.trim()
    });

    return res.json({ reply });
  } catch (error) {
    console.error('Chat request failed:', error.message);
    return res.status(502).json({
      error: error.message || 'The provider request failed.'
    });
  }
});

app.get('/health', (req, res) => {
  res.json({ ok: true });
});

app.listen(PORT, () => {
  console.log(`Chatbot running at http://localhost:${PORT}`);
});
