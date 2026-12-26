/**
 * @typedef {Object} PlaylistData
 * @property {number} Id - Уникальный идентификатор плейлиста.
 * @property {string} Name - Название плейлиста.
 * @property {string|null} CoverPath - Относительный путь к файлу обложки или null, если не задан.
 * @property {string[]} TrackPaths - Список путей к файлам треков в плейлисте.
 */


const sortConfigs = {
    library: {
        headerContainer: '#library__header-row',
        column: null,
        ascending: true,
        fetch: getCachedTracks,
        render: renderLibraryRows,
    },
    playlist: {
        headerContainer: '.playlist--library__row--header',
        column: null,
        ascending: true,
        fetch: async () => JSON.parse(await bridge.GetPlaylistTracksJson(currentPlaylistId)),
        render: (tracks) => renderPlaylistRows(tracks, currentPlaylistId),
    },
}

const settingsSchema = [
    { key: 'language', labelKey: 'settings.language', type: 'select', options: [
        { value: 'English', labelKey: 'settings.language.en' },
        { value: 'Russian', labelKey: 'settings.language.ru' }
    ], default: 'English' },

    { key: 'theme', labelKey: 'settings.theme', type: 'select', options: [
        { value: 'Dark', labelKey: 'settings.theme.dark' },
        { value: 'Light', labelKey: 'settings.theme.light' }
    ], default: 'Dark' },

    { key: 'visualization', labelKey: 'settings.visualization', type: 'select', options: [
        { value: 'threads', labelKey: 'settings.visualization.styleThreads' },
        { value: 'bars', labelKey: 'settings.visualization.styleBars' },
        { value: 'wave', labelKey: 'settings.visualization.styleWave' },
        { value: 'ring', labelKey: 'settings.visualization.styleRing' },
        { value: 'off', labelKey: 'settings.visualization.styleOff' },
    ], default: 'Threads' },

    { key: 'scale', labelKey: 'settings.scale', type: 'select', options: [
        { value: '70', labelKey: '70%' },
        { value: '80', labelKey: '80%' },
        { value: '90', labelKey: '90%' },
        { value: '100', labelKey: '100%' },
        { value: '110', labelKey: '110%' },
        { value: '120', labelKey: '120%' },
        { value: '130', labelKey: '130%' },
    ], default: '100' },

    { key: 'scaleMaximized', labelKey: 'settings.scaleMaximized', type: 'select', options: [
        { value: 'none', labelKey: 'settings.none' },
        { value: '90', labelKey: '90%' },
        { value: '100', labelKey: '100%' },
        { value: '110', labelKey: '110%' },
        { value: '120', labelKey: '120%' },
        { value: '130', labelKey: '130%' },
    ], default: 'none' },

    { key: 'parallaxCover', labelKey: 'settings.parallaxCover', type: 'toggle', default: true },

    { key: 'close_btn', labelKey: 'settings.closeButton', type: 'select', options: [
        { value: 'Close', labelKey: 'settings.closeButton.close' },
        { value: 'Tray', labelKey: 'settings.closeButton.tray' }
    ], default: 'Close' },

    { key: 'playbackMode', labelKey: 'settings.playbackMode', type: 'select', options: [
        { value: 'Loud', labelKey: 'settings.playbackMode.loud' },
        { value: 'Normal', labelKey: 'settings.playbackMode.normal' },
        { value: 'Quiet', labelKey: 'settings.playbackMode.quiet' }
    ], default: 'Normal' },
    
    { key: 'normalization', labelKey: 'settings.volumeNormalization', type: 'toggle', default: true },

    //{ key: 'notifications', label: 'Track change notifications', type: 'toggle', default: false },

    { key: 'cache', labelKey: 'settings.clearCover', type: 'action', action: 'clearCoverCache', buttonLabelKey: 'settings.clearCover.text' }
];

const languageCodes = { 'English': 'en', 'Russian': 'ru' };

const marqueeResizeObserver = new ResizeObserver(entries => {
    checkMarqueeOverflowBatch(entries.map(e => e.target));
});

const marqueeObserved = new WeakSet();

/**
 * Мост к C# (MusicLibraryBridge).
 * Один объект на всё приложение.
 */
const bridge = window.chrome.webview.hostObjects.musicLibrary;


