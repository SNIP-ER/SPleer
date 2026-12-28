/**
 * Загрузка папок с музыкой.
 * @async
 */
async function loadFolders() {
    const container = document.getElementById('folders-folders');
    const folders = JSON.parse(await bridge.GetFoldersJson());
    const names = await getFolderNames();

    container.innerHTML = '';

    folders.forEach(folder => {
        folder.Name = names[folder.Path] ?? folder.Name;
        const item = document.createElement('div');
        item.className = 'menu-item folder-item cursor-pointer';
        item.classList.toggle('folder-item--missing', !folder.Available);
        item.classList.toggle('control_blue', folder.Path === currentFolder && isLibraryTabActive());
        item.tabIndex = 0;
        item.setAttribute('role', 'button');
        item.innerHTML = `
            <div class='nav-icon nav-icon--folder'></div>
            <div class='nav-title folder-item__name marquee'>${escapeHtml(folder.Name)}</div>
            <div class='icon-btn folder-item__rename' data-i18n-tooltip="tooltip.renameFolder"><div class='folder-item__rename-icon'></div></div>
            <div class='icon-btn folder-item__remove' data-i18n-tooltip="tooltip.removeFolder"><img src='Image/close.svg'></div>
        `;
        item.querySelector('.nav-icon--folder').title = folder.Path;

        item.addEventListener('click', (e) => {
            if (e.target.isContentEditable) return; // идёт переименование
            openFolder(folder.Path, item);
        });

        item.querySelector('.folder-item__rename').addEventListener('click', (e) => {
            e.stopPropagation();
            startFolderRename(folder, item);
        });

        item.querySelector('.folder-item__remove').addEventListener('click', (e) => {
            e.stopPropagation();
            removeFolder(folder.Path);
        });

        container.appendChild(item);
    });

	activateMarquees(container);
}

/**
 * 
 * @returns 
 */
function isLibraryTabActive() {
    return !document.getElementById('library').classList.contains('u-hidden');
}

/**
 * 
 * @param {*} path 
 * @param {*} item 
 */
function openFolder(path, item) {
    currentFolder = path;
    highlightNav(item);
    document.getElementById('player__cover').classList.remove('open');
    afterPaint(() => toggleTab(0));
}

/**
 * Добавление папки с музыкой.
 * @async
 */
async function addFolder() {
    const path = await bridge.PickFolder();
    if (!path) return;

    beginLoading();
    try {
        const ok = await bridge.AddMusicFolder(path);
        if (!ok) {
            endLoading();
            await refreshView('library');
            return;
        }
        await loadFolders();
    }
    catch (e) {
        endLoading();
        console.error('Ошибка добавления папки:', e);
    }
}

/**
 * Удаление папки с музыкой.
 * @param {string} path - Путь папки с музыкой.
 * @async
 */
async function removeFolder(path) {
    hideTooltip();
    if (!await bridge.RemoveMusicFolder(path)) return;

    if (currentFolder === path) {
        currentFolder = null;
        if (isLibraryTabActive()) toggleControl(0);
    }
    await loadFolders();
}

/**
 * Возвращает свои названия папок, сохранённые в настройках приложения.
 * @returns {Promise<Object<string, string>>} Объект вида "путь к папке": "название".
 * @async
 */
async function getFolderNames() {
    return JSON.parse((await getSavedSettings()).folderNames || '{}');
}

/**
 * Делает название папки редактируемым.
 * Enter или потеря фокуса сохраняют название, Esc отменяет.
 * Пустое название возвращает последнее имя папки.
 * @param {FolderData} folder - Данные папки.
 * @param {HTMLElement} item - Пункт этой папки в боковой панели.
 */
function startFolderRename(folder, item) {
    const name = item.querySelector('.folder-item__name');
    if (name.isContentEditable) return;

    name.classList.remove('marquee', 'marquee--active');
    name.textContent = folder.Name;
    name.contentEditable = 'true';
    name.focus();
    window.getSelection().selectAllChildren(name);

    let cancelled = false;

    name.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== 'Escape') return;
        e.preventDefault();
        cancelled = e.key === 'Escape';
        name.blur();
    });

    name.addEventListener('blur', async () => {
        const newName = name.textContent.trim();

        // пустое имя не сохраняется: остаётся прошлое
        if (!cancelled && newName) {
            const names = await getFolderNames();
            names[folder.Path] = newName;
            await bridge.SetSetting('folderNames', JSON.stringify(names));
        }
        await loadFolders();
    }, { once: true });
}