import { activeProvider, addProvider, applyModel, favoriteModels, fetchModels, providers, savedModels, sources, toggleFavorite } from './connections.js';
import { assertRetryTarget, createComparison } from './comparison.js';

const { eventSource, eventTypes } = SillyTavern.getContext();

function installPicker() {
    const native = document.getElementById('connection_profiles');
    const composer = document.getElementById('send_form');
    const input = document.getElementById('send_textarea');
    if (!native || !composer || !input || document.getElementById('relay-switch-dialog')) return;

    const row = document.createElement('div');
    row.className = 'relay-switch-compose-row';
    row.innerHTML = '<button type="button" class="relay-switch-compose" aria-haspopup="dialog" aria-controls="relay-switch-dialog" aria-expanded="false"><span>快切</span><i aria-hidden="true"></i></button>';
    composer.append(row);
    const chip = row.querySelector('button');

    const dialog = document.createElement('dialog');
    dialog.id = 'relay-switch-dialog';
    dialog.className = 'relay-switch';
    dialog.setAttribute('aria-labelledby', 'relay-switch-title');
    dialog.innerHTML = `
        <header class="relay-switch-head">
            <button type="button" data-back aria-label="返回上一级" hidden>‹</button>
            <h2 id="relay-switch-title" tabindex="-1">API 来源</h2>
            <button type="button" class="relay-switch-link" data-add autofocus>＋ 配置 API 来源</button>
            <button type="button" data-compare-link>对比来源</button>
            <button type="button" data-close aria-label="关闭">×</button>
        </header>
        <div class="relay-switch-panes">
        <section data-providers aria-label="API 来源">
            <section data-favorites aria-labelledby="relay-switch-favorites-title" hidden>
                <h3 id="relay-switch-favorites-title">收藏模型</h3>
                <div class="relay-switch-list" data-favorite-list></div>
            </section>
            <div class="relay-switch-list" data-supplier-list></div>
        </section>
        <section data-models aria-label="模型" hidden>
            <input type="search" data-search placeholder="搜索模型" aria-label="搜索模型" autocomplete="off">
            <div class="relay-switch-list" data-model-list></div>
            <form data-manual class="relay-switch-manual">
                <input name="model" placeholder="输入模型 ID" aria-label="输入模型 ID" required autocomplete="off" spellcheck="false">
                <button type="submit">使用</button>
            </form>
        </section>
        <form data-new class="relay-switch-add" hidden>
            <label>来源名称<input name="name" required maxlength="80" autocomplete="off"></label>
            <label>API 类型<select name="source"></select></label>
            <label data-endpoint>API 基础地址<input name="url" type="url" placeholder="https://example.com/v1" autocomplete="off"></label>
            <label>API 密钥<input name="apiKey" type="password" required autocomplete="new-password" spellcheck="false"></label>
            <button type="submit" class="relay-switch-primary">保存来源</button>
        </form>
        <section data-compare class="relay-switch-compare" aria-label="对比来源" hidden>
            <label>模型 ID<input data-route-model autocomplete="off" spellcheck="false"></label>
            <div class="relay-switch-probe-toolbar">
                <small>测速会发送一条固定短句，可能消耗少量额度。</small>
                <button type="button" class="relay-switch-secondary" data-route-test-all>测试全部</button>
            </div>
            <div class="relay-switch-list" data-route-list></div>
        </section>
        </div>
        <p data-status role="status" hidden></p>
    `;
    document.body.append(dialog);

    const find = selector => dialog.querySelector(selector);
    const panes = {
        providers: find('[data-providers]'), models: find('[data-models]'),
        add: find('[data-new]'), compare: find('[data-compare]'),
    };
    const title = find('h2'), back = find('[data-back]'), close = find('[data-close]');
    const add = find('[data-add]'), compareLink = find('[data-compare-link]');
    const supplierList = find('[data-supplier-list]'), modelList = find('[data-model-list]');
    const favoriteGroup = find('[data-favorites]'), favoriteList = find('[data-favorite-list]');
    const status = find('[data-status]'), search = find('[data-search]'), manual = find('[data-manual]');
    const form = panes.add;
    const viewport = window.visualViewport;
    for (const [key, value] of Object.entries(sources)) form.elements.source.add(new Option(value[0], key));

    const comparison = createComparison(panes.compare, (provider, model, retry) => chooseModel(model, provider, retry));
    let target, catalog = new Map(), request, busy = false, geometry, positionFrame = 0, compareFrom;
    const say = message => { status.textContent = message; status.hidden = !message; };

    function readGeometry() {
        return {
            top: viewport?.offsetTop ?? 0,
            left: viewport?.offsetLeft ?? 0,
            height: viewport?.height ?? innerHeight,
            width: viewport?.width ?? innerWidth,
            layoutHeight: innerHeight,
            anchor: chip.getBoundingClientRect(),
        };
    }

    function positionPicker() {
        if (!geometry) return;
        const edge = 8;
        const { top, left, height, width, layoutHeight, anchor } = geometry;
        const panelWidth = Math.min(width - 2 * edge, dialog.dataset.page === 'providers' ? 300 : 360);
        const availableAbove = anchor.top - top - 2 * edge;
        const anchored = anchor.bottom <= top + height + edge && availableAbove >= Math.min(180, height / 2);
        const bottom = anchored ? anchor.top - edge : top + height - edge;
        const panelLeft = Math.max(left + edge, Math.min(anchor.left, left + width - panelWidth - edge));
        dialog.style.width = panelWidth + 'px';
        dialog.style.left = panelLeft + 'px';
        dialog.style.bottom = layoutHeight - bottom + 'px';
        dialog.style.maxHeight = bottom - top - edge + 'px';
        dialog.style.transformOrigin = (anchor.left + anchor.width / 2 - panelLeft) + 'px bottom';
    }

    function schedulePosition() {
        if (!dialog.open || positionFrame) return;
        positionFrame = requestAnimationFrame(() => {
            positionFrame = 0;
            if (!dialog.open) return;
            geometry = readGeometry();
            positionPicker();
        });
    }

    function page(name, heading) {
        dialog.dataset.page = name;
        title.textContent = heading;
        for (const [key, pane] of Object.entries(panes)) {
            pane.hidden = key !== name;
            pane.inert = pane.hidden;
        }
        back.hidden = name === 'providers';
        add.hidden = name !== 'providers';
        compareLink.hidden = name !== 'providers' && name !== 'models';
        positionPicker();
        say('');
    }

    function updateChip() {
        const context = SillyTavern.getContext();
        const active = activeProvider(providers());
        const model = context.mainApi === 'openai' ? context.getChatCompletionModel?.() : null;
        const label = model || active?.models[0] || '选择模型';
        chip.querySelector('span').textContent = label;
        chip.title = '快切：' + label;
        chip.setAttribute('aria-label', '快切，当前模型 ' + label);
    }

    function item(heading, description, current, action) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'relay-switch-item';
        button.setAttribute('aria-current', String(current));
        const name = document.createElement('strong');
        name.textContent = heading;
        button.append(name);
        if (description && description !== heading) {
            const text = document.createElement('small');
            text.textContent = description;
            button.append(text);
        }
        button.addEventListener('click', () => { if (!busy) action(); });
        return button;
    }

    function modelRow(provider, model, name, description, current, favorite, onRemove) {
        const row = document.createElement('div');
        row.className = 'relay-switch-model-row';
        const use = item(name, description, current, () => chooseModel(model, provider));
        use.dataset.modelId = model;
        use.title = name === model ? name : name + ' (' + model + ')';
        const star = document.createElement('button');
        star.type = 'button';
        star.className = 'relay-switch-star';
        star.dataset.modelId = model;
        star.setAttribute('aria-label', '收藏 ' + name + '（' + provider.name + '）');
        function updateStar(selected) {
            star.setAttribute('aria-pressed', String(selected));
            star.title = selected ? '取消收藏' : '收藏';
            star.textContent = selected ? '★' : '☆';
        }
        updateStar(favorite);
        star.addEventListener('click', () => {
            if (busy) return;
            const selected = toggleFavorite(provider.id, model);
            updateStar(selected);
            if (!selected && onRemove) onRemove(row);
        });
        row.append(use, star);
        return row;
    }

    function renderProviders() {
        const list = providers(), active = activeProvider(list);
        const current = SillyTavern.getContext().getChatCompletionModel?.();
        const byId = new Map(list.map(p => [p.id, p]));
        const favorites = favoriteModels().flatMap(({ providerId, model }) => {
            const provider = byId.get(providerId);
            if (!provider) return [];
            return [modelRow(provider, model, model, provider.name, provider.id === active?.id && model === current,
                true, row => {
                    row.remove();
                    favoriteGroup.hidden = !favoriteList.childElementCount;
                    (favoriteList.querySelector('button') ?? supplierList.querySelector('button') ?? add)
                        .focus({ preventScroll: true });
                })];
        });
        favoriteList.replaceChildren(...favorites);
        favoriteGroup.hidden = !favorites.length;
        supplierList.replaceChildren(...list.map(p => {
            const label = sources[p.source]?.[0] || p.source;
            const domain = p.source === 'custom' && URL.canParse(p.url) ? new URL(p.url).host : label;
            const button = item(p.name, domain, p.id === active?.id, () => showModels(p));
            button.dataset.providerId = p.id;
            return button;
        }));
    }

    function showProviders() {
        request?.abort();
        request = undefined;
        comparison.stop();
        target = undefined;
        page('providers', 'API 来源');
        renderProviders();
        if (!supplierList.childElementCount) say('还没有配置 API 来源。');
        if (dialog.open) add.focus({ preventScroll: true });
    }

    function showCatalog() {
        if (!target) return;
        const query = search.value.trim().toLocaleLowerCase();
        const active = activeProvider(providers());
        const current = SillyTavern.getContext().getChatCompletionModel?.();
        const focusedButton = modelList.contains(document.activeElement) ? document.activeElement : null;
        const favoriteIds = new Set(favoriteModels().filter(entry => entry.providerId === target.id).map(entry => entry.model));
        const rows = [...catalog].filter(([id, name]) => (id + ' ' + name).toLocaleLowerCase().includes(query))
            .map(([id, name]) => modelRow(target, id, name, id, target.id === active?.id && id === current, favoriteIds.has(id)));
        modelList.replaceChildren(...rows);
        if (focusedButton) {
            const column = focusedButton.classList.contains('relay-switch-star') ? 1 : 0;
            rows.find(row => row.children[column].dataset.modelId === focusedButton.dataset.modelId)
                ?.children[column].focus({ preventScroll: true });
        }
    }

    async function showModels(provider) {
        request?.abort();
        const controller = new AbortController();
        request = controller;
        target = provider;
        page('models', provider.name);
        title.focus();
        search.value = '';
        manual.reset();
        catalog = savedModels(provider);
        showCatalog();
        if (!catalog.size) say('正在读取模型…');
        const timeout = setTimeout(() => controller.abort(), 9000);
        try {
            const models = await fetchModels(provider, controller.signal);
            if (request !== controller || !dialog.open) return;
            for (const [id, name] of models) catalog.set(id, name);
            if (!panes.models.hidden) {
                showCatalog();
                say(catalog.size ? '' : '暂无模型列表，可以输入模型 ID。');
            }
        } catch {
            if (request === controller && dialog.open && !panes.models.hidden) {
                say('模型列表暂不可用，可以输入模型 ID。');
            }
        } finally { clearTimeout(timeout); }
    }

    function showComparison() {
        if (busy) return;
        compareFrom = dialog.dataset.page;
        const context = SillyTavern.getContext();
        const requested = compareFrom === 'models' && (manual.elements.model.value.trim() ||
            (catalog.has(search.value.trim()) && search.value.trim()));
        page('compare', '对比来源');
        title.focus({ preventScroll: true });
        comparison.show(requested || (context.mainApi === 'openai' ? context.getChatCompletionModel?.() : ''));
    }

    async function chooseModel(value, provider = target, retry = null) {
        const model = value.trim();
        if (!model || !provider || busy) return;
        comparison.stop();
        busy = true;
        say('正在切换模型…');
        try {
            if (retry) assertRetryTarget(retry);
            await applyModel(provider, model, native, { waitForConnection: Boolean(retry) });
            updateChip();
            if (retry) assertRetryTarget(retry);
            dialog.close();
            if (retry) {
                const result = await SillyTavern.getContext().generate('regenerate');
                if (result == null) window.toastr?.warning('已切换来源，酒馆未返回新回复。');
            }
        } catch (error) {
            if (dialog.open) say(error.message);
            else if (retry) window.toastr?.error('已切换来源，重试失败。');
        }
        finally { busy = false; }
    }

    function open() {
        if (dialog.open) return;
        geometry = readGeometry();
        dialog.setAttribute('data-motion', '');
        showProviders();
        dialog.showModal();
        chip.setAttribute('aria-expanded', 'true');
    }

    chip.addEventListener('pointerdown', event => event.preventDefault());
    chip.addEventListener('click', open);
    window.addEventListener('resize', schedulePosition);
    viewport?.addEventListener('resize', schedulePosition);
    viewport?.addEventListener('scroll', schedulePosition);
    dialog.addEventListener('close', () => {
        if (dialog.open) return;
        cancelAnimationFrame(positionFrame);
        positionFrame = 0;
        geometry = undefined;
        request?.abort();
        request = undefined;
        comparison.stop();
        form.reset();
        chip.setAttribute('aria-expanded', 'false');
    });
    dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
    dialog.addEventListener('click', event => {
        if (busy || event.target !== dialog) return;
        const rect = dialog.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX >= rect.right
            || event.clientY < rect.top || event.clientY >= rect.bottom) dialog.close();
    });
    close.addEventListener('click', () => { if (!busy) dialog.close(); });
    compareLink.addEventListener('click', showComparison);
    back.addEventListener('click', () => {
        if (busy) return;
        if (dialog.dataset.page === 'compare' && compareFrom === 'models' && target) {
            comparison.stop();
            page('models', target.name);
            showCatalog();
            compareLink.focus({ preventScroll: true });
        } else {
            showProviders();
        }
    });
    search.addEventListener('input', showCatalog);
    manual.addEventListener('submit', event => {
        event.preventDefault();
        chooseModel(manual.elements.model.value);
    });
    function updateEndpoint() {
        const custom = form.elements.source.value === 'custom';
        find('[data-endpoint]').hidden = !custom;
        form.elements.url.required = custom;
        form.elements.url.disabled = !custom;
    }
    add.addEventListener('click', () => {
        if (busy) return;
        form.reset();
        updateEndpoint();
        page('add', '配置 API 来源');
        form.elements.name.focus();
    });
    form.elements.source.addEventListener('change', updateEndpoint);
    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (busy) return;
        busy = true;
        const submit = form.querySelector('button[type="submit"]');
        submit.disabled = true;
        const fields = Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, value.trim()]));
        try {
            const provider = await addProvider(fields);
            form.elements.apiKey.value = '';
            renderProviders();
            await showModels(provider);
        } catch (error) { say(error.message); }
        finally { busy = false; submit.disabled = false; }
    });
    const claudeMobile = () => document.body.classList.contains('clawd-mobile-layout')
        || document.body.classList.contains('clawd-welcome')
        || Boolean(document.querySelector('.clawd-mobile-chrome'));
    const placeRow = () => {
        const controls = composer.querySelector('#nonQRFormItems');
        row.toggleAttribute('data-inline', Boolean(controls) && !claudeMobile());
        const host = controls || composer;
        if (row.parentElement !== host) {
            host.append(row);
            schedulePosition();
        }
    };
    placeRow();
    new MutationObserver(placeRow).observe(document.body, { attributes: true, attributeFilter: ['class'] });

    row.hidden = false;
    updateChip();
    for (const name of ['CONNECTION_PROFILE_LOADED', 'CONNECTION_PROFILE_CREATED', 'CONNECTION_PROFILE_UPDATED',
        'CONNECTION_PROFILE_DELETED', 'CHATCOMPLETION_MODEL_CHANGED', 'MAIN_API_CHANGED']) {
        if (eventTypes[name]) eventSource.on(eventTypes[name], updateChip);
    }
}

installPicker();
eventSource.once(eventTypes.APP_INITIALIZED, installPicker);