let loadingIndicatorTimer = null;
let loadingIndicatorVisible = false;
let cachedTracks = null;
let tracksVersion = 0;
let libraryView = { key: null, paths: [] };
let lastActiveOrderJson;
let tracksFetchSeq = 0;
let tracksFetchPromise = null;
let updateInterval;
let lastClickTime = 0;
let playlistSearchDebounceTimer = null;
let lastTrackIndex = -1;
let currentPlayingPath = -1;
let currentPlaylistId = null;
let currentPlaylistData = null;
let currentFolder = null;
let isMaximized = false;
let savedVolume = 40;
let cachedPopupPlaylists = [];
let cachedPopupCurrentTrackPath = null;


/**
 * Запрашивает у C# свежий список треков и кладёт его в кэш.
 * В кэш попадает только результат самого последнего запроса.
 * @returns {Promise<Array<Object>>}
 */
function refreshTracksCache() {
    const seq = ++tracksFetchSeq;
    const request = (async () => {
        const json = await bridge.GetTracksJson();
        const tracks = JSON.parse(json);

        if (seq === tracksFetchSeq) {
            cachedTracks = tracks;
            tracksVersion++;
        }

        return tracks;
    })();

    tracksFetchPromise = request;
    request.catch(() => {}).finally(() => {
        if (tracksFetchPromise === request) tracksFetchPromise = null;
    });

    return request;
}

/**
 * Возвращает список треков из кэша; при первом обращении загружает его из C#.
 * Массив нельзя изменять: сортировка и фильтры в refreshView делают копии.
 * @returns {Promise<Array<Object>>}
 */
async function getCachedTracks() {
    if (cachedTracks) return cachedTracks;
    return tracksFetchPromise ?? refreshTracksCache();
}

/**
 * Экранирует HTML-спецсимволы, чтобы текст нельзя было интерпретировать как разметку.
 * @param {string} str - Исходная строка.
 * @returns {string} Безопасная для вставки в innerHTML строка.
 */
function escapeHtml(str) {
    return String(str ?? '').replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
}

/** 
 * Адрес обложки по относительному пути вида "Covers/name.jpg". 
 */
function coverUrl(path, version) {
    const file = path.replace(/^Covers[\\/]/, '');
    return `https://appfiles.local/${encodeURIComponent(file)}${version ? `?v=${version}` : ''}`;
}

/**
 * Возвращает URL обложки трека, или локальную заглушку, если обложки нет.
 * @param {Object} track - Объект трека.
 * @returns {string} URL изображения.
 */
function getTrackCoverSrc(track) {
    return track.CoverPath ? coverUrl(track.CoverPath) : 'https://splayer.web/Image/no-cover.svg';
}

/**
 * Форматирует секунды в строку MM:SS.
 * @param {number} seconds - Время в секундах.
 * @returns {string} Отформатированное время.
 */
function formatTime(seconds) {
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);

    return `${m}:${s.toString().padStart(2, '0')}`;
}

/**
 * Устанавливает текст элемента. Если элемент помечен классом 'marquee',
 * автоматически включает бегущую строку при переполнении и следит за изменением размера.
 * Используйте вместо el.textContent = text везде, где текст может не поместиться.
 * @param {HTMLElement} el - Целевой элемент.
 * @param {string} text - Текст для отображения.
 */
function setText(el, text) {
    if (!el) return;

    if (!el.classList.contains('marquee')) {
        el.textContent = text;
        return;
    }

    let inner = el.querySelector('.marquee__inner');
    if (!inner) {
        inner = document.createElement('span');
        inner.className = 'marquee__inner';
        el.appendChild(inner);
    }
    inner.textContent = text;

    if (!marqueeObserved.has(el)) {
        marqueeObserved.add(el);
        marqueeResizeObserver.observe(el);
    }

    checkMarqueeOverflow(el);
}

function checkMarqueeOverflow(el) {
    checkMarqueeOverflowBatch([el]);
}

