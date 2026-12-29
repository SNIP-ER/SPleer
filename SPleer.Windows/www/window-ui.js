let lastClickTime = 0;

/**
 * Откладывает функцию до момента, когда браузер уже отрисовал кадр.
 * Нужно, чтобы реакция интерфейса (подсветка меню) не ждала тяжёлой работы.
 * @param {Function} fn - Функция, которую нужно вызвать после отрисовки.
 */
function afterPaint(fn) {
    requestAnimationFrame(() => setTimeout(fn, 0));
}

/**
 * Обрабатывает нажатие на пункты бокового меню (Library / Playlists / Now Playing).
 * @param {number} value - 0 = Library, 1 = Playlists, 2 = Now Playing.
 * @async
 */
async function toggleControl(value) {
    const cover = document.getElementById('player__cover');

    if (value === 0) {
        currentFolder = null;
        highlightNav('nav_library');
        cover.classList.remove('open');
        afterPaint(() => toggleTab(0));
    } else if (value === 1) {
        highlightNav('nav_playlists');
        cover.classList.remove('open');
        afterPaint(() => toggleTab(1));
    } else if (value === 2) {
        toggleTab(2);
    }
}

/**
 * Подсвечивает выбранный пункт боковой панели (id или сам элемент).
 * @param {string|HTMLElement} item - id пункта или сам элемент.
 */
function highlightNav(item) {
    const active = typeof item === 'string' ? document.getElementById(item) : item;

    document.querySelectorAll('#sidebar .menu-item').forEach(el => {
        el.classList.toggle('control_blue', el === active);
    });
}

/**
 * Переключает видимость вкладок контента.
 * @param {number} value - 0 = Library, 1 = Playlists, 2 = Now Playing.
 */
function toggleTab(value) {
    const library = document.getElementById('library');
    const playlists = document.getElementById('playlists');
    const nowPlaying = document.getElementById('now-playing');
    const cover = document.getElementById('player__cover');
    const playlist = document.getElementById('open-playlist');

    if (value === 0) {
        currentPlaylistId = null;
        library.classList.remove('u-hidden');
        playlists.classList.add('u-hidden');
        nowPlaying.classList.remove('visible');
        cover.classList.remove('open');
        playlist.classList.remove('visible');
        refreshView('library');
    } else if (value === 1) {
        currentPlaylistId = null;
        playlists.classList.remove('u-hidden');
        library.classList.add('u-hidden');
        nowPlaying.classList.remove('visible');
        playlist.classList.remove('visible');
        refreshView('library');
        loadPlaylists();
    } else if (value === 2) {
        nowPlaying.classList.toggle('visible');
        cover.classList.toggle('open');
        playlist.classList.remove('visible');
    } else if (value === 3) {
        playlist.classList.add('visible');
    }
}

// Инициализация после загрузки DOM
window.addEventListener('DOMContentLoaded', async () => {
    const savedSettings = await getSavedSettings();

    await applySettingsOnStartup(savedSettings);
    await initLibrary();
    initWindowControls();
    initOutsideClickHandlers();
    await initVolume(savedSettings);
});

/**
 * Настраивает перетаскивание окна и кнопки управления окном (свернуть/развернуть/закрыть).
 */
function initWindowControls() {
    const topBar = document.getElementById('top-bar');
    let isDragging = false;

    topBar.addEventListener('mousedown', (e) => {
        if (e.target.closest('#search-input') || e.target.closest('#top-bar__settings')) return;

        const now = Date.now();
        if (now - lastClickTime < 400) {
            bridge.MaximizeRestoreWindow();
            lastClickTime = 0;
            isDragging = false;
            return;
        }

        lastClickTime = now;
        if (e.target.tagName !== 'BUTTON') {
            isDragging = true;
            bridge.StartDrag();
        }
    });

    document.addEventListener('mouseup', () => { isDragging = false; });

    document.getElementById('minimize-btn').addEventListener('click', () => {
        bridge.MinimizeWindow();
    });

    document.getElementById('maximize-btn').addEventListener('click', () => {
        bridge.MaximizeRestoreWindow();
    });

    document.getElementById('close-btn').addEventListener('click', () => {
        bridge.CloseWindow();
    });
}

/**
 * Обновляет иконку растянуть окно при изменении окна перетягиванием.
 * @param {bool} maximized - true - Развернутое окно, false - Окно.
 */
function updateMaximizeIcon(maximized) {
    isMaximized = maximized;
    const btn = document.getElementById('maximize-btn');
    btn.classList.toggle('window-btn--maximize', !maximized);
    btn.classList.toggle('window-btn--restore', maximized);
    applyScale();
}

/**
 * Растягивание окна.
 */
function startResize(direction) {
    bridge.StartResize(direction);
}

/**
 * Закрывает всплывающие панели при клике вне их области.
 */
function initOutsideClickHandlers() {
    document.addEventListener('click', (e) => {
        const popup = document.getElementById('player__add-popup');
        const playlistBtn = document.getElementById('player__playlist');
        const settingsPanel = document.getElementById('player__settings');
        const settingsBtn = document.getElementById('top-bar__settings');
        const queue = document.getElementById('player__history-popup');
        const player = document.getElementById('player');

        if (!popup.classList.contains('u-hidden') &&
            !popup.contains(e.target) &&
            e.target !== playlistBtn &&
            !playlistBtn.contains(e.target)) {
            popup.classList.add('u-hidden');
        }

        if (!queue.classList.contains('u-hidden') &&
            !e.composedPath().includes(player)) {
            queue.classList.add('u-hidden');
        }

        if (!settingsPanel.classList.contains('u-hidden') &&
            !settingsPanel.contains(e.target) &&
            e.target !== settingsBtn &&
            !settingsBtn.contains(e.target)) {
            settings(1);
        }

        document.querySelectorAll('.custom-select').forEach(select => {
            if (!select.contains(e.target)) {
                select.querySelector('.custom-select__list')?.classList.add('u-hidden');
            }
        });
    });
}