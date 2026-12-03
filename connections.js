import { SECRET_KEYS, readSecretState, secret_state, updateSecretDisplay } from '../../../secrets.js';
import { proxies } from '../../../openai.js';
import { SlashCommandParser } from '../../../slash-commands/SlashCommandParser.js';
import { isGenerating } from '../../../../script.js';

export const sources = {
    custom: ['OpenAI 兼容中转站', SECRET_KEYS.CUSTOM, 'custom_model_id', true],
    openai: ['OpenAI', SECRET_KEYS.OPENAI, 'model_openai_select', true],
    claude: ['Anthropic Claude', SECRET_KEYS.CLAUDE, 'model_claude_select', false],
    makersuite: ['Google Gemini', SECRET_KEYS.MAKERSUITE, 'model_google_select', true],
    deepseek: ['DeepSeek', SECRET_KEYS.DEEPSEEK, 'model_deepseek_select', true],
    openrouter: ['OpenRouter', SECRET_KEYS.OPENROUTER, 'model_openrouter_select', true],
    mistralai: ['Mistral AI', SECRET_KEYS.MISTRALAI, 'model_mistralai_select', true],
    groq: ['Groq', SECRET_KEYS.GROQ, 'model_groq_select', true],
    xai: ['xAI', SECRET_KEYS.XAI, 'model_xai_select', true],
    moonshot: ['Moonshot AI', SECRET_KEYS.MOONSHOT, 'model_moonshot_select', true],
};

const context = () => SillyTavern.getContext();
const settings = () => context().extensionSettings;
const stored = () => settings().quickRelaySwitch ??= { providers: [], active: '' };

export function providers() {
    const groups = new Map();
    for (const profile of settings().connectionManager?.profiles ?? []) {
        const key = 'legacy:' + JSON.stringify([profile.mode, profile.api, profile['api-url'], profile['secret-id'], profile.proxy]);
        const group = groups.get(key) ?? { id: key, name: profile.name, source: profile.api, url: profile['api-url'], secretId: profile['secret-id'], profiles: [], models: [] };
        group.profiles.push(profile);
        if (profile.model && !group.models.includes(profile.model)) group.models.push(profile.model);
        groups.set(key, group);
    }
    for (const group of groups.values()) {
        group.models = [...new Set([...group.models, ...(stored().legacyModels?.[group.id] ?? [])])];
    }
    return [...stored().providers, ...groups.values()];
}

export function activeProvider(list) {
    const state = context(), nativeId = settings().connectionManager?.selectedProfile;
    if (nativeId) return list.find(p => p.profiles?.some(profile => profile.id === nativeId));
    return list.find(p => p.id === stored().active && p.source === state.chatCompletionSettings?.chat_completion_source
        && (p.source !== 'custom' || p.url === state.chatCompletionSettings.custom_url));
}

export function favoriteModels() {
    return Array.isArray(stored().favorites) ? stored().favorites : [];
}

export function toggleFavorite(providerId, model) {
    const favorites = favoriteModels();
    const index = favorites.findIndex(entry => entry.providerId === providerId && entry.model === model);
    stored().favorites = index < 0
        ? [{ providerId, model }, ...favorites]
        : favorites.filter((_, entryIndex) => entryIndex !== index);
    context().saveSettingsDebounced();
    return index < 0;
}

async function post(path, data, signal) {
    const response = await fetch(path, {
        method: 'POST',
        headers: context().getRequestHeaders(),
        body: JSON.stringify(data),
        signal,
    });
    if (!response.ok) throw new Error('酒馆请求失败，请检查供应商配置。');
    return response;
}

function endpoint(value) {
    let url;
    try { url = new URL(value); } catch { throw new Error('请输入完整的 API 地址。'); }
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.hash) {
        throw new Error('请输入 HTTP(S) 地址，密钥请填在独立字段。');
    }
    return url.toString().replace(/\/$/, '');
}