function checkMarqueeOverflowBatch(elements) {
    requestAnimationFrame(() => {
        const items = [];

        // 1) сброс: только запись
        for (const el of elements) {
            const inner = el.querySelector('.marquee__inner');
            if (!inner) continue;
            el.classList.remove('marquee--active');
            el.style.removeProperty('--marquee-shift');
            el.style.removeProperty('--marquee-duration');
            items.push({ el, inner, overflow: 0 });
        }

        // 2) измерение: только чтение (один пересчёт раскладки)
        for (const item of items) {
            item.overflow = item.inner.scrollWidth - item.el.clientWidth;
        }

        // 3) применение: только запись
        for (const { el, overflow } of items) {
            if (overflow > 2) {
                el.style.setProperty('--marquee-shift', `-${overflow}px`);
                const pixelsPerSecond = 15;
                const duration = Math.max(4, (overflow / pixelsPerSecond) * 2 + 2);
                el.style.setProperty('--marquee-duration', `${duration}s`);
                el.classList.add('marquee--active');
            }
        }
    });
}


/**
 * Активирует бегущую строку для всех элементов с классом 'marquee' внутри контейнера,
 * ещё не обёрнутых в .marquee__inner. Вызывайте после вставки HTML через innerHTML.
 * @param {HTMLElement} [root=document] - Контейнер для поиска.
 */
function activateMarquees(root = document) {
    const fresh = [];

    root.querySelectorAll('.marquee').forEach(el => {
        if (el.querySelector('.marquee__inner')) return;

        const inner = document.createElement('span');
        inner.className = 'marquee__inner';
        inner.append(...el.childNodes);
        el.appendChild(inner);

        if (!marqueeObserved.has(el)) {
            marqueeObserved.add(el);
            marqueeResizeObserver.observe(el);
        }

        fresh.push(el);
    });

    if (fresh.length) checkMarqueeOverflowBatch(fresh);
}

/**
 * Задаёт активный порядок/подмножество треков для кнопок "следующий"/"предыдущий".
 * @param {string[]|null} orderedPaths - Пути треков в нужном порядке, или null для сброса к порядку всей библиотеки.
 * @async
 */
async function applyActiveOrder(orderedPaths) {
    const json = orderedPaths ? JSON.stringify(orderedPaths) : null;
    if (json === lastActiveOrderJson) return;
    await bridge.SetActiveOrderJson(json);
    lastActiveOrderJson = json;
}

/**
 * Отрисовывает список треков библиотеки.
 * @param {Array<Object>} tracks - Массив треков для отображения.
 */
function renderLibraryRows(tracks) {
    const container = document.querySelector('#library__body');
    container.innerHTML = '';

    if (loadingIndicatorVisible) {
        showLoadingIndicator();
        return;
    }

    const libraryIndex = new Map((cachedTracks ?? []).map((t, i) => [t.FilePath, i]));
    tracks.forEach((track, index) => {
        const id = libraryIndex.get(track.FilePath);
        const row = document.createElement('div');
        const coverSrc = getTrackCoverSrc(track);

        row.className = 'library__row';
        row.id = `track-row-${id}`;
        row.innerHTML = `
            <div class='library__text library__text--cell library__col--number' id='track-number-${id}'>
                <span class='library__number'>${index + 1}</span>
                <img class='library__play-icon' src='Image/play.svg'>
            </div>
            <div class='library__text library__text--cell library__col--title'>
                <img class='library__cover' src='${coverSrc}'>
                <span class='marquee'>${escapeHtml(track.Title)}</span>
            </div>
            <div class='marquee library__text library__text--cell library__col--artist'>${escapeHtml(track.Artist)}</div>
            <div class='marquee library__text library__text--cell library__col--album'>${escapeHtml(track.Album) || '—'}</div>
            <div class='library__col--queue icon-btn cursor-pointer' data-i18n-tooltip="tooltip.addToQueue"><img src='Image/add-queue.svg'></div>
            <div class='library__text library__text--time'>${track.DurationFormatted}</div>
        `;
        row.addEventListener('click', () => playByPath(track.FilePath));
        row.querySelector('.library__col--queue').addEventListener('click', (e) => onQueueButtonClick(e, track.FilePath));
        container.appendChild(row);
    });

    if (!cachedTracks?.length) {
        document.getElementById('player__cover-img').classList.add('u-hidden');
        document.getElementById('player__cover').classList.add('u-hidden');
    }

    addTrackHighlight(lastTrackIndex);
    activateMarquees(document.getElementById('library__body'));
}

// Обработчик перемотки трека
document.getElementById('time-progress').addEventListener('input', async (e) => {
    const seconds = parseFloat(e.target.value);
    const slider = document.getElementById('time-progress');
    const percent = (seconds / slider.max) * 100;

    await bridge.SeekTo(seconds);
    slider.style.setProperty('--volume', `${percent}%`);
});