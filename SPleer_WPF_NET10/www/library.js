const LOADING_DELAY_MS = 400;

let searchDebounceTimer = null;
let globalSearchQuery = '';

/**
 * Загружает список треков из C#.
 * @async
 */
async function loadTracks() {
    await refreshView('library');
}

/**
 * 
 */
function beginLoading() {
    clearTimeout(loadingIndicatorTimer);
    loadingIndicatorTimer = setTimeout(async () => {
        // Скан мог закончиться, пока шла задержка
        if (!await bridge.IsScanning()) {
            endLoading();
            return;
        }

        loadingIndicatorVisible = true;
        showLoadingIndicator();
    }, LOADING_DELAY_MS);
}

/**
 * 
 */
function endLoading() {
    clearTimeout(loadingIndicatorTimer);
    loadingIndicatorTimer = null;
    libraryView.key = null;
    loadingIndicatorVisible = false;
    document.getElementById('library-loading')?.remove();
}

/**
 * 
 */
function showLoadingIndicator() {
    libraryView.key = null;
    document.querySelector('#library__body').innerHTML =
        `<div class='library__loading' id='library-loading' data-i18n='library.loading'>${t('library.loading')}</div>`;
}

/**
 * Загружает библиотеку треков и отображает первый трек, если библиотека не пуста.
 * @async
 */
async function initLibrary() {
    if (await bridge.IsScanning()) {
        beginLoading();
    }
    
    await loadFolders();
    await loadTracks();
    showPlayButton();
    toggleControl(0);

    const tracks = await getCachedTracks();

    if (tracks.length > 0) {
        await bridge.SetCurrentTrackIndex(0);
        await updateUIByIndex(0);
        lastTrackIndex = 0;
        addTrackHighlight(0);
        showPlayButton();
    } else {
        document.getElementById('player__cover-img').classList.add('u-hidden');
        document.getElementById('player__cover').classList.add('u-hidden');
    }
}

/**
 * Общий пайплайн: получить треки → отфильтровать по поиску →
 * отсортировать → применить порядок → отрисовать.
 * @param {'library'|'playlist'} context - Какое представление сортируется.
 * @async
 */
async function refreshView(context) {
    const config = sortConfigs[context];
    const allTracks = await config.fetch();

    let key = null;
    if (context === 'library') {
        key = `${tracksVersion}|${currentFolder}|${globalSearchQuery}|${config.column}|${config.ascending}`;
        if (key === libraryView.key) {
            await applyActiveOrder(libraryView.paths.length ? libraryView.paths : null);
            return; // список на экране уже актуален
        }
    }

    let tracks = allTracks;

    if (context === 'library' && currentFolder !== null) {
        tracks = tracks.filter(t => t.Folder === currentFolder);
    }

    if (globalSearchQuery) {
        const q = globalSearchQuery.toLowerCase();
        tracks = tracks.filter(t =>
            t.Title.toLowerCase().includes(q) ||
            t.Artist.toLowerCase().includes(q) ||
            t.Album.toLowerCase().includes(q)
        );
    }

    if (config.column) {
        tracks = sortTracksArray(tracks, config.column, config.ascending);
    }

    const paths = tracks.map(t => t.FilePath);
    await applyActiveOrder(paths.length ? paths : null);

    if (context === 'library') libraryView = { key, paths };

    config.render(tracks);

    if (context === 'playlist') {
        await updatePlaylistTrackHighlight();
    }
}

/**
 * Вызывается из C# при изменении состава файлов в папке с музыкой.
 * @async
 */
async function onLibraryChanged() {
    try {
        await refreshTracksCache();   // до любой отрисовки
    } 
    finally {
        endLoading();                 // индикатор снимается даже при ошибке запроса
    }

    if (await bridge.GetCurrentTrackPath()) {
        lastTrackIndex = await bridge.GetCurrentTrackIndex();
    }

    await loadFolders();
    await refreshView('library');
    await showFirstTrackIfIdle();

    const playlistsTab = document.getElementById('playlists');
    if (playlistsTab && !playlistsTab.classList.contains('u-hidden')) {
        await loadPlaylists();
    }
    if (currentPlaylistId !== null) {
        await refreshView('playlist');
    }
}

/**
 * Если плеер ещё пуст (библиотека была пустой), показывает первый трек.
 * @async
 */
async function showFirstTrackIfIdle() {
    if (!document.getElementById('player__cover-img').classList.contains('u-hidden')) return;

    const tracks = await getCachedTracks();
    if (tracks.length === 0) return;

    await bridge.SetCurrentTrackIndex(0);
    await updateUIByIndex(0);
    lastTrackIndex = 0;
    addTrackHighlight(0);
    showPlayButton();
}

/**
 * Фильтрует отображаемые треки по поисковому запросу (с небольшой задержкой при вводе).
 * @param {string} query - Текст поиска.
 */
function searchTracks(query) {
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(async () => {
        globalSearchQuery = query.trim();
        await refreshView('library');

        if (currentPlaylistId !== null) {
            await refreshView('playlist');
        }
    }, 200);
}

/**
 * Сортирует треки в указанном представлении (библиотека или открытый плейлист).
 * @param {'library'|'playlist'} context - Какое представление сортируется.
 * @param {string} column - Поле: title, artist, album, duration.
 * @async
 */
async function sortByColumn(context, column) {
    const config = sortConfigs[context];

    if (config.column === column) {
        config.ascending = !config.ascending;
    } else {
        config.column = column;
        config.ascending = true;
    }

    updateSortIndicators(config);
    await refreshView(context);
}

/**
 * Сортирует переданный массив треков по указанному полю.
 * @param {Array<Object>} tracksArray - Массив треков для сортировки.
 * @param {string} column - Поле сортировки: title, artist, album или duration.
 * @param {boolean} ascending - true — по возрастанию, false — по убыванию.
 * @returns {Array<Object>} Новый отсортированный массив (исходный не изменяется).
 */
function sortTracksArray(tracksArray, column, ascending) {
    const collator = new Intl.Collator('ru');
    const comparators = {
        artist: (a, b) => collator.compare(a.Artist, b.Artist),
        album: (a, b) => collator.compare(a.Album, b.Album),
        duration: (a, b) => a.DurationSeconds - b.DurationSeconds,
        title: (a, b) => collator.compare(a.Title, b.Title),
    };
    const compare = comparators[column] ?? comparators.title;
    return [...tracksArray].sort((a, b) => ascending ? compare(a, b) : compare(b, a));
}

/**
 * Обновляет визуальные индикаторы (стрелки) сортировки у заголовков колонок текущего контекста.
 * @param {Object} config - Конфиг контекста из sortConfigs (library или playlist).
 */
function updateSortIndicators(config) {
    const container = document.querySelector(config.headerContainer);
    if (!container) return;

    container.querySelectorAll('.sortable').forEach(el => {
        el.classList.remove('sort-active', 'sort-desc');
    });

    const activeHeader = container.querySelector(`[data-sort="${config.column}"]`);
    if (activeHeader) {
        activeHeader.classList.add('sort-active');
        if (!config.ascending) activeHeader.classList.add('sort-desc');
    }
}