export async function addProvider({ name, source, url, apiKey }) {
    const entry = sources[source];
    if (!name || !entry) throw new Error('请填写供应商名称并选择 API 类型。');
    if (providers().some(p => p.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
        throw new Error('这个供应商名称已被使用。');
    }
    const address = source === 'custom' ? endpoint(url) : '';
    const key = entry[1];
    const previous = secret_state[key]?.find(s => s.active)?.id;
    const active = context();
    if (!apiKey) throw new Error('请填写这个供应商的 API 密钥。');
    if (!previous && source === active.chatCompletionSettings?.chat_completion_source && active.mainApi === 'openai'
        && source === 'custom' && active.chatCompletionSettings.custom_url && active.chatCompletionSettings.custom_url !== address) {
        throw new Error('请先离开当前无密钥的中转连接，再添加新中转。');
    }
    const { id } = await post('/api/secrets/write', { key, value: apiKey, label: name }).then(r => r.json());
    if (!id) throw new Error('酒馆未返回密钥引用。');
    if (previous) await post('/api/secrets/rotate', { key, id: previous });
    await readSecretState();
    updateSecretDisplay();
    const provider = { id: crypto.randomUUID(), name, source, url: address, secretId: id, models: [] };
    stored().providers.push(provider);
    context().saveSettingsDebounced();
    return provider;
}

export function savedModels(provider) {
    const catalog = new Map(provider.models.map(id => [id, id]));
    const spec = sources[provider.source];
    // Official dropdowns with bundled model choices can be read without switching routes.
    if (spec && !spec[3]) {
        for (const option of document.getElementById(spec[2])?.options ?? []) {
            if (option.value && !option.disabled) catalog.set(option.value, option.text || option.value);
        }
    }
    return catalog;
}

export async function fetchModels(provider, signal) {
    const spec = sources[provider.source];
    if (!spec?.[3] || !provider.secretId || provider.profiles?.some(p => p.proxy && p.proxy !== 'None')) return [];
    const payload = { chat_completion_source: provider.source, secret_id: provider.secretId };
    if (provider.source === 'custom') payload.custom_url = endpoint(provider.url);
    const data = await post('/api/backends/chat-completions/status', payload, signal).then(r => r.json());
    if (!Array.isArray(data.data) || data.error) throw new Error('供应商未返回可用模型。');
    return data.data.filter(item => typeof item?.id === 'string' && item.id.trim())
        .map(item => [item.id, typeof item.name === 'string' && item.name !== item.id ? item.name : item.id]);
}

export function getProbeRoute(provider, model) {
    const spec = sources[provider.source];
    const profile = provider.profiles?.find(p => p.model === model) ?? provider.profiles?.[0];
    if (!spec || (profile && profile.mode !== 'cc')) {
        return { unavailable: '仅支持聊天补全来源' };
    }
    const data = {
        chat_completion_source: provider.source,
        model,
        custom_prompt_post_processing: profile?.['prompt-post-processing'],
    };
    if (provider.source !== 'custom' && profile?.proxy && profile.proxy !== 'None') {
        const proxy = proxies.find(item => item.name === profile.proxy);
        if (!proxy?.url) return { unavailable: '代理预设已不存在' };
        data.reverse_proxy = proxy.url;
        data.proxy_password = proxy.password;
    }
    if (provider.secretId && secret_state[spec[1]]?.some(item => item.id === provider.secretId)) {
        data.secret_id = provider.secretId;
    } else if (!data.reverse_proxy || !['openai', 'claude', 'makersuite', 'deepseek', 'xai', 'moonshot'].includes(provider.source)) {
        return { unavailable: '请先绑定来源密钥' };
    }
    if (provider.source === 'custom') {
        try {
            data.custom_url = endpoint(provider.url);
        } catch {
            return { unavailable: '中转地址无效' };
        }
    }
    return { data };
}

function command(name, value, args = {}) {
    return SlashCommandParser.commands[name].callback({ quiet: 'true', connect: 'false', ...args }, value);
}

function setControl(id, value, event = 'change') {
    const control = document.getElementById(id);
    if (!control) throw new Error('酒馆未提供这个连接控件。');
    if (control.value === value) return;
    control.value = value;
    window.jQuery(control).trigger(event);
}

export async function applyModel(provider, model, select, { waitForConnection = false } = {}) {
    if (!model || isGenerating()) throw new Error('请等待当前回复生成完毕。');
    const profile = provider.profiles?.find(p => p.model === model) ?? provider.profiles?.[0];
    const spec = sources[provider.source];
    if (!spec || (profile && profile.mode !== 'cc')) {
        if (!profile || profile.model !== model) throw new Error('请在 API 连接页管理这个供应商的模型。');
        if (select.value !== profile.id) {
            select.value = profile.id;
            select.dispatchEvent(new Event('change', { bubbles: true }));
        }
        return;
    }
    if (provider.source === 'custom') endpoint(provider.url);
    if (!provider.secretId && secret_state[spec[1]]?.some(s => s.active)) {
        throw new Error('这条旧连接没有绑定密钥，请在 API 连接页保存带密钥的配置。');
    }
    if (provider.secretId && !secret_state[spec[1]]?.some(s => s.id === provider.secretId)) {
        throw new Error('这条连接的密钥已不存在，请重新添加供应商。');
    }
    const modelControl = document.getElementById(spec[2]);
    if (!modelControl) throw new Error('这个模型类型在当前酒馆版本不可用。');
    if (provider.secretId && !secret_state[spec[1]]?.some(s => s.id === provider.secretId && s.active)) {
        await post('/api/secrets/rotate', { key: spec[1], id: provider.secretId });
        await readSecretState();
        updateSecretDisplay();
    }
    if (provider.source === 'custom') await command('api-url', provider.url, { api: 'custom' });
    if (provider.source !== 'custom') {
        const proxy = profile?.proxy || 'None';
        if (await command('proxy', proxy) !== proxy) throw new Error('这条连接的代理配置不可用。');
    }
    setControl('chat_completion_source', provider.source);
    setControl('main_api', 'openai');
    if (modelControl instanceof HTMLSelectElement && ![...modelControl.options].some(o => o.value === model)) {
        modelControl.add(new Option(model, model));
    }
    setControl(spec[2], model, provider.source === 'custom' ? 'input' : 'change');
    if (context().getChatCompletionModel() !== model) throw new Error('酒馆没有应用所选模型。');
    const connection = settings().connectionManager;
    const nativeId = profile?.model === model ? profile.id : '';
    if (connection) connection.selectedProfile = nativeId;
    select.value = nativeId;
    stored().active = provider.id;
    if (!provider.profiles) {
        if (!provider.models.includes(model)) provider.models.push(model);
    } else if (!provider.models.includes(model)) {
        const saved = stored().legacyModels ??= {};
        (saved[provider.id] ??= []).push(model);
    }
    context().saveSettingsDebounced();
    const connect = document.getElementById('api_button_openai');
    if (!waitForConnection) {
        connect?.click();
        return;
    }
    if (!connect) throw new Error('酒馆的连接按钮不可用。');
    const connecting = window.jQuery(connect).triggerHandler('click');
    if (provider.source === 'custom' && context().onlineStatus !== 'no_connection') {
        Promise.resolve(connecting).catch(() => {});
        return;
    }
    let timeout;
    try {
        await Promise.race([
            connecting,
            new Promise((_, reject) => {
                timeout = setTimeout(() => reject(new Error('酒馆连接检查还没完成，可以稍后重试。')), 12000);
            }),
        ]);
    } finally {
        clearTimeout(timeout);
    }
    if (context().onlineStatus === 'no_connection') throw new Error('酒馆还没有连接到这个来源。');
}
