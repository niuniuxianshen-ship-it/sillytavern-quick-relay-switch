const { eventSource, eventTypes, extensionSettings } = SillyTavern.getContext();

function addRelaySwitcher() {
    const select = document.getElementById('connection_profiles');
    if (!select || document.getElementById('relay-switch-open')) return;

    const open = document.createElement('button');
    open.id = 'relay-switch-open';
    open.className = 'menu_button';
    open.type = 'button';
    open.textContent = '快速切换模型';
    open.setAttribute('aria-haspopup', 'dialog');
    select.closest('.flex-container').after(open);

    const dialog = document.createElement('dialog');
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
    open.addEventListener('click', () => {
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
    });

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
