/**
 * Загрузка папок с музыкой.
 * @async
 */
async function loadFolders() {
    const container = document.getElementById('folders-folders');
    const folders = JSON.parse(await bridge.GetFoldersJson());

    container.innerHTML = '';

    folders.forEach(folder => {
        const item = document.createElement('div');
        item.className = 'menu-item folder-item cursor-pointer';
        item.classList.toggle('folder-item--missing', !folder.Available);
        item.classList.toggle('control_blue', folder.Path === currentFolder && isLibraryTabActive());
        item.title = folder.Path;
        item.tabIndex = 0;
        item.setAttribute('role', 'button');
        item.innerHTML = `
            <div class='nav-icon nav-icon--folder'></div>
            <div class='nav-title folder-item__name marquee'>${escapeHtml(folder.Name)}</div>
            <div class='icon-btn folder-item__remove' data-i18n-tooltip="tooltip.removeFolder"><img src='Image/close.svg'></div>
        `;

        item.addEventListener('click', () => openFolder(folder.Path, item));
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