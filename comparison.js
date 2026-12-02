import { isGenerating } from '../../../../script.js';
import { activeProvider, getProbeRoute, providers, savedModels } from './connections.js';
import { probeRoute } from './route-probe.js';

export function getRetryTarget() {
    const context = SillyTavern.getContext();
    const message = context.chat?.at(-1);
    if (context.groupId || isGenerating() || !message?.is_user || message.is_system) return null;
    const chatId = context.getCurrentChatId();
    if (!chatId) return null;
    return { chatId, characterId: context.characterId, message, text: message.mes };
}

export function assertRetryTarget(target) {
    const current = getRetryTarget();
    if (!current || current.chatId !== target.chatId || current.characterId !== target.characterId ||
        current.message !== target.message || current.text !== target.text) {
        throw new Error('当前对话已变化，请重新选择要重试的消息。');
    }
}

function button(label, action) {
    const control = document.createElement('button');
    control.type = 'button';
    control.className = 'relay-switch-secondary';
    control.textContent = label;
    control.addEventListener('click', action);
    return control;
}

function resultLabel(result) {
    if (result.elapsed === undefined) return result.status;
    const elapsed = (result.elapsed / 1000).toFixed(2);
    return `${result.streamed ? '首字' : '完整回复'} ${elapsed} 秒`;
}

export function createComparison(pane, useModel) {
    const input = pane.querySelector('[data-route-model]');
    const list = pane.querySelector('[data-route-list]');
    const testAll = pane.querySelector('[data-route-test-all]');
    const results = new Map();
    let rows = [], testing, frame = 0;

    function stop() {
        cancelAnimationFrame(frame);
        frame = 0;
        testing?.abort();
        testing = undefined;
        for (const row of rows) {
            row.test.disabled = !row.probe.data;
            row.status.textContent = row.message;
        }
        testAll.textContent = '测试全部';
        testAll.disabled = rows.filter(row => row.probe.data).length < 2;
    }

    async function testRoutes(requested) {
        if (testing) return;
        const batch = requested.filter(row => row.probe.data);
        if (!batch.length) return;
        const controller = new AbortController();
        testing = controller;
        for (const row of rows) row.test.disabled = true;
        testAll.textContent = '停止测速';
        testAll.disabled = false;
        try {
            for (const row of batch) {
                row.status.textContent = '测试中…';
                const result = await probeRoute(row.probe.data, controller.signal);
                if (controller.signal.aborted) return;
                if (results.size >= 80 && !results.has(row.key)) results.delete(results.keys().next().value);
                results.set(row.key, { ...result, at: Date.now() });
                row.message = resultLabel(result);
                row.status.textContent = row.message;
            }
        } catch {
            if (!controller.signal.aborted) {
                const failed = batch.find(row => row.status.textContent === '测试中…');
                if (failed) failed.message = '测试失败';
            }
        } finally {
            if (testing === controller) stop();
        }
    }

    function render() {
        frame = 0;
        const model = input.value.trim();
        const all = providers();
        const active = activeProvider(all);
        const retry = getRetryTarget();
        rows = [];
        if (!model) {
            list.textContent = '请输入要对比的模型 ID。';
            testAll.disabled = true;
            return;
        }

        for (const provider of all) {
            if (provider.profiles && provider.profiles[0]?.mode !== 'cc') continue;
            if (provider.source !== 'custom' && !savedModels(provider).has(model) &&
                !(active?.id === provider.id && SillyTavern.getContext().getChatCompletionModel?.() === model)) continue;
            const probe = getProbeRoute(provider, model);
            const key = JSON.stringify([provider.id, model]);
            const result = results.get(key);
            const fresh = result && Date.now() - result.at < 300000;
            const message = probe.unavailable || (fresh ? resultLabel(result) : '待测试');
            const card = document.createElement('article');
            card.className = 'relay-switch-route';
            const name = document.createElement('strong');
            name.textContent = provider.name;
            const status = document.createElement('small');
            status.setAttribute('role', 'status');
            status.textContent = message;
            const actions = document.createElement('div');
            actions.className = 'relay-switch-route-actions';
            const row = { probe, key, message, status, card };
            row.test = button('测速', () => testRoutes([row]));
            const use = button('使用', () => useModel(provider, model));
            actions.append(row.test, use);
            if (retry && probe.data && active?.id !== provider.id) {
                actions.append(button('换源重试', () => useModel(provider, model, retry)));
            }
            card.append(name, status, actions);
            rows.push(row);
        }
        if (rows.length) list.replaceChildren(...rows.map(row => row.card));
        else list.textContent = '已添加的来源里找不到这个模型。';
        stop();
    }

    input.addEventListener('input', () => {
        stop();
        frame = requestAnimationFrame(render);
    });
    testAll.addEventListener('click', () => {
        if (testing) stop();
        else testRoutes(rows);
    });
    return {
        show(model) {
            stop();
            input.value = model || '';
            render();
        },
        stop,
    };
}
