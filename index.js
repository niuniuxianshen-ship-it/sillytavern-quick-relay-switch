const context = SillyTavern.getContext();
const { eventSource, eventTypes, extensionSettings } = context;

function addRelaySwitcher() {
    const select = document.getElementById('connection_profiles');
    if (!select || document.getElementById('relay-switch-open')) return;

    const open = document.createElement('button');
    open.id = 'relay-switch-open';
    open.className = 'menu_button';
    open.type = 'button';
    open.textContent = '快速切换模型';
    open.setAttribute('aria-haspopup', 'dialog');
    (select.closest('.flex-container') ?? select).after(open);

    const dialog = document.createElement('dialog');
    dialog.id = 'relay-switch-dialog';
    dialog.className = 'relay-switch';
    dialog.setAttribute('aria-labelledby', 'relay-switch-title');
    dialog.innerHTML = `
        <header>
            <h2 id="relay-switch-title">切换模型</h2>
            <button class="menu_button" type="button" data-close aria-label="关闭">×</button>
        </header>
        <div class="relay-switch-list"></div>
        <button class="menu_button" type="button" data-save>保存当前连接</button>
    `;
    document.body.append(dialog);

    const list = dialog.querySelector('.relay-switch-list');
    function openPicker() {
        list.replaceChildren();
        const profiles = extensionSettings.connectionManager?.profiles ?? [];
        for (const profile of profiles) {
            if (!Array.from(select.options).some(option => option.value === profile.id)) continue;

            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'menu_button relay-switch-profile';
            const current = profile.id === select.value;
            button.setAttribute('aria-current', current ? 'true' : 'false');

            const name = document.createElement('strong');
            name.textContent = current ? `${profile.name}（当前）` : profile.name;
            const details = document.createElement('span');
            let source = profile.api;
            if (URL.canParse(profile['api-url'])) source = new URL(profile['api-url']).host;
            details.textContent = [source, profile.model].filter(Boolean).join(' / ');
            button.append(name, details);

            button.addEventListener('click', () => {
                dialog.close();
                if (profile.id === select.value) return;
                if (!Array.from(select.options).some(option => option.value === profile.id)) return;
                select.value = profile.id;
                select.dispatchEvent(new Event('change', { bubbles: true }));
            });
            list.append(button);
        }
        if (!list.childElementCount) list.textContent = '还没有保存的连接配置';
        dialog.showModal();
    }
    open.addEventListener('click', openPicker);

    const composer = document.getElementById('send_form');
    if (composer) {
        const row = document.createElement('div');
        row.className = 'relay-switch-compose-row';
        const model = document.createElement('button');
        model.type = 'button';
        model.className = 'relay-switch-compose';
        model.setAttribute('aria-haspopup', 'dialog');
        model.setAttribute('aria-controls', dialog.id);
        const label = document.createElement('span');
        const arrow = document.createElement('span');
        arrow.className = 'relay-switch-chevron';
        arrow.setAttribute('aria-hidden', 'true');
        model.append(label, arrow);
        row.append(model);
        composer.append(row);

        function refreshModelLabel() {
            const active = extensionSettings.connectionManager?.profiles?.find(profile => profile.id === select.value);
            const currentContext = SillyTavern.getContext();
            const currentModel = currentContext.mainApi === 'openai' && currentContext.getChatCompletionModel?.();
            const text = currentModel || active?.model || active?.name || '切换模型';
            label.textContent = text;
            model.title = text;
            model.setAttribute('aria-label', `切换模型，当前显示 ${text}`);
        }

        refreshModelLabel();
        model.addEventListener('click', openPicker);
        for (const type of [
            eventTypes.CONNECTION_PROFILE_LOADED,
            eventTypes.CONNECTION_PROFILE_CREATED,
            eventTypes.CONNECTION_PROFILE_UPDATED,
            eventTypes.CONNECTION_PROFILE_DELETED,
            eventTypes.CHATCOMPLETION_MODEL_CHANGED,
            eventTypes.MAIN_API_CHANGED,
        ].filter(Boolean)) {
            eventSource.on(type, refreshModelLabel);
        }
    }

    dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
    const save = document.getElementById('create_connection_profile');
    const saveButton = dialog.querySelector('[data-save]');
    saveButton.hidden = !save;
    saveButton.addEventListener('click', () => {
        dialog.close();
        save?.click();
    });
}

addRelaySwitcher();
eventSource.once(eventTypes.APP_INITIALIZED, addRelaySwitcher);
